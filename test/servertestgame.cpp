#include "servertestgame.h"

#include <cstring>
#include <algorithm>
#include "../core/logger.h"
#define ENGINE_CLASS "ServerTestGame"
#include "../core/enginedebug.h"
#include "../objects/components/rigidbodycomponent.h"
#include "../levels/datadrivenscene.h"
#include "../core/projectpaths.h"
#include "../services/networkservice.h"
#include "testnetworkcontrol.h"
#include "../core/devevents.h"
#include "../scripting/scriptengine.h"

#include <cmath>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <map>
#include <set>
#include <utility>
#include <nlohmann/json.hpp>

// Forward declaration for asset compilation function if we want to share it
extern bool WriteTestCompiledAssets(const std::string& rootFolder);

NetworkControl* ServerTestGame::CreateNetworkControl() {
    return new TestNetworkControl(&m_AssetManager);
}

DataDrivenScene* ServerTestGame::GetOrCreateScene(const std::string& rawPath) {
    const std::string path = ProjectPaths::Resolve(rawPath);
    auto it = m_Scenes.find(path);
    if (it != m_Scenes.end()) {
        return it->second;
    }

    ENGINE_LOG("Loading dynamic scene on server: %s", path.c_str());
    DataDrivenScene* scene = new DataDrivenScene(&m_AssetManager, path, nullptr, m_EventService);
    scene->OnSceneReloadedCallback = [this, path]() {
        ENGINE_LOG("Server: Scene '%s' reloaded on disk! Resetting player network states...", path.c_str());
        if (m_NetControl) {
            m_NetControl->OnSceneChanged();
        }
        if (m_NetService) m_Content.Announce(*m_NetService);
    };
    scene->OnBeforeReload = [this, path]() { return PrepareReload(path); };
    scene->OnUdpCommand = [this](const std::string& payload) { HandleUdpCommand(payload); };

    m_Scenes[path] = scene;
    return scene;
}

// Written by the cloud backend. Never sent to clients.
void ServerTestGame::ReadServerSettings()
{
    std::ifstream file(ProjectPaths::Root() + "/server.json");
    if (!file) return;
    try {
        const auto j = nlohmann::json::parse(file);
        m_Content.SetJoinCode(j.value("joinCode", ""));
        std::set<std::string> bans;
        if (j.contains("bannedIps") && j["bannedIps"].is_array()) {
            for (const auto& ip : j["bannedIps"]) {
                if (ip.is_string() && !ip.get<std::string>().empty()) {
                    bans.insert(ip.get<std::string>());
                }
            }
        }
        m_Content.SetBannedIps(bans);
    } catch (const std::exception& e) {
        ENGINE_ERROR("Invalid server.json: %s", e.what());
    }
}

void ServerTestGame::EmitClientRoster()
{
    if (!DevEvents::Enabled()) return;
    nlohmann::json list = nlohmann::json::array();
    for (const ClientPeerInfo& c : m_Content.GetClients()) {
        EntityID eid = m_NetControl ? m_NetControl->GetEntityForPeer(c.peer) : 0;
        list.push_back({
            {"peerId", c.peerId},
            {"entityId", eid},
            {"name", c.name},
            {"ip", c.ip},
            {"isGuest", c.isGuest},
            {"joined", c.joined},
            {"pingMs", c.pingMs},
            {"connectedSec", c.connectedSec},
        });
    }
    DevEvents::EmitRaw({
        {"type", "clients"},
        {"clients", std::move(list)},
    });
}

void ServerTestGame::HandleUdpCommand(const std::string& payload)
{
    try {
        const auto j = nlohmann::json::parse(payload);
        if (!j.is_object()) return;
        const std::string cmd = j.value("cmd", "");
        if (cmd == "kick") {
            const uint32_t peerId = j.value("peerId", 0u);
            std::string name;
            if (peerId > 0 && m_Content.KickPeer(peerId, &name)) {
                DevEvents::Emit("info", "Kicked player " + name + " (#" + std::to_string(peerId) + ")");
                EmitClientRoster();
            }
        } else if (cmd == "ban") {
            const uint32_t peerId = j.value("peerId", 0u);
            const std::string explicitIp = j.value("ip", "");
            std::string bannedIp = explicitIp;
            std::string name;
            if (peerId > 0 && m_Content.BanPeer(peerId, &bannedIp, &name)) {
                DevEvents::Emit("info", "Banned player " + name + " (" + bannedIp + ")");
            } else if (!explicitIp.empty()) {
                m_Content.AddBan(explicitIp);
                DevEvents::Emit("info", "Banned IP " + explicitIp);
            }
            EmitClientRoster();
        } else if (cmd == "unban") {
            const std::string ip = j.value("ip", "");
            if (!ip.empty()) {
                m_Content.RemoveBan(ip);
                DevEvents::Emit("info", "Unbanned IP " + ip);
            }
        }
    } catch (const std::exception& e) {
        ENGINE_WARN("Invalid UDP control command: %s", e.what());
    }
}

// Changes whenever any project file does, including scripts
std::string ServerTestGame::Fingerprint() const
{
    namespace fs = std::filesystem;
    std::map<std::string, std::string> hashes;
    std::error_code ec;
    for (fs::recursive_directory_iterator it(ProjectPaths::Root(), ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code entryError;
        if (!it->is_regular_file(entryError) || it->path().extension() == ".pyc" || it->path().extension() == ".tmp"
            || it->path().filename() == "server.json") continue;
        std::ifstream file(it->path(), std::ios::binary);
        const std::string bytes((std::istreambuf_iterator<char>(file)), std::istreambuf_iterator<char>());
        hashes[it->path().string()] = ToHex(Sha256(bytes.data(), bytes.size()));
    }
    std::string all;
    for (const auto& [path, hash] : hashes) all += path + '\0' + hash + '\n';
    return ToHex(Sha256(all.data(), all.size()));
}

// Checks a saved change before it replaces the running version.
bool ServerTestGame::PrepareReload(const std::string& scenePath)
{
    ReadServerSettings();
    const std::string fingerprint = Fingerprint();
    if (fingerprint == m_LoadedFingerprint) return false;

    std::string problems;
    try {
        std::ifstream file(scenePath);
        const auto scene = nlohmann::json::parse(file).at("scene");
        std::set<std::pair<std::string, std::string>> scripts;
        if (scene.contains("entities")) {
            auto collectScript = [&](const nlohmann::json& script) {
                if (!script.is_object()) return;
                const std::string path = script.value("path", ""), cls = script.value("class", "");
                if (!path.empty() && !cls.empty()) scripts.insert({path, cls});
            };
            for (const auto& entity : scene["entities"]) {
                if (!entity.contains("components") || !entity["components"].is_object()) continue;
                const auto& comps = entity["components"];
                if (comps.contains("script")) collectScript(comps["script"]);
                if (comps.contains("scripts") && comps["scripts"].is_array()) {
                    for (const auto& s : comps["scripts"]) collectScript(s);
                }
            }
        }
        for (const auto& [path, cls] : scripts) {
            std::string error;
            if (!ScriptEngine::CheckScript(path, cls, error)) problems += "\n" + path + ": " + error;
        }
    } catch (const std::exception& e) {
        problems += "\n" + ProjectPaths::MakeRelative(scenePath) + ": " + e.what();
    }
    std::string contentError;
    if (problems.empty() && !m_Content.Load(ProjectPaths::Root(), contentError)) problems = "\n" + contentError;

    if (!problems.empty()) {
        ENGINE_ERROR("Change not applied:%s", problems.c_str());
        DevEvents::Emit("error", "Change not applied, the previous version keeps running:" + problems);
        return false;
    }

    m_LoadedFingerprint = fingerprint;
    DevEvents::ResetSeen();
    DevEvents::Emit("info", "Change applied");
    if (m_NetControl) m_NetControl->RememberPlayerPositions();
    return true;
}

bool ServerTestGame::OnInit()
{
    const std::string compiledRoot = ProjectPaths::Root();

    if (!m_AssetManager.Initialize(compiledRoot, true))
    {
        ENGINE_ERROR("AssetManager failed to initialize");
        return false;
    }

    // Register global change scene callback for Python scripts
    g_ChangeSceneCallback = [this](const std::string& scenePath) { m_PendingScene = scenePath; };

    ReadServerSettings();
    m_LoadedFingerprint = Fingerprint();
    std::string contentError;
    if (!m_Content.Load(ProjectPaths::Root(), contentError)) {
        ENGINE_ERROR("Cannot share project content: %s", contentError.c_str());
        DevEvents::Emit("error", "Players cannot download this project: " + contentError);
    }
    if (m_NetControl) {
        m_NetControl->SetContentServer(&m_Content);
        m_NetControl->SetAssets(&m_AssetManager);
    }
    m_Content.OnClientsChanged = [this]() { EmitClientRoster(); };

    // ---- Create Initial Scene from JSON ----
    DataDrivenScene* initialScene = GetOrCreateScene(ProjectPaths::IsDefault()
        ? "test_compiled/scenes/testscene1.scene" : "scenes/main.scene");
    m_SceneManager.SetInitialScene(initialScene);

    // ---- Wire networking ----
    if (m_NetControl) {
        m_NetControl->BindScene(initialScene, nullptr);
    }

    return true;
}

// Scripts ask for a scene change while the current scene is running them, so it waits until they are done
void ServerTestGame::ApplyPendingScene()
{
    if (m_PendingScene.empty()) return;
    const std::string scenePath = std::exchange(m_PendingScene, {});
    ENGINE_LOG("Changing scene on server: %s", scenePath.c_str());
    DataDrivenScene* targetScene = GetOrCreateScene(scenePath);
    if (m_NetControl) {
        m_NetControl->ForgetPlayerPositions();
        m_NetControl->OnSceneChanged();
    }
    if (m_SceneManager.GetActiveScene() == targetScene) {
        targetScene->OnExit(); // the same scene again: start over
        targetScene->OnEnter();
    } else {
        m_SceneManager.SetActiveScene(targetScene);
    }
    if (m_NetControl) m_NetControl->BindScene(targetScene, nullptr);
}

void ServerTestGame::OnUpdate(float deltaTime)
{
    ApplyPendingScene();
    if (auto* activeDD = dynamic_cast<DataDrivenScene*>(m_SceneManager.GetActiveScene())) {
        activeDD->SetExternalPhysicsStepping(m_NetControl != nullptr);
    }
    if (m_NetControl) {
        float netTickRate = 1.0f / 60.0f; // 60 ticks per second in exact lockstep with physics
        m_NetworkTimeAccumulator += std::min(deltaTime, 0.1f);
        while (m_NetworkTimeAccumulator >= netTickRate) {
            m_NetControl->Tick(netTickRate);
            m_NetworkTimeAccumulator -= netTickRate;
        }
    }

    // Scene update (scripts, animators, timers; physics already stepped in lockstep above)
    m_SceneManager.Update(deltaTime);
    
    Scene* currentScene = m_SceneManager.GetActiveScene();
    if (currentScene) {
        // Server physics config update from network cvars
        if (auto* activeDD = dynamic_cast<DataDrivenScene*>(currentScene)) {
            // Server always enables live sync UDP listener on the active scene
            activeDD->SetUdpListenerEnabled(true);
            if (!m_ReadyReported) {
                m_ReadyReported = true;
                DevEvents::Emit("info", "Game server ready");
            }
            if (DevEvents::Enabled()) {
                m_SnapshotAccumulator += deltaTime;
                m_SnapshotHeartbeat += deltaTime;
                m_RosterAccumulator += deltaTime;
                if (m_SnapshotAccumulator >= 0.1f) {
                    m_SnapshotAccumulator = 0.0f;
                    EmitLiveSnapshot(activeDD);
                }
                if (m_RosterAccumulator >= 2.0f) {
                    m_RosterAccumulator = 0.0f;
                    if (!m_Content.GetClients().empty()) {
                        EmitClientRoster();
                    }
                }
            }
        }
    }
}

void ServerTestGame::EmitLiveSnapshot(DataDrivenScene* activeDD)
{
    if (!activeDD) return;
    auto r3 = [](float v) -> double { return std::round(static_cast<double>(v) * 1000.0) / 1000.0; };
    nlohmann::json ents = nlohmann::json::array();
    auto& reg = activeDD->registry;
    size_t count = 0;
    reg.ForEachAlive([&](EntityID id) {
        if (count >= 120 || !reg.HasComponent<TransformComponent>(id)) return;
        const auto& t = reg.GetComponent<TransformComponent>(id);
        const glm::vec2 wp = t.GetWorldPosition();
        nlohmann::json ej = {
            {"id", id},
            {"n", std::string(reg.GetName(id)).substr(0, 48)},
            {"c", reg.GetCategoryName(id).substr(0, 32)},
            {"x", r3(wp.x)},
            {"y", r3(wp.y)},
            {"w", r3(t.size.x)},
            {"h", r3(t.size.y)},
            {"r", r3(t.rotation)},
        };
        if (reg.HasComponent<SpriteComponent2D>(id)) {
            const auto& sp = reg.GetComponent<SpriteComponent2D>(id);
            if (!sp.objectId.empty()) {
                ej["s"] = sp.objectId;
                ej["f"] = sp.frameIndex;
            }
        }
        ents.push_back(std::move(ej));
        ++count;
    });

    const size_t playerCount = m_NetControl ? m_NetControl->GetActivePlayerEntities().size() : 0;
    nlohmann::json snap = {
        {"type", "snapshot"},
        {"players", playerCount},
        {"scene", ProjectPaths::MakeRelative(activeDD->GetSceneFilePath())},
        {"entities", std::move(ents)},
    };
    const std::string payload = snap.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace);
    if (payload != m_LastSnapshotPayload || m_SnapshotHeartbeat >= 2.0f) {
        m_LastSnapshotPayload = payload;
        m_SnapshotHeartbeat = 0.0f;
        DevEvents::EmitRaw(snap);
    }
}

void ServerTestGame::OnShutdown()
{
    m_SceneManager.Shutdown();

    for (auto& [path, scene] : m_Scenes) {
        delete scene;
    }
    m_Scenes.clear();

    m_AssetManager.Shutdown();
    ENGINE_LOG("ServerTestGame Shutdown");
}

bool ServerTestGame::RunTransitionTest() {
    ENGINE_LOG("=== Running Transition Test ===");

    DataDrivenScene* activeDD = dynamic_cast<DataDrivenScene*>(m_SceneManager.GetActiveScene());
    if (!activeDD) {
        ENGINE_ERROR("No active data driven scene!");
        return false;
    }

    // 1. Locate the trigger entity
    EntityID triggerId = activeDD->GetEntityByEditorId("scene_trigger");
    if (triggerId == 0) {
        ENGINE_ERROR("Could not find trigger entity!");
        return false;
    }

    // 2. Spawn a mock player directly in the registry
    EntityID playerId = activeDD->registry.Create(EntityCategory::Player, "MockPlayer", "Scene");
    
    // 3. Register the mock player in the network control
    TestNetworkControl* netControl = dynamic_cast<TestNetworkControl*>(m_NetControl);
    if (!netControl) {
        ENGINE_ERROR("NetControl is not TestNetworkControl!");
        return false;
    }
    
    // Use an arbitrary mock pointer for the peer
    ENetPeer* mockPeer = reinterpret_cast<ENetPeer*>(0x55555555);
    netControl->AddMockPlayer(mockPeer, playerId);

    // Verify active players returns our mock player
    std::vector<EntityID> players = netControl->GetActivePlayerEntities();
    if (players.size() != 1 || players[0] != playerId) {
        ENGINE_ERROR("Mock player was not registered correctly in NetControl!");
        return false;
    }

    // 4. Trigger overlap enter callback manually
    ENGINE_LOG("Simulating OnTriggerEnter for mock player on trigger");
    activeDD->GetScriptEngine().CallOnTriggerEnter(triggerId, playerId);
    
    ApplyPendingScene();

    // 5. Verify the scene transition occurred!
    DataDrivenScene* newActiveScene = dynamic_cast<DataDrivenScene*>(m_SceneManager.GetActiveScene());
    if (!newActiveScene) {
        ENGINE_ERROR("Active scene is null after transition!");
        return false;
    }

    std::string scenePath = newActiveScene->GetSceneFilePath();
    ENGINE_LOG("After transition, active scene path: %s", scenePath.c_str());

    if (scenePath != "test_compiled/scenes/testscene2.scene") {
        ENGINE_ERROR("Transition failed! Active scene is not testscene2.scene, got: %s", scenePath.c_str());
        return false;
    }

    ENGINE_LOG("=== Transition Test Passed! ===");
    return true;
}

