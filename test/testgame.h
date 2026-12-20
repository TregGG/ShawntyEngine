#pragma once

#include "../core/game.h"
#include "../levels/scenemanager.h"
#include "../render/rendermanager.h"
#include "../assets/assetmanager.h"
#include "../services/contentsync.h"
#include "../services/audioservice.h"
#include "../services/particlesystem.h"
#include "clientlauncher.h"

#include <unordered_map>
#include <string>

class Scene;
class DataDrivenScene;

class TestGame : public Game
{
public:
    bool OnInit() override;
    void OnInput(const Input& input) override;
    void OnUpdate(float deltaTime) override;
    void OnRender() override;
    void OnShutdown() override;

    NetworkControl* CreateNetworkControl() override;

    // Join this address right after starting
    void SetAutoConnect(const std::string& address) {
        m_AutoConnect = address;
        m_LaunchOptions.autoConnect = address;
    }
    void SetLaunchOptions(const ClientLaunchOptions& options) {
        m_LaunchOptions = options;
        if (!options.autoConnect.empty()) m_AutoConnect = options.autoConnect;
    }

private:
    // Helper: Create UI for host/join (called after scene enters)
    void CreateNetworkUI(Scene* scene);

    // Dynamic scene management
    std::unordered_map<std::string, DataDrivenScene*> m_Scenes;
    DataDrivenScene* GetOrCreateScene(const std::string& path);
    void HandleSceneReloaded(const std::string& path, DataDrivenScene* scene);

    // Playing on a server, using content downloaded from it
    ContentClient m_Content;
    std::string m_AutoConnect;
    std::string m_CurrentAddress;
    std::string m_CurrentRoomLabel;
    std::string m_CurrentSceneName;
    std::string m_PendingScene;
    std::string m_MenuRoot;
    bool m_Remote = false;
    bool m_ReturnToMenu = false;
    bool m_WasConnected = false;
    bool m_IntentionalDisconnect = false;
    int m_AutoReconnectAttempts = 0;
    float m_AutoReconnectTimer = -1.0f;
    static constexpr int kMaxAutoReconnects = 3;
    float m_SmoothedFps = 60.0f;

    bool Join(const std::string& address);
    void DisconnectToLauncher(const std::string& banner = "");
    void ReconnectNow();
    void SetStatus(const std::string& text);
    void SwitchProject(const std::string& root, const std::string& scenePath);
    void StartSceneAudioSources(Scene* scene);
    void ResetCameraEffects();
    void ApplyCameraEffect(const CameraEffectPacket& pkt);
    void UpdateCamera(Scene* scene, float deltaTime);

    // Client-side camera follow, bounds, zoom & screen-shake state
    struct CameraRuntimeState {
        float shakeIntensity = 0.0f;
        float shakeDuration = 0.0f;
        float shakeTimer = 0.0f;
        float shakeFrequency = 28.0f;
        float shakeElapsed = 0.0f;
        float shakeSeed = 1.0f;

        bool hasZoomOverride = false;
        float targetZoom = 1.0f;
        float zoomSmoothness = 6.0f;
        float defaultZoom = 1.0f;
        bool defaultZoomCaptured = false;

        bool focusActive = false;
        glm::vec2 focusPos{0.0f, 0.0f};
        float focusTimer = 0.0f; // > 0 = temporary pan; <= 0 = hold until Reset

        glm::vec2 lookAheadCurrent{0.0f, 0.0f};
    };
    CameraRuntimeState m_CamState;

    // Audio playback & 0ms client-side particle simulation
    AudioService m_Audio;
    ParticleSystem m_Particles;

    // 0ms client-side predicted cosmetic projectiles (configured by server via PredictedShotConfig)
    struct PredictedShotRule {
        int inputKey = 0;
        bool isMouse = true;
        bool enabled = true;
        std::string sprite;
        float speed = 14.0f;
        float size = 0.6f;
        float lifetime = 0.18f;
        float cooldown = 0.25f;
        float cdRemaining = 0.0f;
    };
    struct PredictedVisual {
        EntityID entity = 0;
        Scene* scene = nullptr;
        glm::vec2 vel = {0.0f, 0.0f};
        float remaining = 0.0f;
    };
    std::vector<PredictedShotRule> m_PredictedShotRules;
    std::vector<PredictedVisual> m_PredictedVisuals;
    void UpdatePredictedShots(Scene* activeScene, float deltaTime);

    // Networking UI state
    ClientLaunchOptions m_LaunchOptions;
    ClientLauncher m_Launcher;
    class UIText* m_StatusText = nullptr;
    bool m_UIHidden = false;
    
    // Fixed timestep accumulator for networking ticks
    float m_NetworkTimeAccumulator = 0.0f;
};