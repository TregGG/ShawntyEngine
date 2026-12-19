#pragma once

#include "../services/cloudclient.h"
#include "../services/contentsync.h"

#include <functional>
#include <string>
#include <vector>

struct GLFWwindow;
struct ImFont;

struct ClientLaunchOptions {
    std::string executablePath;
    std::string apiUrl;       // Empty = use CloudClient::DefaultApiUrl()
    std::string autoConnect;  // Optional --connect host:port/CODE
    std::string displayName;  // Optional --name
    bool startAsGuest = false;
};

struct KeybindEntry {
    std::string key;
    std::string action;
};

struct AudioSettings {
    float master = 0.85f;
    float sfx = 1.0f;
    float music = 0.70f;
    bool muted = false;
};

struct InGameTelemetry {
    float fps = 0.0f;
    float frameMs = 0.0f;
    int pingMs = -1;
    int packetsPerSec = 0;
    uint32_t clientLeadTicks = 0;
    uint32_t rollbackCount = 0;
    size_t entityCount = 0;
    std::string sceneName;
    std::string roomAddress;
    std::string roomLabel;
};

class ClientLauncher {
public:
    ClientLauncher() = default;
    ~ClientLauncher();

    bool Init(GLFWwindow* window, const ClientLaunchOptions& options);
    void Shutdown();

    void Update(float dt);
    void Render();

    // UI visibility & input gating
    bool IsOpen() const { return m_Visible; }
    bool IsPauseOpen() const { return !m_Visible && m_PauseOpen; }
    bool IsReconnecting() const { return m_Reconnecting; }
    bool IsBlockingInput() const { return m_Visible || m_PauseOpen || m_Reconnecting; }
    void SetVisible(bool visible) { m_Visible = visible; }

    void TogglePauseMenu();
    void ClosePauseMenu() { m_PauseOpen = false; m_PauseKeybindsOpen = false; }
    void ToggleDebugHud() { m_DebugHudOpen = !m_DebugHudOpen; }
    bool IsDebugHudOpen() const { return m_DebugHudOpen; }
    void SetTelemetry(const InGameTelemetry& t) { m_Telemetry = t; }
    void SetGameKeybinds(std::vector<KeybindEntry> keybinds) { m_GameKeybinds = std::move(keybinds); }
    void SetAudioSettings(const AudioSettings& s) { m_Audio = s; }

    // Connection lifecycle notifications from TestGame
    void NotifyConnecting(const std::string& address, const std::string& label = "");
    void NotifyReconnecting(const std::string& address, const std::string& label, int attempt, int maxAttempts);
    void NotifyProgress(const std::string& statusText, float progress01 = -1.0f);
    void NotifyConnected();
    void NotifyDisconnected(const std::string& reason);

    const std::string& GetDisplayName() const { return m_DisplayName; }
    const std::string& GetActiveApiUrl() const { return m_ApiUrl; }
    const std::string& GetActiveRoomAddress() const { return m_ActiveRoomAddress; }
    const std::string& GetActiveRoomLabel() const { return m_ActiveRoomLabel; }
    bool IsGuest() const { return m_GuestMode || m_AuthToken.empty(); }

    // Callbacks wired by TestGame
    std::function<bool(const std::string& address, const std::string& label)> OnJoinRequested;
    std::function<void()> OnCancelConnect;
    std::function<void()> OnDisconnectRequested;
    std::function<void()> OnReconnectRequested;
    std::function<void()> OnQuitRequested;
    std::function<void(const AudioSettings&)> OnAudioSettingsChanged;

private:
    enum class Screen {
        Auth,
        Hub,
    };

    enum class HubTab {
        Projects,
        Join,
        Cache,
    };

    void ApplyCharcoalVermilionTheme();
    void LoadFonts();
    void ProcessCloudResults();
    void AddRecentRoom(const std::string& address, const std::string& label);
    void RemoveRecentRoom(size_t index);
    void PersistState();
    void BeginJoin(const std::string& rawAddress, const std::string& label);
    void SpawnGuestInstance(const std::string& optionalConnectAddr = "");

    void DrawBackgroundGrid();
    void DrawTopBar();
    void DrawAuthCard();
    void DrawProjectsTab();
    void DrawJoinTab();
    void DrawCacheTab();
    void RefreshCacheStats();
    void DrawConnectingModal();
    void DrawPauseOverlay();
    void DrawKeybindsModal();
    void DrawReconnectingOverlay();
    void DrawDebugHud();
    void DrawToast();

    GLFWwindow* m_Window = nullptr;
    bool m_Initialized = false;
    bool m_Visible = true;
    bool m_PauseOpen = false;
    bool m_PauseKeybindsOpen = false;
    bool m_DebugHudOpen = false;
    bool m_Reconnecting = false;
    int m_ReconnectAttempt = 0;
    int m_ReconnectMaxAttempts = 3;
    InGameTelemetry m_Telemetry;
    std::vector<KeybindEntry> m_GameKeybinds;
    AudioSettings m_Audio;
    std::string m_ActiveRoomAddress;
    std::string m_ActiveRoomLabel;

    ClientLaunchOptions m_Options;
    CloudClient m_Cloud;

    // Fonts
    ImFont* m_FontBody = nullptr;
    ImFont* m_FontDisplay = nullptr;
    ImFont* m_FontHeading = nullptr;
    ImFont* m_FontMono = nullptr;

    // Navigation & auth state
    Screen m_Screen = Screen::Auth;
    HubTab m_HubTab = HubTab::Projects;
    bool m_RegisterMode = false;
    bool m_GuestMode = false;
    bool m_RememberLogin = true;
    bool m_ShowPassword = false;
    bool m_AutoVerifyInFlight = false;

    std::string m_ApiUrl;
    std::string m_AuthToken;
    std::string m_UserEmail;
    std::string m_DisplayName;
    std::vector<CloudProject> m_Projects;
    std::vector<RecentRoom> m_RecentRooms;
    bool m_ProjectsLoaded = false;
    CacheStats m_CacheStats;
    bool m_CacheLoaded = false;
    bool m_ConfirmClearAll = false;

    // Starting/connecting state
    bool m_Connecting = false;
    std::string m_StartingProjectId;
    std::string m_StartingProjectName;
    std::string m_ConnectTarget;
    std::string m_ConnectStatus;
    float m_ConnectProgress = -1.0f;

    // Banner / toast feedback
    std::string m_ErrorBanner;
    std::string m_ToastText;
    float m_ToastTimer = 0.0f;

    // Input buffers
    char m_EmailBuf[256] = {0};
    char m_PasswordBuf[128] = {0};
    char m_ApiBuf[256] = {0};
    char m_JoinAddrBuf[256] = {0};
    char m_DisplayNameBuf[64] = {0};
    char m_ProjectFilterBuf[128] = {0};
    bool m_ShowCustomApi = false;
};
