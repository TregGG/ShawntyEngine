#include "datadrivenscene.h"
#include "../serialization/sceneserializer.h"
#include "../assets/assetmanager.h"
#include "../core/input.h"
#include "../core/projectpaths.h"
#include "../core/devevents.h"
#ifndef SHAWNTY_CLIENT_ONLY
#include "../scripting/bindings.h"
#endif
#include "../objects/components/collidercomponent.h"
#include "../objects/components/scriptcomponent.h"
#include <algorithm>
#include <GLFW/glfw3.h>
#ifndef _WIN32
#include <sys/socket.h>
#include <netinet/in.h>
#include <unistd.h>
#include <fcntl.h>
#endif
#include <cstring>
#include <fstream>
#include <utility>
#include <nlohmann/json.hpp>

#define ENGINE_CLASS "DataDrivenScene"
#include "../core/enginedebug.h"

DataDrivenScene::DataDrivenScene(AssetManager* assets, const std::string& sceneFilePath, FontEngine* fontEngine, EventService* eventService)
    : Scene(assets), m_SceneFilePath(sceneFilePath), m_FontEngine(fontEngine), m_EventService(eventService)
{
}

void DataDrivenScene::OnEnter()
{
    registry.Init();
    m_Physics.Init();
    m_Physics.BindRegistry(&registry);

    // Apply project-level physics rules from project.json (player pushing / ghost players)
    {
        std::ifstream projFile(ProjectPaths::Resolve("test_compiled/project.json"));
        if (projFile.is_open()) {
            try {
                nlohmann::json pj = nlohmann::json::parse(projFile);
                if (pj.contains("preventPlayerPushing") && pj["preventPlayerPushing"].is_boolean()) {
                    m_Physics.SetPreventPlayerPlayerPushing(pj["preventPlayerPushing"].get<bool>());
                }
                if (pj.contains("playersTransparent") && pj["playersTransparent"].is_boolean()) {
                    m_Physics.SetPlayersTransparent(pj["playersTransparent"].get<bool>());
                }
            } catch (...) { /* keep defaults */ }
        }
    }

    if (!m_Assets) {
        ENGINE_ERROR("OnEnter failed: no AssetManager provided");
        return;
    }

    SceneSerializer::SceneLoadResult result;
    try {
        result = SceneSerializer::LoadScene(m_SceneFilePath, this, m_Assets, m_FontEngine, m_EventService);
    } catch (const std::exception& e) {
        // Valid JSON with unexpected types, e.g. text where a number belongs
        result.success = false;
        result.errorMessage = m_SceneFilePath + ": " + e.what();
    }
    if (result.success) {
        m_EditorIdMap = std::move(result.editorIdMap);
        m_SceneEntities = std::move(result.entities);
        for (EntityID e : m_SceneEntities) m_SceneBaseline.push_back(CaptureNetState(registry, e, true));
        ENGINE_LOG("DataDrivenScene entered: %s (%zu entities loaded)",
                   m_SceneFilePath.c_str(), m_EditorIdMap.size());
    } else {
        ENGINE_ERROR("Failed to load scene: %s", result.errorMessage.c_str());
        DevEvents::Emit("error", "Failed to load scene: " + result.errorMessage);
        InitUdpListener(); // a later save can still fix it
        return;
    }

    if (!m_ScriptsEnabled) {
        InitUdpListener();
        return;
    }

#ifndef SHAWNTY_CLIENT_ONLY
    // --- Initialize ScriptEngine and attach scripts ---
    m_ScriptEngine.Init();
    m_ScriptEngine.BindRegistry(&registry);
    m_ScriptEngine.SetInput(m_Input);

    SetScriptScene(this);
    m_ScriptEngine.AttachNew();
    m_SeenCreated = registry.GetCreatedCount();

    // Call OnStart on all attached scripts
    m_ScriptEngine.StartPendingScripts();
#endif

    // Start listening for UDP hot-reload triggers if enabled
    InitUdpListener();
}

void DataDrivenScene::OnExit()
{
    ShutdownUdpListener();
    m_PlayerEvents.clear();
    m_Time = 0.0;
#ifndef SHAWNTY_CLIENT_ONLY
    m_ScriptEngine.Shutdown();
    if (GetScriptScene() == this) SetScriptScene(nullptr);
#endif
    m_EditorIdMap.clear();
    m_SceneEntities.clear();
    m_SceneBaseline.clear();
    m_GameObjects.clear();
    m_Physics.Shutdown();
    registry.Shutdown();
}

void DataDrivenScene::Update(float deltatime)
{
    PollUdpReload();

    deltatime = std::min(deltatime, 0.1f);

    // Update script engine input pointer (may change between frames)
#ifndef SHAWNTY_CLIENT_ONLY
    m_ScriptEngine.SetInput(m_Input);
#endif

    // Camera movement with arrow keys
    glm::vec2 cameraDir(0.0f);
    if (m_Input) {
        if (m_Input->IsKeyDown(GLFW_KEY_UP))    cameraDir.y += 1.0f;
        if (m_Input->IsKeyDown(GLFW_KEY_DOWN))  cameraDir.y -= 1.0f;
        if (m_Input->IsKeyDown(GLFW_KEY_LEFT))  cameraDir.x -= 1.0f;
        if (m_Input->IsKeyDown(GLFW_KEY_RIGHT)) cameraDir.x += 1.0f;
    }

    // Fixed 60Hz physics tick (skipped here when NetworkControl steps physics in exact lockstep)
    if (!m_ExternalPhysics) {
        float tickInterval = 1.0f / 60.0f;
        m_TimeAccumulator += deltatime;
        while (m_TimeAccumulator >= tickInterval) {
            StepFixedTick(tickInterval);
            m_TimeAccumulator -= tickInterval;
        }
    }

    // --- Run Python scripts after physics ---
    m_Time += deltatime;
    RunScripts(deltatime);

    // Camera movement
    float moveSpeed = 5.0f;
    glm::vec2 newPos = m_Camera.GetCameraPosition() + cameraDir * moveSpeed * deltatime;
    m_Camera.SetCameraPosition(newPos.x, newPos.y);

    // Update animators
    for (EntityID e : registry.ViewAnimators()) {
        auto& animator = registry.GetComponent<AnimatorComponent>(e);
        if (animator.IsActive()) {
            animator.Update(deltatime);
        }
    }

    registry.Update(deltatime);
#ifndef SHAWNTY_CLIENT_ONLY
    m_ScriptEngine.RemoveDead();
#endif
}

void DataDrivenScene::StepFixedTick(float dt)
{
    m_Physics.Update(dt);
    DispatchContacts();
}

// Scripts see contacts after each physics step, so they can't disturb it
void DataDrivenScene::DispatchContacts()
{
#ifdef SHAWNTY_CLIENT_ONLY
    return;
#else
    if (!m_ScriptsEnabled) return;
    const auto isTrigger = [this](EntityID e) {
        return registry.HasComponent<ColliderComponent>(e) && registry.GetComponent<ColliderComponent>(e).IsTrigger();
    };
    const auto report = [&](const std::vector<CollisionEvent>& contacts, const char* trigger, const char* collision) {
        for (const CollisionEvent& c : std::vector<CollisionEvent>(contacts)) {
            const char* event = isTrigger(c.a) || isTrigger(c.b) ? trigger : collision;
            m_ScriptEngine.CallContact(event, c.a, c.b);
            m_ScriptEngine.CallContact(event, c.b, c.a);
        }
    };
    report(m_Physics.GetBegunContacts(), "OnTriggerEnter", "OnCollisionEnter");
    report(m_Physics.GetEndedContacts(), "OnTriggerExit", "OnCollisionExit");
#endif
}

void DataDrivenScene::RunScripts(float deltatime)
{
#ifdef SHAWNTY_CLIENT_ONLY
    (void)deltatime;
    return;
#else
    if (!m_ScriptsEnabled) return;
    SetScriptScene(this);
    if (registry.GetCreatedCount() != m_SeenCreated) {
        m_SeenCreated = registry.GetCreatedCount();
        m_ScriptEngine.AttachNew();
        m_ScriptEngine.StartPendingScripts();
    }
    for (const auto& [player, joined] : std::exchange(m_PlayerEvents, {}))
        m_ScriptEngine.CallPlayerEvent(joined ? "OnPlayerJoined" : "OnPlayerLeft", player);
    for (const auto& [player, target] : std::exchange(m_UIActionEvents, {}))
        m_ScriptEngine.CallUIAction(player, target);
    m_ScriptEngine.UpdateAll(deltatime);
    m_ScriptEngine.RunTimers(deltatime);
    EndScriptInputFrame();
#endif
}

void DataDrivenScene::NotifyPlayer(EntityID player, bool joined)
{
    if (m_ScriptsEnabled) m_PlayerEvents.push_back({player, joined});
}

void DataDrivenScene::NotifyUIAction(EntityID player, const std::string& target)
{
    if (m_ScriptsEnabled && !target.empty()) m_UIActionEvents.push_back({player, target});
}

void DataDrivenScene::Reload()
{
    ENGINE_LOG("Reloading scene from: %s", m_SceneFilePath.c_str());
    if (m_Assets) {
        m_Assets->Reload(ProjectPaths::Root());
    }
    // Keep the socket open, or a save arriving during the reload would be lost
    const int udpSocket = m_UdpSocket;
    m_UdpSocket = -1;
    OnExit();
    m_UdpSocket = udpSocket;
    OnEnter();
    ENGINE_LOG("Scene reloaded successfully");
    if (OnSceneReloadedCallback) {
        OnSceneReloadedCallback();
    }
}

EntityID DataDrivenScene::GetEntityByEditorId(const std::string& editorId) const
{
    auto it = m_EditorIdMap.find(editorId);
    if (it != m_EditorIdMap.end()) return it->second;
    return 0;
}

void DataDrivenScene::BuildDebugRenderables(std::vector<DebugRect>& outDebugRects) const
{
#ifdef ENGINE_DEBUG
    outDebugRects.clear();
    for (EntityID e : registry.ViewPhysicsObjects()) {
        const auto& col = registry.GetComponent<ColliderComponent>(e);
        const auto& trans = registry.GetComponent<TransformComponent>(e);

        auto b = col.GetBounds(trans);
        glm::vec2 size(b.maxX - b.minX, b.maxY - b.minY);
        glm::vec3 pos(b.minX + size.x * 0.5f, b.minY + size.y * 0.5f, 0.0f);

        glm::vec3 cColor = col.IsTrigger() ? glm::vec3(1.0f, 0.0f, 0.0f) : glm::vec3(0.0f, 1.0f, 0.0f);
        outDebugRects.push_back({pos, size, cColor});
    }
    registry.ForEachAlive([&](EntityID e) {
        if (!registry.HasComponent<TilemapComponent>(e) || !registry.HasComponent<TransformComponent>(e)) return;
        const auto& tm = registry.GetComponent<TilemapComponent>(e);
        if (!tm.enabled || !tm.generateColliders) return;
        tm.RebuildMergedColliders();
        const glm::vec2 origin = registry.GetComponent<TransformComponent>(e).GetWorldPosition();
        for (const auto& rect : tm.mergedColliders) {
            outDebugRects.push_back({
                glm::vec3(origin.x + rect.center.x, origin.y + rect.center.y, 0.0f),
                rect.size,
                glm::vec3(0.2f, 0.95f, 0.7f)
            });
        }
    });
#else
    (void)outDebugRects;
#endif
}

void DataDrivenScene::BuildDebugLines(std::vector<DebugLine>& outDebugLines) const
{
    // Draw crosshair at origin
    outDebugLines.push_back({glm::vec2(-0.5f, 0.0f), glm::vec2(0.5f, 0.0f), glm::vec3(1.0f, 0.0f, 0.0f)});
    outDebugLines.push_back({glm::vec2(0.0f, -0.5f), glm::vec2(0.0f, 0.5f), glm::vec3(0.0f, 1.0f, 0.0f)});
}

void DataDrivenScene::SetUdpListenerEnabled(bool enabled)
{
    if (m_UdpListenerEnabled != enabled) {
        m_UdpListenerEnabled = enabled;
        if (m_UdpListenerEnabled) {
            InitUdpListener();
        } else {
            ShutdownUdpListener();
        }
    }
}

void DataDrivenScene::InitUdpListener()
{
#ifdef _WIN32
    return;
#else
    if (!m_UdpListenerEnabled) return;
    if (m_UdpSocket >= 0) return; // Already listening!

    m_UdpSocket = socket(AF_INET, SOCK_DGRAM, 0);
    if (m_UdpSocket >= 0) {
        // Set non-blocking
        int flags = fcntl(m_UdpSocket, F_GETFL, 0);
        fcntl(m_UdpSocket, F_SETFL, flags | O_NONBLOCK);

        struct sockaddr_in addr;
        std::memset(&addr, 0, sizeof(addr));
        addr.sin_family = AF_INET;
        addr.sin_port = htons(static_cast<uint16_t>(s_UdpPort));
        addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK); // 127.0.0.1 (localhost only)

        if (bind(m_UdpSocket, (struct sockaddr*)&addr, sizeof(addr)) < 0) {
            ENGINE_WARN("UDP live sync listener failed to bind to 127.0.0.1:%d (Port likely in use).", s_UdpPort);
            close(m_UdpSocket);
            m_UdpSocket = -1;
        } else {
            ENGINE_LOG("UDP live sync listener bound to 127.0.0.1:%d", s_UdpPort);
        }
    } else {
        ENGINE_ERROR("Failed to create UDP socket for live sync");
    }
#endif
}

void DataDrivenScene::ShutdownUdpListener()
{
#ifndef _WIN32
    if (m_UdpSocket >= 0) {
        close(m_UdpSocket);
        m_UdpSocket = -1;
        ENGINE_LOG("UDP live sync listener closed");
    }
#endif
}

void DataDrivenScene::PollUdpReload()
{
#ifdef _WIN32
    return;
#else
    if (m_UdpSocket < 0) return;

    // Several saves can be queued; one reload covers them all
    bool reload = false;
    std::vector<std::string> commands;
    char buffer[1024];
    ssize_t len;
    while ((len = recv(m_UdpSocket, buffer, sizeof(buffer), 0)) > 0) {
        std::string msg(buffer, static_cast<size_t>(len));
        if (msg == "reload") {
            reload = true;
        } else if (!msg.empty()) {
            commands.push_back(std::move(msg));
        }
    }
    if (OnUdpCommand) {
        for (const std::string& cmd : commands) {
            OnUdpCommand(cmd);
        }
    }
    if (!reload || (OnBeforeReload && !OnBeforeReload())) return;
    ENGINE_LOG("UDP trigger packet received: reloading scene!");
    Reload();
#endif
}
