#include <utility>
#include "testgame.h"

#include "../core/engine.h"
#include "../core/input.h"
#include "../assets/assetmanager.h"
#include "../core/enginedebug.h"
#include "../services/networkservice.h"
#include "testnetworkcontrol.h"
#include "../levels/datadrivenscene.h"
#include "../core/projectpaths.h"
#include "../core/endpoint.h"

#include "../objects/ui/uipanel.h"
#include "../objects/ui/uitext.h"
#include "../objects/ui/uibutton.h"
#include "../objects/ui/uiinputfield.h"
#include "../services/base/eventservice.h"

#include <string>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <GLFW/glfw3.h>
#include <nlohmann/json.hpp>
#ifdef _WIN32
#include <windows.h>
#else
#include <unistd.h>
#endif

namespace {
std::string ResolveAssetPath(const char* rel) {
    namespace fs = std::filesystem;
    std::error_code ec;
    if (fs::exists(rel, ec)) return rel;
    fs::path exePath;
#ifdef _WIN32
    char buf[MAX_PATH] = {0};
    const DWORD len = ::GetModuleFileNameA(nullptr, buf, MAX_PATH);
    if (len > 0 && len < MAX_PATH) exePath = std::string(buf, static_cast<size_t>(len));
#else
    char buf[4096] = {0};
    const ssize_t len = ::readlink("/proc/self/exe", buf, sizeof(buf) - 1);
    if (len > 0) exePath = std::string(buf, static_cast<size_t>(len));
#endif
    if (!exePath.empty()) {
        const fs::path beside = exePath.parent_path() / rel;
        if (fs::exists(beside, ec)) return beside.string();
    }
    return rel;
}
} // namespace

NetworkControl* TestGame::CreateNetworkControl() {
    return new TestNetworkControl(&m_AssetManager);
}

namespace fs = std::filesystem;

// Helper: writes small compiled assets for testing
bool WriteTestCompiledAssets(const std::string& compiledRoot)
{
    try {
        fs::path root(compiledRoot);
        fs::create_directories(root / "textures");
        fs::create_directories(root / "spritesheets");
        fs::create_directories(root / "animations");
        fs::create_directories(root / "objects");

        // --- Write a tiny 2x2 RGBA TGA ---
        std::ofstream tex((root / "textures" / "test.tga").string(), std::ios::binary);
        if (!tex.is_open()) return false;

        unsigned char header[18] = {0};
        header[2] = 2; // uncompressed true-color image
        header[12] = 2; // width low
        header[13] = 0; // width high
        header[14] = 2; // height low
        header[15] = 0; // height high
        header[16] = 32; // bpp
        tex.write(reinterpret_cast<char*>(header), 18);

        // 4 pixels BGRA (2x2)
        unsigned char pixels[16] = {
            0, 0, 255, 255,   // red
            0, 255, 0, 255,   // green
            255, 0, 0, 255,   // blue
            255, 255, 255, 255 // white
        };
        tex.write(reinterpret_cast<char*>(pixels), sizeof(pixels));
        tex.close();

        // --- spritesheet ---
        std::ofstream ss((root / "spritesheets" / "test.ssheet").string());
        ss << "texture:test\n";
        ss << "0: x=0 y=0 w=2 h=2\n";
        ss.close();

        // --- animation set ---
        std::ofstream anim((root / "animations" / "test.anim").string());
        anim << "clip:idle\n";
        anim << "0: frame=0 duration=1.0\n";
        anim.close();

        // --- object descriptor ---
        std::ofstream obj((root / "objects" / "testobj.objasset").string());
        obj << "spritesheet:test\n";
        obj << "animations:test\n";
        obj.close();

        ENGINE_LOG("Wrote test compiled assets to %s", compiledRoot.c_str());
        return true;
    } catch (const std::exception& e) {
        ENGINE_ERROR("WriteTestCompiledAssets error: %s", e.what());
        return false;
    }
}

// ============================================================
// Create the host/join UI on the active scene's registry
// ============================================================
void TestGame::CreateNetworkUI(Scene* scene) {
    bool isConnected = (m_NetService && m_NetService->IsConnected());

    if (isConnected) return;

    // UI Panel Background
    auto panel = std::make_unique<UIPanel>(scene, "MainPanel");
    panel->Position = glm::vec2(50.0f, 50.0f);
    panel->Size = glm::vec2(300.0f, 250.0f);
    panel->BackgroundColor = glm::vec4(0.2f, 0.2f, 0.2f, 0.8f);

    // UI Text
    auto text = std::make_unique<UIText>(scene, "TitleText", &m_FontEngine);
    text->Position = glm::vec2(20.0f, 10.0f);
    text->Text = "Multiplayer Test";
    text->TextColor = glm::vec3(1.0f, 0.8f, 0.0f); // Gold
    panel->AddChild(std::move(text));

    // IP Input Field
    auto inputF = std::make_unique<UIInputField>(scene, "IPInput", m_EventService, &m_FontEngine);
    inputF->Position = glm::vec2(20.0f, 60.0f);
    inputF->Size = glm::vec2(250.0f, 40.0f);

    UIText* rawInputText = inputF->GetTextElement();
    rawInputText->Size = inputF->Size;
    rawInputText->HorizontalAlign = TextAlignment::Left;
    rawInputText->VerticalAlign = VerticalAlignment::Middle;
    rawInputText->Position = glm::vec2(5.0f, 0.0f);
    rawInputText->Text = "127.0.0.1:7777"; // Default address

    // Host Button
    auto hostBtn = std::make_unique<UIButton>(scene, "HostButton", m_EventService);
    hostBtn->Position = glm::vec2(20.0f, 120.0f);
    hostBtn->Size = glm::vec2(120.0f, 40.0f);

    auto hostText = std::make_unique<UIText>(scene, "HostBtnText", &m_FontEngine);
    hostText->Position = glm::vec2(0.0f, 0.0f);
    hostText->Size = hostBtn->Size;
    hostText->HorizontalAlign = TextAlignment::Center;
    hostText->VerticalAlign = VerticalAlignment::Middle;
    hostText->Text = "Host";
    hostText->TextColor = glm::vec3(1.0f);
    hostBtn->AddChild(std::move(hostText));

    // Join Button
    auto joinBtn = std::make_unique<UIButton>(scene, "JoinButton", m_EventService);
    joinBtn->Position = glm::vec2(150.0f, 120.0f);
    joinBtn->Size = glm::vec2(120.0f, 40.0f);

    auto joinText = std::make_unique<UIText>(scene, "JoinBtnText", &m_FontEngine);
    joinText->Position = glm::vec2(0.0f, 0.0f);
    joinText->Size = joinBtn->Size;
    joinText->HorizontalAlign = TextAlignment::Center;
    joinText->VerticalAlign = VerticalAlignment::Middle;
    joinText->Text = "Join";
    joinText->TextColor = glm::vec3(1.0f);
    joinBtn->AddChild(std::move(joinText));

    // Status Text
    auto statusTxt = std::make_unique<UIText>(scene, "StatusText", &m_FontEngine);
    statusTxt->Position = glm::vec2(20.0f, 180.0f);
    statusTxt->Text = "Offline";
    statusTxt->TextColor = glm::vec3(0.5f, 0.5f, 0.5f);
    m_StatusText = statusTxt.get();
    panel->AddChild(std::move(statusTxt));

    // Callbacks
    hostBtn->OnClickCallback = [this]() {
        if (m_NetService) {
            ENGINE_LOG("Host button clicked. Launching dedicated server...");
#ifdef _WIN32
            std::system("start bin\\framework.exe --server");
#elif defined(__APPLE__)
            std::system("open -n ./bin/framework --args --server");
#else
            std::system("./bin/framework --server &");
#endif
            Join("127.0.0.1:7777");
        }
    };

    joinBtn->OnClickCallback = [this, inputPtr = inputF.get()]() {
        if (m_NetService) {
            if (!Join(inputPtr->GetTextElement()->Text)) SetStatus("Enter IP:port or IP:port/CODE");
        }
    };

    panel->AddChild(std::move(inputF));
    panel->AddChild(std::move(hostBtn));
    panel->AddChild(std::move(joinBtn));

    scene->registry.AddUIElement(std::move(panel));
}

bool TestGame::Join(const std::string& address)
{
    std::string host, code;
    int port = 0;
    if (!m_NetService || m_NetService->GetMode() != NetworkMode::Offline) return false;
    if (!ParseEndpoint(address, host, port, code)) {
        ENGINE_WARN("Invalid server address '%s'. Use IP:port or IP:port/CODE", address.c_str());
        return false;
    }
    m_IntentionalDisconnect = false;
    m_CurrentAddress = host + ":" + std::to_string(port) + (code.empty() ? "" : "/" + code);
    m_Content.SetJoinCode(code);
    m_Content.SetRoomInfo(m_CurrentRoomLabel, m_CurrentAddress);
    m_Content.SetPlayerIdentity(m_Launcher.GetDisplayName(), m_Launcher.IsGuest());
    return m_NetService->Connect(host, port);
}

void TestGame::DisconnectToLauncher(const std::string& banner)
{
    m_AutoReconnectAttempts = 0;
    m_AutoReconnectTimer = -1.0f;
    m_WasConnected = false;
    m_IntentionalDisconnect = true;

    if (m_NetService && m_NetService->GetMode() != NetworkMode::Offline) {
        m_NetService->Disconnect();
    }
    m_Content.OnDisconnected();
    if (m_NetControl) {
        m_NetControl->OnSceneChanged();
        m_NetControl->BindScene(nullptr, nullptr);
    }
    if (m_Remote) {
        m_ReturnToMenu = true;
    }
    m_IntentionalDisconnect = false;
    m_Audio.StopAll();
    m_Particles.Clear();
    m_Launcher.NotifyDisconnected(banner);
}

void TestGame::ReconnectNow()
{
    const std::string addr = m_CurrentAddress;
    const std::string label = m_CurrentRoomLabel;
    if (addr.empty()) {
        DisconnectToLauncher();
        return;
    }
    m_AutoReconnectAttempts = 0;
    m_AutoReconnectTimer = -1.0f;
    m_WasConnected = false;
    m_IntentionalDisconnect = true;
    if (m_NetService && m_NetService->GetMode() != NetworkMode::Offline) {
        m_NetService->Disconnect();
    }
    m_Content.OnDisconnected();
    m_IntentionalDisconnect = false;

    m_Launcher.NotifyConnecting(addr, label);
    if (!Join(addr)) {
        DisconnectToLauncher("Could not reconnect to " + addr + ".");
    }
}

void TestGame::SetStatus(const std::string& text)
{
    ENGINE_LOG("%s", text.c_str());
    if (m_StatusText) m_StatusText->Text = text;
}

// Helper: read developer-declared keybinds from <root>/project.json
static std::vector<KeybindEntry> LoadProjectKeybinds(const std::string& root) {
    std::vector<KeybindEntry> out;
    try {
        const fs::path p = fs::path(root) / "project.json";
        if (!fs::exists(p)) return out;
        std::ifstream f(p);
        if (!f.is_open()) return out;
        auto j = nlohmann::json::parse(f);
        if (j.is_object() && j.contains("keybinds") && j["keybinds"].is_array()) {
            for (const auto& item : j["keybinds"]) {
                if (!item.is_object()) continue;
                const std::string key = item.value("key", "");
                const std::string action = item.value("action", "");
                if (!key.empty() && !action.empty()) {
                    out.push_back(KeybindEntry{key, action});
                }
            }
        }
    } catch (...) {
    }
    return out;
}

// Drops everything from the current project and starts another one.
void TestGame::SwitchProject(const std::string& root, const std::string& scenePath)
{
    m_StatusText = nullptr;
    if (m_NetControl) {
        m_NetControl->OnSceneChanged();
        m_NetControl->BindScene(nullptr, nullptr);
    }
    SetScene(nullptr);
    for (auto& [path, scene] : m_Scenes) delete scene;
    m_Scenes.clear();

    ProjectPaths::SetRoot(root);
    m_Audio.SetProjectRoot(root);
    m_Particles.Clear();
    m_AssetManager.Reload(root);
    m_Launcher.SetGameKeybinds(LoadProjectKeybinds(root));
    DataDrivenScene* scene = GetOrCreateScene(scenePath);
    SetScene(scene);
    StartSceneAudioSources(scene);
    if (m_NetControl) m_NetControl->BindScene(scene, nullptr);
}

void TestGame::StartSceneAudioSources(Scene* scene)
{
    if (!scene || !m_Audio.IsAvailable()) return;
    scene->registry.ForEachAlive([&](EntityID eid) {
        if (!scene->registry.HasComponent<AudioSourceComponent>(eid)) return;
        const auto& src = scene->registry.GetComponent<AudioSourceComponent>(eid);
        if (!src.playOnStart || src.clip.empty()) return;
        if (src.bus == "music") {
            m_Audio.PlayMusic(src.clip, src.volume, src.loop);
        } else {
            glm::vec2 pos(0.0f);
            if (scene->registry.HasComponent<TransformComponent>(eid)) {
                pos = scene->registry.GetComponent<TransformComponent>(eid).GetWorldPosition();
            }
            m_Audio.PlaySound(src.clip, src.volume, src.pitch, pos.x, pos.y, src.spatial, src.maxDistance);
        }
    });
}

DataDrivenScene* TestGame::GetOrCreateScene(const std::string& rawPath) {
    const std::string path = ProjectPaths::Resolve(rawPath);
    auto it = m_Scenes.find(path);
    if (it != m_Scenes.end()) {
        return it->second;
    }

    ENGINE_LOG("Loading dynamic scene on client: %s", path.c_str());
    DataDrivenScene* scene = new DataDrivenScene(&m_AssetManager, path, &m_FontEngine, m_EventService);
    scene->SetScriptsEnabled(!m_Remote);
    scene->OnSceneReloadedCallback = [this, path, scene]() {
        this->HandleSceneReloaded(path, scene);
    };

    scene->registry.SetUIActionCallback([this, scene](const std::string& action, const std::string& target) {
        if (m_Remote && (action == "Host" || action == "Join")) {
            return; // a downloaded project may not start servers or redirect players
        }
        if (action == "Host") {
            ENGINE_LOG("Host Action triggered. Launching dedicated server...");
#ifdef _WIN32
            std::system("start bin\\framework.exe --server");
#elif defined(__APPLE__)
            std::system("open -n ./bin/framework --args --server");
#else
            std::system("./bin/framework --server &");
#endif
            Join("127.0.0.1:7777");
        } else if (action == "Join") {
            std::string address = "127.0.0.1:7777";
            if (!target.empty() && scene) {
                if (auto inputF = scene->registry.FindUIElementRecursive(target)) {
                    if (auto uiInput = dynamic_cast<UIInputField*>(inputF)) {
                        if (uiInput->GetTextElement()) address = uiInput->GetTextElement()->Text;
                    }
                }
            }
            Join(address);
        } else if (action == "Quit") {
            ENGINE_LOG("Quit Action triggered.");
            exit(0);
        } else if (action == "ToggleActive") {
            if (scene) {
                if (auto targetElement = scene->registry.FindUIElementRecursive(target)) {
                    targetElement->Active = !targetElement->Active;
                    ENGINE_LOG("ToggleActive triggered for %s. Active is now %d", target.c_str(), targetElement->Active);
                } else {
                    ENGINE_LOG("ToggleActive failed: Could not find UI element with Editor ID %s", target.c_str());
                }
            }
        }
    });

    m_Scenes[path] = scene;
    return scene;
}

void TestGame::HandleSceneReloaded(const std::string& path, DataDrivenScene* scene) {
    ENGINE_LOG("Client: Scene '%s' reloaded locally!", path.c_str());
    m_Launcher.SetGameKeybinds(LoadProjectKeybinds(ProjectPaths::Root()));
    m_Audio.StopAll();
    m_Particles.Clear();
    StartSceneAudioSources(scene);
    if (m_NetControl && m_SceneManager.GetActiveScene() == scene) {
        m_NetControl->OnSceneChanged();
        if (m_NetService && m_NetService->GetMode() == NetworkMode::Offline) {
            m_NetControl->SpawnLocalPlayer();
        }
    }
}

// ============================================================
// OnInit
// ============================================================
bool TestGame::OnInit()
{
    ENGINE_LOG("OnInit");

    const std::string compiledRoot = ProjectPaths::Root();

    if (!m_AssetManager.Initialize(compiledRoot, false))
    {
        ENGINE_ERROR("AssetManager failed to initialize");
        return false;
    }

    ENGINE_LOG("AssetManager initialized, initializing RenderManager");
    if (!m_RenderManager.Initialize())
    {
        ENGINE_ERROR("RenderManager failed to initialize");
        return false;
    }
    m_RenderManager.SetParticleSystem(&m_Particles);

    ENGINE_LOG("RenderManager initialized, creating FontEngine");
    m_FontEngine.Init();
    m_FontEngine.LoadFont(ResolveAssetPath("assets/comic.ttf"), 24);

    m_Audio.Init(!GetWindow());
    m_Audio.SetProjectRoot(compiledRoot);

#ifndef SHAWNTY_CLIENT_ONLY
    // Register global change scene callback for Python scripts
    g_ChangeSceneCallback = [this](const std::string& scenePath) { m_PendingScene = scenePath; };
#endif

    // ---- Create Initial Scene from JSON ----
    DataDrivenScene* initialScene = GetOrCreateScene(ProjectPaths::IsDefault()
        ? "test_compiled/scenes/mainmenu.scene" : "scenes/main.scene");
    m_SceneManager.SetInitialScene(initialScene);
    m_RenderManager.BindScene(initialScene);

    // ---- Wire networking (Option C: game code handles this) ----
    if (m_NetControl) {
        m_NetControl->BindScene(initialScene, nullptr); // Input set later in OnInput
        
        m_NetControl->OnClientConnectedCallback = [this](const std::string& sceneName) {
            ENGINE_LOG("Connected! Server requests scene: %s", sceneName.c_str());
            if (!IsSafeContentPath(sceneName) || sceneName.compare(0, 7, "scenes/") != 0) {
                ENGINE_ERROR("Server requested an invalid scene");
                m_NetService->Disconnect();
                m_ReturnToMenu = true;
                return;
            }
            DataDrivenScene* targetScene = GetOrCreateScene(sceneName);
            if (targetScene) {
                if (m_SceneManager.GetActiveScene() == targetScene) {
                    targetScene->Reload();
                } else {
                    this->SetScene(targetScene);
                }
                m_NetControl->BindScene(targetScene, nullptr);
                m_NetControl->SpawnLocalPlayer();
                m_CurrentSceneName = sceneName;
                m_WasConnected = true;
                m_AutoReconnectAttempts = 0;
                m_AutoReconnectTimer = -1.0f;
                m_UIHidden = true;
                m_Launcher.NotifyConnected();
            } else {
                ENGINE_ERROR("Unknown scene requested by server: %s", sceneName.c_str());
            }
        };
    }

    m_MenuRoot = ProjectPaths::Root();
    if (m_NetControl && m_NetService) {
        m_NetControl->SetContentClient(&m_Content);
        m_NetControl->SetAssets(&m_AssetManager);
        m_NetService->OnConnected = [this]() {
            SetStatus("Joining...");
            m_Launcher.NotifyProgress("Connected — syncing project assets...", 0.0f);
            m_Content.OnConnected(*m_NetService);
        };
        m_NetService->OnDisconnected = [this](uint32_t reason) {
            m_Content.OnDisconnected();
            if (m_IntentionalDisconnect) {
                m_IntentionalDisconnect = false;
                return;
            }
            // Auto-reconnect on unexpected mid-game drops (e.g. Web Editor "Restart Server")
            if (reason == 0 && m_WasConnected && !m_CurrentAddress.empty() && m_AutoReconnectAttempts < kMaxAutoReconnects) {
                m_AutoReconnectAttempts++;
                m_AutoReconnectTimer = 1.2f;
                ENGINE_WARN("Connection dropped — auto-reconnecting (%d/%d)...", m_AutoReconnectAttempts, kMaxAutoReconnects);
                m_Launcher.NotifyReconnecting(m_CurrentAddress, m_CurrentRoomLabel, m_AutoReconnectAttempts, kMaxAutoReconnects);
                return;
            }
            const bool exhausted = (reason == 0 && m_AutoReconnectAttempts >= kMaxAutoReconnects);
            m_AutoReconnectAttempts = 0;
            m_AutoReconnectTimer = -1.0f;
            m_WasConnected = false;
            const std::string desc = exhausted
                ? "Server went offline (could not reconnect)."
                : std::string(DescribeDisconnect(reason));
            ENGINE_WARN("%s", desc.c_str());
            m_ReturnToMenu = m_Remote;
            m_Launcher.NotifyDisconnected(desc);
        };
        m_Content.OnProgress = [this](size_t done, size_t total) {
            if (total > 0) {
                const std::string msg = "Downloading assets " + std::to_string(done) + "/" + std::to_string(total) + "...";
                SetStatus(msg);
                m_Launcher.NotifyProgress(msg, static_cast<float>(done) / static_cast<float>(total));
            }
        };
        m_Content.OnError = [this](const std::string& error) {
            ENGINE_ERROR("%s", error.c_str());
            m_Launcher.NotifyDisconnected(error);
        };
        m_Content.OnContent = [this](const std::string& root) {
            m_Remote = true;
            m_Launcher.NotifyProgress("Loading scene...", 1.0f);
            SwitchProject(root, "scenes/main.scene");
            m_Content.SendReady(*m_NetService);
        };
    }

    // UI Actions are now registered in GetOrCreateScene

    // ---- Client: server command handler for other commands if needed ----
    if (m_NetControl) {
        m_NetControl->OnServerCommandReceived = [this](const std::string& command) {
            // Can add other commands here later
            ENGINE_LOG("Received server command: %s", command.c_str());
        };
        m_NetControl->OnHudUpdateCallback = [this](const std::string& id, const std::string& text,
                                                   float x, float y, float scale, float r, float g, float b) {
            Scene* scene = m_SceneManager.GetActiveScene();
            if (!scene) return;
            const std::string uiName = "__hud_" + id;
            UIObject* existing = scene->registry.FindUIElementRecursive(uiName);
            UIText* hudText = existing ? dynamic_cast<UIText*>(existing) : nullptr;
            if (!hudText) {
                if (text.empty()) return;
                auto created = std::make_unique<UIText>(scene, uiName, &m_FontEngine);
                created->HorizontalAlign = TextAlignment::Left;
                created->VerticalAlign = VerticalAlignment::Top;
                hudText = created.get();
                scene->registry.AddUIElement(std::move(created));
            }
            hudText->Position = glm::vec2(x, y);
            hudText->Scale = scale;
            hudText->Text = text;
            hudText->TextColor = glm::vec3(r, g, b);
            hudText->Active = !text.empty();
        };
        m_NetControl->OnAudioEventCallback = [this](AudioEventAction action, const std::string& clip,
                                                    float volume, float pitch, float x, float y,
                                                    bool loop, bool spatial, float maxDistance) {
            if (action == AudioEventAction::PlaySfx) {
                m_Audio.PlaySound(clip, volume, pitch, x, y, spatial, maxDistance);
            } else if (action == AudioEventAction::PlayMusic) {
                m_Audio.PlayMusic(clip, volume, loop);
            } else if (action == AudioEventAction::StopMusic) {
                m_Audio.StopMusic();
            }
        };
        m_NetControl->OnParticleBurstCallback = [this](const ParticleBurstPacket& pkt) {
            const glm::vec4 c0(pkt.r0 / 255.0f, pkt.g0 / 255.0f, pkt.b0 / 255.0f, pkt.a0 / 255.0f);
            const glm::vec4 c1(pkt.r1 / 255.0f, pkt.g1 / 255.0f, pkt.b1 / 255.0f, pkt.a1 / 255.0f);
            m_Particles.SpawnQuickBurst(
                glm::vec2(pkt.x, pkt.y),
                static_cast<int>(pkt.count),
                pkt.speed,
                pkt.angleDeg,
                pkt.spreadDeg,
                pkt.gravity,
                pkt.sizeStart,
                pkt.sizeEnd,
                pkt.lifetime,
                c0,
                c1,
                static_cast<ParticleComponent::Shape>(pkt.shape),
                (pkt.flags & ParticleBurstPacket::kFlagAdditive) != 0);
        };
        if (std::getenv("ENGINE_BOT") && m_AutoConnect.empty()) {
            ENGINE_LOG("Bot mode: Auto-connecting to local server");
            Join("127.0.0.1:7777");
        }
    }

    // ---- Native Charcoal & Vermilion Client Launcher ----
    if (GetWindow()) {
        m_Launcher.Init(GetWindow(), m_LaunchOptions);
        m_Launcher.OnJoinRequested = [this](const std::string& address, const std::string& label) {
            m_CurrentRoomLabel = label.empty() ? address : label;
            return Join(address);
        };
        m_Launcher.OnCancelConnect = [this]() {
            DisconnectToLauncher("");
        };
        m_Launcher.OnDisconnectRequested = [this]() {
            DisconnectToLauncher("");
        };
        m_Launcher.OnReconnectRequested = [this]() {
            ReconnectNow();
        };
        m_Launcher.OnQuitRequested = [this]() {
            DisconnectToLauncher("");
            if (GetWindow()) glfwSetWindowShouldClose(GetWindow(), GLFW_TRUE);
        };
        m_Launcher.OnAudioSettingsChanged = [this](const AudioSettings& s) {
            m_Audio.SetMasterVolume(s.master);
            m_Audio.SetSfxVolume(s.sfx);
            m_Audio.SetMusicVolume(s.music);
            m_Audio.SetMuted(s.muted);
        };
        m_Launcher.SetAudioSettings({
            m_Audio.GetMasterVolume(),
            m_Audio.GetSfxVolume(),
            m_Audio.GetMusicVolume(),
            m_Audio.IsMuted()
        });
    }

    if (!m_AutoConnect.empty()) {
        m_CurrentRoomLabel = m_AutoConnect;
        m_Launcher.NotifyConnecting(m_AutoConnect);
        if (!Join(m_AutoConnect)) {
            m_Launcher.NotifyDisconnected("Invalid server address: " + m_AutoConnect);
        }
    }

    ENGINE_LOG("OnInit completed");
    return true;
}

// ============================================================
// OnInput
// ============================================================
void TestGame::OnInput(const Input& input)
{
    // In-game shortcuts: F3 Debug HUD & ESC Pause Menu
    if (!m_Launcher.IsOpen() && !m_Launcher.IsReconnecting()) {
        if (input.IsKeyPressed(GLFW_KEY_F3)) {
            m_Launcher.ToggleDebugHud();
        }
        if (input.IsKeyPressed(GLFW_KEY_ESCAPE)) {
            m_Launcher.TogglePauseMenu();
        }
    }

    // While Launcher, Pause Menu, or Reconnecting overlay is active, feed neutral input so no keys stick
    if (m_Launcher.IsBlockingInput()) {
        static const Input kEmptyInput;
        if (m_SceneManager.GetActiveScene()) {
            m_SceneManager.GetActiveScene()->SetInput(kEmptyInput);
        }
        return;
    }

    // Pass input reference to active scene dynamically
    if (m_SceneManager.GetActiveScene())
    {
        m_SceneManager.GetActiveScene()->SetInput(input);
    }
}

// ============================================================
// OnUpdate — Option C: game code drives network + trigger logic
// ============================================================
void TestGame::OnUpdate(float deltaTime)
{
    m_Launcher.Update(deltaTime);

    // Handle scheduled auto-reconnect after an unexpected server restart
    if (m_AutoReconnectTimer >= 0.0f) {
        m_AutoReconnectTimer -= deltaTime;
        if (m_AutoReconnectTimer < 0.0f) {
            if (!Join(m_CurrentAddress)) {
                DisconnectToLauncher("Server went offline (could not reconnect).");
            }
        }
    }

    // Update live in-game telemetry (Pause Menu ping + F3 Debug HUD)
    if (deltaTime > 0.0001f) {
        const float instFps = 1.0f / deltaTime;
        m_SmoothedFps = m_SmoothedFps * 0.9f + instFps * 0.1f;
    }
    {
        InGameTelemetry t;
        t.fps = m_SmoothedFps;
        t.frameMs = (m_SmoothedFps > 0.1f) ? (1000.0f / m_SmoothedFps) : 0.0f;
        t.pingMs = m_NetService ? m_NetService->GetPingMs() : -1;
        t.packetsPerSec = m_NetService ? m_NetService->GetPacketsPerSecond() : 0;
        t.clientLeadTicks = m_NetControl ? m_NetControl->GetClientLead() : 0;
        t.rollbackCount = m_NetControl ? m_NetControl->GetRollbackCount() : 0;
        Scene* activeScene = m_SceneManager.GetActiveScene();
        t.entityCount = activeScene ? activeScene->registry.CountAlive() : 0;
        t.sceneName = m_CurrentSceneName;
        t.roomAddress = m_CurrentAddress;
        t.roomLabel = m_CurrentRoomLabel;
        m_Launcher.SetTelemetry(t);
    }

    // Scene update (physics, animators, etc.)
    if (!m_PendingScene.empty()) {
        const std::string scenePath = std::exchange(m_PendingScene, {});

        DataDrivenScene* targetScene = GetOrCreateScene(scenePath);
        if (targetScene) {
            if (m_SceneManager.GetActiveScene() == targetScene) {
                targetScene->Reload();
            } else {
                this->SetScene(targetScene);
                if (m_NetControl) {
                    m_NetControl->OnSceneChanged();
                    m_NetControl->BindScene(targetScene, nullptr);
                    m_NetControl->SpawnLocalPlayer();
                }
            }
        }
    }

    if (m_ReturnToMenu) {
        m_ReturnToMenu = false;
        m_Remote = false;
        m_UIHidden = false;
        SwitchProject(m_MenuRoot, m_MenuRoot == ProjectPaths::kDefaultRoot ? "test_compiled/scenes/mainmenu.scene" : "scenes/main.scene");
    }

    // --- Network ticks + physics run in exact 1-to-1 lockstep when online ---
    const bool online = m_NetService && m_NetService->GetMode() != NetworkMode::Offline && m_NetControl;
    if (auto* activeDD = dynamic_cast<DataDrivenScene*>(m_SceneManager.GetActiveScene())) {
        activeDD->SetExternalPhysicsStepping(online);
    }
    if (online) {
        Scene* activeScene = m_SceneManager.GetActiveScene();
        if (activeScene) {
            m_NetControl->BindScene(activeScene, const_cast<Input*>(activeScene->GetInput()));
        }

        float tickInterval = 1.0f / 60.0f; // 60 ticks per second for lower input latency
        m_NetworkTimeAccumulator += std::min(deltaTime, 0.1f);
        while (m_NetworkTimeAccumulator >= tickInterval) {
            m_NetControl->Tick(tickInterval);
            m_NetworkTimeAccumulator -= tickInterval;
        }
    }

    m_SceneManager.Update(deltaTime);

    // Step 0ms client-side particles & audio listener
    if (Scene* activeScene = m_SceneManager.GetActiveScene()) {
        m_Particles.Update(activeScene, deltaTime);
        const glm::vec2 cam = activeScene->GetCamera().GetCameraPosition();
        m_Audio.Update(cam.x, cam.y);
    } else {
        m_Audio.Update(0.0f, 0.0f);
    }

    // Smooth camera follow for local player when enabled on the scene
    if (m_NetService && m_NetService->GetMode() != NetworkMode::Offline && m_NetControl) {
        Scene* activeScene = m_SceneManager.GetActiveScene();
        if (activeScene && activeScene->GetCameraFollow()) {
            EntityID localPlayer = m_NetControl->GetLocalPlayerID();
            if (localPlayer != 0 && activeScene->registry.HasComponent<TransformComponent>(localPlayer)) {
                const glm::vec2 target = activeScene->registry.GetComponent<TransformComponent>(localPlayer).position;
                const glm::vec2 cur = activeScene->GetCamera().GetCameraPosition();
                const float smooth = activeScene->GetCameraSmoothness();
                const float alpha = smooth <= 0.0f ? 1.0f : std::min(1.0f, deltaTime * smooth);
                const glm::vec2 next = cur + (target - cur) * alpha;
                activeScene->GetCamera().SetCameraPosition(next.x, next.y);
            }
        }
    }

    // --- Physics configuration from network settings (non-remote local overrides only) ---
    DataDrivenScene* activeDD = dynamic_cast<DataDrivenScene*>(m_SceneManager.GetActiveScene());
    if (activeDD && m_NetService) {
        if (!m_Remote) {
            activeDD->GetPhysics().SetPreventPlayerPlayerPushing(m_NetService->IsPlayerPushingPrevented());
            activeDD->GetPhysics().SetPlayersTransparent(m_NetService->IsPlayersTransparent());
        }
        
        // Enable UDP hot reload listener only when offline (single player)
        activeDD->SetUdpListenerEnabled(m_NetService->GetMode() == NetworkMode::Offline);
    }

    // --- Status text UI updates ---
    if (m_NetService) {
        if (m_NetService->GetMode() == NetworkMode::Offline) {
            if (m_StatusText) m_StatusText->Text = "Offline";
        } else if (m_NetService->GetMode() == NetworkMode::Server) {
            if (m_StatusText) m_StatusText->Text = "Hosting Server";
        } else {
            if (m_NetService->IsConnected()) {
                if (m_StatusText) m_StatusText->Text = "Connected to Server";
            } else {
                if (m_StatusText) m_StatusText->Text = "Connecting...";
            }
        }
    }

    // --- Clear UI menu once client connects ---
    if (m_NetService && m_NetService->GetMode() == NetworkMode::Client) {
        if (m_NetService->IsConnected() && !m_UIHidden && !m_Remote) {
            Scene* scene = m_SceneManager.GetActiveScene();
            if (scene) {
                scene->registry.ClearUIElements();
            }
            m_StatusText = nullptr;
            m_UIHidden = true;
        }
    }
}

// ============================================================
// OnRender
// ============================================================
void TestGame::OnRender()
{
    m_RenderManager.BeginFrame();
    if (!m_Launcher.IsOpen()) {
        m_RenderManager.Render();
    }
    m_RenderManager.EndFrame();
    m_Launcher.Render();
}

// ============================================================
// OnShutdown
// ============================================================
void TestGame::OnShutdown()
{
    m_Particles.Clear();
    m_Audio.Shutdown();
    m_Launcher.Shutdown();
    m_RenderManager.Shutdown();
    m_SceneManager.Shutdown();

    for (auto& [path, scene] : m_Scenes) {
        delete scene;
    }
    m_Scenes.clear();

    m_AssetManager.Shutdown();

    m_FontEngine.Shutdown();
    ENGINE_LOG("Shutdown");
}
