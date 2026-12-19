#include "clientlauncher.h"
#include "../core/endpoint.h"
#include "../core/enginedebug.h"

#include <glad/glad.h>
#include <GLFW/glfw3.h>
#include <imgui.h>
#include <imgui_impl_glfw.h>
#include <imgui_impl_opengl3.h>

#include <algorithm>
#include <cctype>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <random>

#ifdef _WIN32
#include <windows.h>
#include <process.h>
#else
#include <unistd.h>
#endif

namespace fs = std::filesystem;

namespace {

// Stitch Charcoal & Vermilion Studio Palette
constexpr ImVec4 kSurfLowest    = ImVec4(0.063f, 0.055f, 0.059f, 1.0f); // #100E0F
constexpr ImVec4 kSurfPage      = ImVec4(0.082f, 0.075f, 0.078f, 1.0f); // #151314
constexpr ImVec4 kSurfLow       = ImVec4(0.114f, 0.106f, 0.110f, 1.0f); // #1D1B1C
constexpr ImVec4 kSurfCard      = ImVec4(0.129f, 0.122f, 0.125f, 1.0f); // #211F20
constexpr ImVec4 kSurfHigh      = ImVec4(0.173f, 0.161f, 0.165f, 1.0f); // #2C292A
constexpr ImVec4 kSurfHighest   = ImVec4(0.216f, 0.204f, 0.208f, 1.0f); // #373435

constexpr ImVec4 kOnSurface     = ImVec4(0.906f, 0.882f, 0.886f, 1.0f); // #E7E1E2
constexpr ImVec4 kOnSurfaceVar  = ImVec4(0.780f, 0.639f, 0.627f, 1.0f); // #C7A3A0
constexpr ImVec4 kOutline       = ImVec4(0.561f, 0.435f, 0.427f, 1.0f); // #8F6F6D
constexpr ImVec4 kOutlineVar    = ImVec4(0.196f, 0.176f, 0.180f, 1.0f); // #322D2E

constexpr ImVec4 kVermilion     = ImVec4(1.000f, 0.329f, 0.318f, 1.0f); // #FF5451
constexpr ImVec4 kVermilionHov  = ImVec4(1.000f, 0.702f, 0.678f, 1.0f); // #FFB3AD
constexpr ImVec4 kVermilionInk  = ImVec4(0.255f, 0.000f, 0.016f, 1.0f); // #410004

constexpr ImVec4 kSky           = ImVec4(0.482f, 0.816f, 1.000f, 1.0f); // #7BD0FF
constexpr ImVec4 kSkyBg         = ImVec4(0.000f, 0.298f, 0.412f, 1.0f); // #004C69
constexpr ImVec4 kSkyInk        = ImVec4(0.769f, 0.906f, 1.000f, 1.0f); // #C4E7FF

constexpr ImVec4 kTeal          = ImVec4(0.412f, 0.847f, 0.831f, 1.0f); // #69D8D4
constexpr ImVec4 kTealBg        = ImVec4(0.000f, 0.314f, 0.306f, 1.0f); // #00504E
constexpr ImVec4 kTealInk       = ImVec4(0.529f, 0.957f, 0.941f, 1.0f); // #87F4F0

constexpr ImVec4 kErrorBg       = ImVec4(0.576f, 0.000f, 0.039f, 0.85f); // #93000A
constexpr ImVec4 kErrorInk      = ImVec4(1.000f, 0.855f, 0.839f, 1.0f);  // #FFDAD6

void CopyStrToBuf(char* dst, size_t cap, const std::string& src) {
    if (cap == 0) return;
    const size_t n = std::min(src.size(), cap - 1);
    std::memcpy(dst, src.data(), n);
    dst[n] = '\0';
}

std::string MakeRandomGuestName() {
    std::random_device rd;
    std::mt19937 gen(rd());
    std::uniform_int_distribution<int> dist(1000, 9999);
    return "Guest_" + std::to_string(dist(gen));
}

std::string EmailHandle(const std::string& email) {
    const auto at = email.find('@');
    if (at == std::string::npos || at == 0) return email.empty() ? "Developer" : email;
    return email.substr(0, at);
}

std::string LowerCase(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

void DrawBrandMark(ImDrawList* dl, ImVec2 pos, float size) {
    const ImU32 bg = ImGui::ColorConvertFloat4ToU32(kVermilion);
    const ImU32 ink = ImGui::ColorConvertFloat4ToU32(kVermilionInk);
    dl->AddRectFilled(pos, ImVec2(pos.x + size, pos.y + size), bg, size * 0.22f);

    // Geometric wireframe cube mark matching web BrandMark.jsx
    const float cx = pos.x + size * 0.5f;
    const float cy = pos.y + size * 0.5f;
    const float r = size * 0.28f;
    const ImVec2 top(cx, cy - r);
    const ImVec2 right(cx + r * 0.88f, cy - r * 0.45f);
    const ImVec2 bRight(cx + r * 0.88f, cy + r * 0.48f);
    const ImVec2 bottom(cx, cy + r);
    const ImVec2 bLeft(cx - r * 0.88f, cy + r * 0.48f);
    const ImVec2 left(cx - r * 0.88f, cy - r * 0.45f);
    const ImVec2 center(cx, cy + r * 0.05f);

    const float stroke = std::max(1.5f, size * 0.068f);
    dl->AddQuad(top, right, center, left, ink, stroke);
    dl->AddLine(left, bLeft, ink, stroke);
    dl->AddLine(bLeft, bottom, ink, stroke);
    dl->AddLine(bottom, bRight, ink, stroke);
    dl->AddLine(bRight, right, ink, stroke);
    dl->AddLine(center, bottom, ink, stroke);
}

void DrawVermilionHairline(ImDrawList* dl, ImVec2 minP, ImVec2 maxP) {
    const float mid = (minP.x + maxP.x) * 0.5f;
    const ImU32 clear = IM_COL32(255, 84, 81, 0);
    const ImU32 glow = IM_COL32(255, 84, 81, 170);
    dl->AddRectFilledMultiColor(minP, ImVec2(mid, minP.y + 1.5f), clear, glow, glow, clear);
    dl->AddRectFilledMultiColor(ImVec2(mid, minP.y), ImVec2(maxP.x, minP.y + 1.5f), glow, clear, clear, glow);
}

bool DrawPrimaryButton(const char* label, const ImVec2& size = ImVec2(0, 0), bool disabled = false) {
    if (disabled) ImGui::BeginDisabled();
    ImGui::PushStyleColor(ImGuiCol_Button, kVermilion);
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered, kVermilionHov);
    ImGui::PushStyleColor(ImGuiCol_ButtonActive, kVermilionHov);
    ImGui::PushStyleColor(ImGuiCol_Text, kVermilionInk);
    const bool clicked = ImGui::Button(label, size);
    ImGui::PopStyleColor(4);
    if (disabled) ImGui::EndDisabled();
    return clicked;
}

bool DrawSecondaryButton(const char* label, const ImVec2& size = ImVec2(0, 0), bool disabled = false) {
    if (disabled) ImGui::BeginDisabled();
    ImGui::PushStyleColor(ImGuiCol_Button, kSurfHigh);
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered, kSurfHighest);
    ImGui::PushStyleColor(ImGuiCol_ButtonActive, kSurfHighest);
    ImGui::PushStyleColor(ImGuiCol_Text, kOnSurface);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutlineVar);
    ImGui::PushStyleVar(ImGuiStyleVar_FrameBorderSize, 1.0f);
    const bool clicked = ImGui::Button(label, size);
    ImGui::PopStyleVar();
    ImGui::PopStyleColor(5);
    if (disabled) ImGui::EndDisabled();
    return clicked;
}

bool DrawDangerButton(const char* label, const ImVec2& size = ImVec2(0, 0), bool disabled = false) {
    if (disabled) ImGui::BeginDisabled();
    ImGui::PushStyleColor(ImGuiCol_Button, kErrorBg);
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered, kVermilion);
    ImGui::PushStyleColor(ImGuiCol_ButtonActive, kVermilion);
    ImGui::PushStyleColor(ImGuiCol_Text, kErrorInk);
    ImGui::PushStyleColor(ImGuiCol_Border, kVermilion);
    ImGui::PushStyleVar(ImGuiStyleVar_FrameBorderSize, 1.0f);
    const bool clicked = ImGui::Button(label, size);
    ImGui::PopStyleVar();
    ImGui::PopStyleColor(5);
    if (disabled) ImGui::EndDisabled();
    return clicked;
}

void DrawBadge(const char* text, ImVec4 bg, ImVec4 fg) {
    ImGui::PushStyleColor(ImGuiCol_Button, bg);
    ImGui::PushStyleColor(ImGuiCol_ButtonHovered, bg);
    ImGui::PushStyleColor(ImGuiCol_ButtonActive, bg);
    ImGui::PushStyleColor(ImGuiCol_Text, fg);
    ImGui::PushStyleVar(ImGuiStyleVar_FramePadding, ImVec2(8.0f, 3.0f));
    ImGui::PushStyleVar(ImGuiStyleVar_FrameRounding, 4.0f);
    ImGui::SmallButton(text);
    ImGui::PopStyleVar(2);
    ImGui::PopStyleColor(4);
}

std::string ResolveSelfExecutable(const std::string& argv0) {
#ifdef _WIN32
    char buf[MAX_PATH] = {0};
    const DWORD len = ::GetModuleFileNameA(nullptr, buf, MAX_PATH);
    if (len > 0 && len < MAX_PATH) return std::string(buf, static_cast<size_t>(len));
#else
    char buf[4096] = {0};
    const ssize_t len = ::readlink("/proc/self/exe", buf, sizeof(buf) - 1);
    if (len > 0) return std::string(buf, static_cast<size_t>(len));
#endif
    return argv0.empty() ? "./bin/framework" : argv0;
}

#ifdef _WIN32
std::string QuoteWinArg(const std::string& arg) {
    if (arg.find_first_of(" \t\"") == std::string::npos) return arg;
    std::string out = "\"";
    for (char c : arg) {
        if (c == '"') out += "\\\"";
        else out += c;
    }
    out += '"';
    return out;
}
#endif

} // namespace

ClientLauncher::~ClientLauncher() {
    Shutdown();
}

bool ClientLauncher::Init(GLFWwindow* window, const ClientLaunchOptions& options) {
    if (m_Initialized) return true;
    m_Window = window;
    m_Options = options;
    m_ApiUrl = options.apiUrl.empty()
        ? CloudClient::DefaultApiUrl()
        : CloudClient::NormalizeApiUrl(options.apiUrl);
    CopyStrToBuf(m_ApiBuf, sizeof(m_ApiBuf), m_ApiUrl);

    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImGuiIO& io = ImGui::GetIO();
    io.IniFilename = nullptr; // Don't clutter workspace with imgui.ini
    io.ConfigFlags |= ImGuiConfigFlags_NavEnableKeyboard;

    ApplyCharcoalVermilionTheme();
    LoadFonts();

    ImGui_ImplGlfw_InitForOpenGL(window, true);
    ImGui_ImplOpenGL3_Init("#version 330");
    m_Initialized = true;

    // Load saved session & recent rooms
    const SavedSession saved = CloudClient::LoadSession();
    m_RecentRooms = saved.recentRooms;
    if (!options.displayName.empty()) {
        m_DisplayName = options.displayName;
    } else if (!saved.displayName.empty() && !options.startAsGuest) {
        m_DisplayName = saved.displayName;
    } else {
        m_DisplayName = MakeRandomGuestName();
    }
    CopyStrToBuf(m_DisplayNameBuf, sizeof(m_DisplayNameBuf), m_DisplayName);

    if (!m_RecentRooms.empty()) {
        CopyStrToBuf(m_JoinAddrBuf, sizeof(m_JoinAddrBuf), m_RecentRooms.front().address);
    }

    if (options.startAsGuest) {
        m_GuestMode = true;
        m_Screen = Screen::Hub;
        m_HubTab = HubTab::Join;
    } else if (!saved.token.empty() && options.autoConnect.empty()) {
        m_AuthToken = saved.token;
        m_UserEmail = saved.email;
        CopyStrToBuf(m_EmailBuf, sizeof(m_EmailBuf), saved.email);
        m_AutoVerifyInFlight = true;
        m_Cloud.VerifySessionAsync(m_ApiUrl, m_AuthToken);
    } else if (!saved.email.empty()) {
        CopyStrToBuf(m_EmailBuf, sizeof(m_EmailBuf), saved.email);
    }

    return true;
}

void ClientLauncher::Shutdown() {
    if (!m_Initialized) return;
    ImGui_ImplOpenGL3_Shutdown();
    ImGui_ImplGlfw_Shutdown();
    ImGui::DestroyContext();
    m_Initialized = false;
    m_Window = nullptr;
}

void ClientLauncher::ApplyCharcoalVermilionTheme() {
    ImGuiStyle& style = ImGui::GetStyle();
    style.WindowRounding = 0.0f;
    style.ChildRounding = 8.0f;
    style.FrameRounding = 6.0f;
    style.PopupRounding = 8.0f;
    style.ScrollbarRounding = 6.0f;
    style.GrabRounding = 6.0f;
    style.TabRounding = 6.0f;
    style.WindowBorderSize = 0.0f;
    style.ChildBorderSize = 1.0f;
    style.FrameBorderSize = 1.0f;
    style.WindowPadding = ImVec2(20.0f, 20.0f);
    style.FramePadding = ImVec2(12.0f, 9.0f);
    style.ItemSpacing = ImVec2(10.0f, 10.0f);
    style.ScrollbarSize = 10.0f;

    ImVec4* c = style.Colors;
    c[ImGuiCol_WindowBg]         = kSurfPage;
    c[ImGuiCol_ChildBg]          = kSurfCard;
    c[ImGuiCol_PopupBg]          = kSurfLow;
    c[ImGuiCol_Border]           = kOutlineVar;
    c[ImGuiCol_BorderShadow]     = ImVec4(0, 0, 0, 0);
    c[ImGuiCol_Text]             = kOnSurface;
    c[ImGuiCol_TextDisabled]     = kOnSurfaceVar;
    c[ImGuiCol_FrameBg]          = kSurfLowest;
    c[ImGuiCol_FrameBgHovered]   = kSurfLow;
    c[ImGuiCol_FrameBgActive]    = kSurfLowest;
    c[ImGuiCol_TitleBg]          = kSurfLow;
    c[ImGuiCol_TitleBgActive]    = kSurfLow;
    c[ImGuiCol_CheckMark]        = kVermilion;
    c[ImGuiCol_Button]           = kSurfHigh;
    c[ImGuiCol_ButtonHovered]    = kSurfHighest;
    c[ImGuiCol_ButtonActive]     = kSurfHighest;
    c[ImGuiCol_Header]           = kSurfHigh;
    c[ImGuiCol_HeaderHovered]    = kSurfHighest;
    c[ImGuiCol_HeaderActive]     = kSkyBg;
    c[ImGuiCol_Separator]        = kOutlineVar;
    c[ImGuiCol_ScrollbarBg]      = kSurfLowest;
    c[ImGuiCol_ScrollbarGrab]    = kSurfHigh;
    c[ImGuiCol_ScrollbarGrabHovered] = kSurfHighest;
    c[ImGuiCol_ScrollbarGrabActive]  = kOutline;
    c[ImGuiCol_NavHighlight]     = kSky;
    c[ImGuiCol_PlotHistogram]    = kVermilion;
}

void ClientLauncher::LoadFonts() {
    ImGuiIO& io = ImGui::GetIO();
    const fs::path exeDir = fs::path(ResolveSelfExecutable(m_Options.executablePath)).parent_path();
    const auto findFont = [&exeDir](const char* rel) -> std::string {
        std::error_code ec;
        if (fs::exists(rel, ec)) return rel;
        if (!exeDir.empty()) {
            const fs::path beside = exeDir / rel;
            if (fs::exists(beside, ec)) return beside.string();
        }
        return {};
    };

    const std::string geistPath = findFont("assets/fonts/Geist.ttf");
    const std::string outfitPath = findFont("assets/fonts/Outfit.ttf");
    const std::string monoPath = findFont("assets/fonts/GeistMono.ttf");

    if (!geistPath.empty()) {
        m_FontBody = io.Fonts->AddFontFromFileTTF(geistPath.c_str(), 16.0f);
    } else {
        m_FontBody = io.Fonts->AddFontDefault();
    }

    if (!outfitPath.empty()) {
        m_FontDisplay = io.Fonts->AddFontFromFileTTF(outfitPath.c_str(), 28.0f);
        m_FontHeading = io.Fonts->AddFontFromFileTTF(outfitPath.c_str(), 20.0f);
    } else {
        m_FontDisplay = m_FontBody;
        m_FontHeading = m_FontBody;
    }

    if (!monoPath.empty()) {
        m_FontMono = io.Fonts->AddFontFromFileTTF(monoPath.c_str(), 14.0f);
    } else {
        m_FontMono = m_FontBody;
    }

    io.FontDefault = m_FontBody;
}

void ClientLauncher::TogglePauseMenu() {
    if (m_Visible || m_Reconnecting) return;
    if (m_PauseOpen && m_PauseKeybindsOpen) {
        m_PauseKeybindsOpen = false;
        return;
    }
    m_PauseOpen = !m_PauseOpen;
    if (!m_PauseOpen) m_PauseKeybindsOpen = false;
}

void ClientLauncher::NotifyConnecting(const std::string& address, const std::string& label) {
    m_Connecting = true;
    m_Reconnecting = false;
    m_PauseOpen = false;
    m_Visible = true;
    m_ErrorBanner.clear();
    m_ConnectTarget = address;
    m_ActiveRoomAddress = address;
    m_ActiveRoomLabel = label.empty() ? address : label;
    m_ConnectStatus = label.empty()
        ? ("Connecting to " + address + "...")
        : ("Connecting to " + label + " (" + address + ")...");
    m_ConnectProgress = -1.0f;
}

void ClientLauncher::NotifyReconnecting(const std::string& address, const std::string& label, int attempt, int maxAttempts) {
    m_Connecting = false;
    m_PauseOpen = false;
    m_Visible = false;
    m_Reconnecting = true;
    m_ReconnectAttempt = attempt;
    m_ReconnectMaxAttempts = maxAttempts;
    m_ActiveRoomAddress = address;
    m_ActiveRoomLabel = label.empty() ? address : label;
    m_ConnectStatus = "Server restarting — reconnecting (" + std::to_string(attempt) + "/" + std::to_string(maxAttempts) + ")...";
    m_ConnectProgress = -1.0f;
}

void ClientLauncher::NotifyProgress(const std::string& statusText, float progress01) {
    if (!m_Connecting && !m_Reconnecting) return;
    m_ConnectStatus = statusText;
    m_ConnectProgress = progress01;
}

void ClientLauncher::NotifyConnected() {
    m_Connecting = false;
    m_Reconnecting = false;
    m_PauseOpen = false;
    m_PauseKeybindsOpen = false;
    m_StartingProjectId.clear();
    m_StartingProjectName.clear();
    m_ConnectStatus.clear();
    m_ConnectProgress = -1.0f;
    m_ErrorBanner.clear();
    m_Visible = false;
}

void ClientLauncher::NotifyDisconnected(const std::string& reason) {
    m_Connecting = false;
    m_Reconnecting = false;
    m_PauseOpen = false;
    m_PauseKeybindsOpen = false;
    m_GameKeybinds.clear();
    m_StartingProjectId.clear();
    m_StartingProjectName.clear();
    m_ConnectStatus.clear();
    m_ConnectProgress = -1.0f;
    m_Visible = true;
    m_CacheLoaded = false;
    m_ErrorBanner = reason;
    if (!m_GuestMode && !m_AuthToken.empty()) {
        m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
    }
}

void ClientLauncher::AddRecentRoom(const std::string& address, const std::string& label) {
    if (address.empty()) return;
    m_RecentRooms.erase(
        std::remove_if(m_RecentRooms.begin(), m_RecentRooms.end(),
            [&](const RecentRoom& r) { return r.address == address; }),
        m_RecentRooms.end()
    );
    m_RecentRooms.insert(m_RecentRooms.begin(), RecentRoom{address, label.empty() ? address : label});
    if (m_RecentRooms.size() > 6) m_RecentRooms.resize(6);
    PersistState();
}

void ClientLauncher::RemoveRecentRoom(size_t index) {
    if (index >= m_RecentRooms.size()) return;
    m_RecentRooms.erase(m_RecentRooms.begin() + static_cast<std::ptrdiff_t>(index));
    PersistState();
}

void ClientLauncher::PersistState() {
    if (m_GuestMode || !m_RememberLogin) {
        CloudClient::SaveRecentRoomsOnly(m_RecentRooms, m_DisplayName);
        return;
    }
    SavedSession s;
    s.token = m_AuthToken;
    s.email = m_UserEmail;
    s.displayName = m_DisplayName;
    s.recentRooms = m_RecentRooms;
    CloudClient::SaveSession(s);
}

void ClientLauncher::BeginJoin(const std::string& rawAddress, const std::string& label) {
    std::string host, code;
    int port = 0;
    if (!ParseEndpoint(rawAddress, host, port, code)) {
        m_ErrorBanner = "Enter a valid room link like localhost:7777/CODE or host:port/CODE.";
        return;
    }
    std::string clean = host + ":" + std::to_string(port);
    if (!code.empty()) clean += "/" + code;

    m_DisplayName = m_DisplayNameBuf[0] ? std::string(m_DisplayNameBuf) : MakeRandomGuestName();
    AddRecentRoom(clean, label);
    NotifyConnecting(clean, label);

    if (OnJoinRequested) {
        if (!OnJoinRequested(clean, label)) {
            NotifyDisconnected("Could not start connection to " + clean + ".");
        }
    }
}

void ClientLauncher::SpawnGuestInstance(const std::string& optionalConnectAddr) {
    const std::string exe = ResolveSelfExecutable(m_Options.executablePath);
    const std::string guestName = MakeRandomGuestName();
#ifdef _WIN32
    std::string cmdLine = QuoteWinArg(exe)
        + " --guest --name " + QuoteWinArg(guestName)
        + " --api " + QuoteWinArg(m_ApiUrl);
    if (!optionalConnectAddr.empty()) {
        cmdLine += " --connect " + QuoteWinArg(optionalConnectAddr);
    }
    STARTUPINFOA si{};
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi{};
    std::vector<char> mutableCmd(cmdLine.begin(), cmdLine.end());
    mutableCmd.push_back('\0');
    if (::CreateProcessA(exe.c_str(), mutableCmd.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) {
        ::CloseHandle(pi.hThread);
        ::CloseHandle(pi.hProcess);
    }
#else
    const pid_t pid = ::fork();
    if (pid == 0) {
        ::setsid();
        std::vector<char*> argv;
        std::vector<std::string> storage = { exe, "--guest", "--name", guestName, "--api", m_ApiUrl };
        if (!optionalConnectAddr.empty()) {
            storage.push_back("--connect");
            storage.push_back(optionalConnectAddr);
        }
        for (auto& s : storage) argv.push_back(s.data());
        argv.push_back(nullptr);
        ::execv(exe.c_str(), argv.data());
        ::_exit(127);
    }
#endif
    m_ToastText = "Launched guest client (" + guestName + ")";
    m_ToastTimer = 2.6f;
}

void ClientLauncher::ProcessCloudResults() {
    auto results = m_Cloud.ConsumeResults();
    for (auto& r : results) {
        switch (r.kind) {
            case CloudTaskKind::VerifySession:
                m_AutoVerifyInFlight = false;
                if (r.ok) {
                    m_UserEmail = r.email;
                    m_GuestMode = false;
                    if (m_DisplayName.empty() || m_DisplayName.rfind("Guest_", 0) == 0) {
                        m_DisplayName = EmailHandle(m_UserEmail);
                        CopyStrToBuf(m_DisplayNameBuf, sizeof(m_DisplayNameBuf), m_DisplayName);
                    }
                    m_Screen = Screen::Hub;
                    m_HubTab = HubTab::Projects;
                    m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
                } else {
                    m_AuthToken.clear();
                    m_Screen = Screen::Auth;
                    if (r.httpStatus == 401 || r.httpStatus == 403) {
                        SavedSession s = CloudClient::LoadSession();
                        s.token.clear();
                        CloudClient::SaveSession(s);
                    } else if (!r.error.empty()) {
                        m_ErrorBanner = r.error;
                    }
                }
                break;

            case CloudTaskKind::Login:
            case CloudTaskKind::Register:
                if (r.ok) {
                    m_AuthToken = r.token;
                    m_UserEmail = r.email;
                    m_GuestMode = false;
                    m_ErrorBanner.clear();
                    std::memset(m_PasswordBuf, 0, sizeof(m_PasswordBuf));
                    m_DisplayName = EmailHandle(m_UserEmail);
                    CopyStrToBuf(m_DisplayNameBuf, sizeof(m_DisplayNameBuf), m_DisplayName);
                    if (r.rememberAuth) PersistState();
                    m_Screen = Screen::Hub;
                    m_HubTab = HubTab::Projects;
                    m_ProjectsLoaded = false;
                    m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
                } else {
                    m_ErrorBanner = r.error.empty() ? "Authentication failed." : r.error;
                }
                break;

            case CloudTaskKind::FetchProjects:
                m_ProjectsLoaded = true;
                if (r.ok) {
                    m_Projects = std::move(r.projects);
                } else if (r.httpStatus == 401 || r.httpStatus == 403) {
                    m_AuthToken.clear();
                    m_Screen = Screen::Auth;
                    m_ErrorBanner = "Session expired. Please sign in again.";
                } else {
                    m_ErrorBanner = r.error;
                }
                break;

            case CloudTaskKind::StartServer: {
                const std::string projName = m_StartingProjectName;
                m_StartingProjectId.clear();
                m_StartingProjectName.clear();
                if (r.ok && !r.address.empty()) {
                    m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
                    BeginJoin(r.address, projName);
                } else {
                    m_Connecting = false;
                    m_ErrorBanner = r.error.empty() ? "Could not start game server." : r.error;
                }
                break;
            }

            case CloudTaskKind::StopServer:
                if (r.ok) {
                    m_ToastText = "Game server stopped.";
                    m_ToastTimer = 2.2f;
                    m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
                } else {
                    m_ErrorBanner = r.error;
                }
                break;

            default:
                break;
        }
    }
}

void ClientLauncher::Update(float dt) {
    if (!m_Initialized) return;
    ProcessCloudResults();
    if (m_ToastTimer > 0.0f) {
        m_ToastTimer = std::max(0.0f, m_ToastTimer - dt);
        if (m_ToastTimer <= 0.0f) m_ToastText.clear();
    }
}

void ClientLauncher::DrawBackgroundGrid() {
    ImDrawList* bg = ImGui::GetBackgroundDrawList();
    const ImVec2 size = ImGui::GetIO().DisplaySize;
    bg->AddRectFilled(ImVec2(0, 0), size, ImGui::ColorConvertFloat4ToU32(kSurfPage));

    const ImU32 gridCol = IM_COL32(33, 31, 32, 180);
    const float step = 36.0f;
    for (float x = 0.0f; x < size.x; x += step) {
        bg->AddLine(ImVec2(x, 0), ImVec2(x, size.y), gridCol);
    }
    for (float y = 0.0f; y < size.y; y += step) {
        bg->AddLine(ImVec2(0, y), ImVec2(size.x, y), gridCol);
    }
}

void ClientLauncher::DrawTopBar() {
    const float width = ImGui::GetIO().DisplaySize.x;
    ImGui::SetNextWindowPos(ImVec2(0, 0));
    ImGui::SetNextWindowSize(ImVec2(width, 60.0f));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(24.0f, 12.0f));

    const ImGuiWindowFlags barFlags =
        ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
        ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoSavedSettings |
        ImGuiWindowFlags_NoBringToFrontOnFocus;

    if (ImGui::Begin("##TopBar", nullptr, barFlags)) {
        ImDrawList* dl = ImGui::GetWindowDrawList();
        const ImVec2 p = ImGui::GetCursorScreenPos();
        DrawBrandMark(dl, ImVec2(p.x, p.y + 2.0f), 32.0f);
        ImGui::Dummy(ImVec2(36.0f, 32.0f));
        ImGui::SameLine(0, 8.0f);

        ImGui::PushFont(m_FontHeading);
        ImGui::SetCursorPosY(ImGui::GetCursorPosY() + 6.0f);
        ImGui::TextUnformatted("ShawntyEngine");
        ImGui::PopFont();

        if (m_Screen == Screen::Hub) {
            ImGui::SameLine(0, 28.0f);
            ImGui::SetCursorPosY(13.0f);
            if (!m_GuestMode && !m_AuthToken.empty()) {
                const bool onProjects = (m_HubTab == HubTab::Projects);
                if (onProjects) {
                    if (DrawPrimaryButton("My Projects", ImVec2(114.0f, 34.0f))) m_HubTab = HubTab::Projects;
                } else {
                    if (DrawSecondaryButton("My Projects", ImVec2(114.0f, 34.0f))) m_HubTab = HubTab::Projects;
                }
                ImGui::SameLine(0, 8.0f);
            }
            const bool onJoin = (m_HubTab == HubTab::Join);
            if (onJoin) {
                if (DrawPrimaryButton("Join Room", ImVec2(104.0f, 34.0f))) m_HubTab = HubTab::Join;
            } else {
                if (DrawSecondaryButton("Join Room", ImVec2(104.0f, 34.0f))) m_HubTab = HubTab::Join;
            }
            ImGui::SameLine(0, 8.0f);
            const bool onCache = (m_HubTab == HubTab::Cache);
            if (onCache) {
                if (DrawPrimaryButton("Cached Games", ImVec2(124.0f, 34.0f))) {
                    m_HubTab = HubTab::Cache;
                    RefreshCacheStats();
                }
            } else {
                if (DrawSecondaryButton("Cached Games", ImVec2(124.0f, 34.0f))) {
                    m_HubTab = HubTab::Cache;
                    RefreshCacheStats();
                }
            }
        }

        // Right-aligned status & actions
        const float rightArea = (m_Screen == Screen::Hub) ? 406.0f : 230.0f;
        ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 16.0f, width - rightArea));
        ImGui::SetCursorPosY(13.0f);

        if (m_Screen == Screen::Hub) {
            if (DrawSecondaryButton("+ Guest Window", ImVec2(128.0f, 34.0f))) {
                SpawnGuestInstance();
            }
            ImGui::SameLine(0, 8.0f);

            if (m_GuestMode) {
                DrawBadge("Guest", kSkyBg, kSkyInk);
                ImGui::SameLine(0, 8.0f);
                if (DrawSecondaryButton("Sign In", ImVec2(88.0f, 34.0f))) {
                    m_GuestMode = false;
                    m_Screen = Screen::Auth;
                    m_ErrorBanner.clear();
                }
            } else {
                std::string label = EmailHandle(m_UserEmail);
                if (label.size() > 14) label = label.substr(0, 13) + "...";
                DrawBadge(label.c_str(), kSkyBg, kSkyInk);
                ImGui::SameLine(0, 8.0f);
                if (DrawSecondaryButton("Sign Out", ImVec2(88.0f, 34.0f))) {
                    m_AuthToken.clear();
                    m_UserEmail.clear();
                    m_Projects.clear();
                    m_ProjectsLoaded = false;
                    SavedSession s = CloudClient::LoadSession();
                    s.token.clear();
                    CloudClient::SaveSession(s);
                    m_Screen = Screen::Auth;
                    m_ErrorBanner.clear();
                }
            }
        } else {
            const bool isProd = (m_ApiUrl == CloudClient::kDeployedApiUrl);
            DrawBadge(isProd ? "Cloud: Deployed" : "Cloud: Local", isProd ? kTealBg : kSurfHigh, isProd ? kTealInk : kOnSurfaceVar);
        }

        // Bottom 1px border
        dl->AddLine(ImVec2(0, 59.5f), ImVec2(width, 59.5f), ImGui::ColorConvertFloat4ToU32(kOutlineVar));
    }
    ImGui::End();
    ImGui::PopStyleVar();
    ImGui::PopStyleColor();
}

void ClientLauncher::DrawAuthCard() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;
    const float cardW = std::min(460.0f, display.x - 40.0f);
    const float cardH = m_ShowCustomApi ? 560.0f : 500.0f;
    const float topY = std::max(84.0f, (display.y + 60.0f - cardH) * 0.5f);

    ImGui::SetNextWindowPos(ImVec2((display.x - cardW) * 0.5f, topY));
    ImGui::SetNextWindowSize(ImVec2(cardW, cardH));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutlineVar);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(28.0f, 26.0f));

    const ImGuiWindowFlags flags =
        ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize |
        ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoCollapse |
        ImGuiWindowFlags_NoSavedSettings;

    if (ImGui::Begin("##AuthCard", nullptr, flags)) {
        const ImVec2 winPos = ImGui::GetWindowPos();
        const ImVec2 winSize = ImGui::GetWindowSize();
        DrawVermilionHairline(ImGui::GetWindowDrawList(), winPos, ImVec2(winPos.x + winSize.x, winPos.y));

        const float innerW = ImGui::GetContentRegionAvail().x;

        if (m_AutoVerifyInFlight) {
            ImGui::PushFont(m_FontDisplay);
            ImGui::TextUnformatted("Restoring session...");
            ImGui::PopFont();
            ImGui::Spacing();
            ImGui::TextColored(kOnSurfaceVar, "Checking saved credentials against %s", m_ApiUrl.c_str());
            ImGui::Spacing();
            ImGui::Spacing();
            if (DrawSecondaryButton("Continue as Guest Instead", ImVec2(innerW, 40.0f))) {
                m_AutoVerifyInFlight = false;
                m_GuestMode = true;
                m_Screen = Screen::Hub;
                m_HubTab = HubTab::Join;
            }
            ImGui::End();
            ImGui::PopStyleVar(3);
            ImGui::PopStyleColor(2);
            return;
        }

        ImGui::PushFont(m_FontDisplay);
        ImGui::TextUnformatted(m_RegisterMode ? "Create studio account" : "Sign in to your studio");
        ImGui::PopFont();
        ImGui::TextColored(kOnSurfaceVar, "Play your projects, launch rooms, or join as a guest.");
        ImGui::Spacing();

        // Sign In / Create Account tabs
        const float halfW = (innerW - 8.0f) * 0.5f;
        if (!m_RegisterMode) {
            if (DrawPrimaryButton("Sign In", ImVec2(halfW, 34.0f))) { m_RegisterMode = false; m_ErrorBanner.clear(); }
            ImGui::SameLine(0, 8.0f);
            if (DrawSecondaryButton("Create Account", ImVec2(halfW, 34.0f))) { m_RegisterMode = true; m_ErrorBanner.clear(); }
        } else {
            if (DrawSecondaryButton("Sign In", ImVec2(halfW, 34.0f))) { m_RegisterMode = false; m_ErrorBanner.clear(); }
            ImGui::SameLine(0, 8.0f);
            if (DrawPrimaryButton("Create Account", ImVec2(halfW, 34.0f))) { m_RegisterMode = true; m_ErrorBanner.clear(); }
        }

        ImGui::Spacing();

        if (!m_ErrorBanner.empty()) {
            ImGui::PushStyleColor(ImGuiCol_ChildBg, kErrorBg);
            ImGui::PushStyleColor(ImGuiCol_Border, kVermilion);
            ImGui::BeginChild("##AuthErr", ImVec2(innerW, 46.0f), true);
            ImGui::TextColored(kErrorInk, "%s", m_ErrorBanner.c_str());
            ImGui::EndChild();
            ImGui::PopStyleColor(2);
            ImGui::Spacing();
        }

        const bool busy = m_Cloud.IsBusy();
        bool submit = false;

        ImGui::TextColored(kOnSurfaceVar, "Developer email");
        ImGui::SetNextItemWidth(innerW);
        if (ImGui::InputTextWithHint("##Email", "you@studio.dev", m_EmailBuf, sizeof(m_EmailBuf),
                                     ImGuiInputTextFlags_EnterReturnsTrue)) {
            submit = true;
        }

        ImGui::Spacing();
        ImGui::TextColored(kOnSurfaceVar, "Password");
        const float pwBtnW = 64.0f;
        ImGui::SetNextItemWidth(innerW - pwBtnW - 6.0f);
        ImGuiInputTextFlags pwFlags = ImGuiInputTextFlags_EnterReturnsTrue;
        if (!m_ShowPassword) pwFlags |= ImGuiInputTextFlags_Password;
        if (ImGui::InputTextWithHint("##Password", m_RegisterMode ? "10 to 72 characters" : "Enter password",
                                     m_PasswordBuf, sizeof(m_PasswordBuf), pwFlags)) {
            submit = true;
        }
        ImGui::SameLine(0, 6.0f);
        if (DrawSecondaryButton(m_ShowPassword ? "Hide" : "Show", ImVec2(pwBtnW, 34.0f))) {
            m_ShowPassword = !m_ShowPassword;
        }

        ImGui::Spacing();
        ImGui::Checkbox("Remember login on this device", &m_RememberLogin);

        ImGui::Spacing();
        const char* ctaLabel = busy
            ? (m_RegisterMode ? "Creating account..." : "Signing in...")
            : (m_RegisterMode ? "Create Account" : "Sign In to Studio");
        if (DrawPrimaryButton(ctaLabel, ImVec2(innerW, 40.0f), busy) || (submit && !busy)) {
            const std::string email = m_EmailBuf;
            const std::string pass = m_PasswordBuf;
            if (email.find('@') == std::string::npos) {
                m_ErrorBanner = "Enter a valid email address.";
            } else if (pass.empty() || (m_RegisterMode && pass.size() < 10)) {
                m_ErrorBanner = m_RegisterMode ? "Password must be at least 10 characters." : "Enter your password.";
            } else {
                m_ErrorBanner.clear();
                m_ApiUrl = CloudClient::NormalizeApiUrl(m_ApiBuf);
                if (m_RegisterMode) m_Cloud.RegisterAsync(m_ApiUrl, email, pass, m_RememberLogin);
                else m_Cloud.LoginAsync(m_ApiUrl, email, pass, m_RememberLogin);
            }
        }

        ImGui::Spacing();
        ImGui::Separator();
        ImGui::Spacing();

        if (DrawSecondaryButton("Continue as Guest  (Join by Link)", ImVec2(innerW, 38.0f), busy)) {
            m_GuestMode = true;
            m_ErrorBanner.clear();
            m_Screen = Screen::Hub;
            m_HubTab = HubTab::Join;
        }

        ImGui::Spacing();
        // Compact Cloud Endpoint switcher
        ImGui::PushFont(m_FontMono);
        ImGui::TextColored(kOnSurfaceVar, "Server:");
        ImGui::SameLine(0, 8.0f);
        const bool isLocal = (m_ApiUrl == CloudClient::kLocalApiUrl);
        const bool isDeployed = (m_ApiUrl == CloudClient::kDeployedApiUrl);
        if (ImGui::SmallButton(isLocal ? "[Local]" : "Local")) {
            m_ApiUrl = CloudClient::kLocalApiUrl;
            CopyStrToBuf(m_ApiBuf, sizeof(m_ApiBuf), m_ApiUrl);
            m_ShowCustomApi = false;
        }
        ImGui::SameLine(0, 6.0f);
        if (ImGui::SmallButton(isDeployed ? "[Deployed]" : "Deployed")) {
            m_ApiUrl = CloudClient::kDeployedApiUrl;
            CopyStrToBuf(m_ApiBuf, sizeof(m_ApiBuf), m_ApiUrl);
            m_ShowCustomApi = false;
        }
        ImGui::SameLine(0, 6.0f);
        if (ImGui::SmallButton(m_ShowCustomApi ? "Hide URL" : "Custom...")) {
            m_ShowCustomApi = !m_ShowCustomApi;
        }
        ImGui::PopFont();

        if (m_ShowCustomApi) {
            ImGui::Spacing();
            ImGui::PushFont(m_FontMono);
            ImGui::SetNextItemWidth(innerW);
            if (ImGui::InputTextWithHint("##CustomApi", "https://your-server.example.com", m_ApiBuf, sizeof(m_ApiBuf))) {
                m_ApiUrl = CloudClient::NormalizeApiUrl(m_ApiBuf);
            }
            ImGui::PopFont();
        }
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawProjectsTab() {
    const float innerW = ImGui::GetContentRegionAvail().x;
    const bool busy = m_Cloud.IsBusy();

    // Header + search + refresh
    ImGui::PushFont(m_FontDisplay);
    ImGui::TextUnformatted("Developer Projects");
    ImGui::PopFont();
    ImGui::TextColored(kOnSurfaceVar, "Play a running room or auto-start an idle project server directly from the client.");
    ImGui::Spacing();

    const float refreshW = 104.0f;
    ImGui::SetNextItemWidth(std::min(340.0f, innerW - refreshW - 12.0f));
    ImGui::InputTextWithHint("##ProjFilter", "Filter projects...", m_ProjectFilterBuf, sizeof(m_ProjectFilterBuf));
    ImGui::SameLine(0, 10.0f);
    if (DrawSecondaryButton(busy ? "Loading..." : "Refresh", ImVec2(refreshW, 34.0f), busy)) {
        m_ErrorBanner.clear();
        m_Cloud.FetchProjectsAsync(m_ApiUrl, m_AuthToken);
    }
    ImGui::SameLine(0, 16.0f);
    ImGui::PushFont(m_FontMono);
    ImGui::TextColored(kOnSurfaceVar, "%s", m_ApiUrl.c_str());
    ImGui::PopFont();

    ImGui::Spacing();
    ImGui::Separator();
    ImGui::Spacing();

    if (!m_ProjectsLoaded && busy) {
        ImGui::TextColored(kOnSurfaceVar, "Loading your projects...");
        return;
    }

    const std::string q = LowerCase(m_ProjectFilterBuf);
    std::vector<const CloudProject*> owned;
    std::vector<const CloudProject*> collabs;
    for (const auto& p : m_Projects) {
        if (q.empty() || LowerCase(p.name).find(q) != std::string::npos) {
            if (p.isOwner) owned.push_back(&p);
            else collabs.push_back(&p);
        }
    }

    if (owned.empty() && collabs.empty()) {
        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLow);
        ImGui::BeginChild("##EmptyProjs", ImVec2(innerW, 130.0f), true);
        ImGui::Spacing();
        ImGui::PushFont(m_FontHeading);
        ImGui::TextUnformatted(m_Projects.empty() ? "No projects in your account yet" : "No projects match your filter");
        ImGui::PopFont();
        ImGui::TextColored(kOnSurfaceVar,
            m_Projects.empty()
                ? "Create a project in the web editor, or switch to Join Room to join a teammate's game."
                : "Clear the search filter to see all your projects.");
        ImGui::EndChild();
        ImGui::PopStyleColor();
        return;
    }

    // 2-column scrollable project cards: Owned first, then Approved Collaborations
    ImGui::BeginChild("##ProjectsScroll", ImVec2(innerW, ImGui::GetContentRegionAvail().y), false);
    const float scrollW = ImGui::GetContentRegionAvail().x;
    const int cols = (scrollW >= 740.0f) ? 2 : 1;
    const float gap = 14.0f;
    const float cardW = (scrollW - gap * static_cast<float>(cols - 1)) / static_cast<float>(cols);
    const float cardH = 166.0f;

    const auto renderGroup = [&](const char* heading, const std::vector<const CloudProject*>& list) {
        if (list.empty()) return;
        if (heading) {
            ImGui::PushFont(m_FontHeading);
            ImGui::TextUnformatted(heading);
            ImGui::PopFont();
            ImGui::Spacing();
        }
        for (size_t i = 0; i < list.size(); ++i) {
            const CloudProject& p = *list[i];
            if (cols == 2 && (i % 2) == 1) ImGui::SameLine(0, gap);

            ImGui::PushID(p.id.c_str());
            ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfCard);
            ImGui::PushStyleColor(ImGuiCol_Border, p.running ? kTealBg : kOutlineVar);
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(18.0f, 16.0f));

            if (ImGui::BeginChild("##ProjCard", ImVec2(cardW, cardH), true)) {
                const float cw = ImGui::GetContentRegionAvail().x;

                // Title + Running/Idle badge
                ImGui::PushFont(m_FontHeading);
                ImGui::TextUnformatted(p.name.c_str());
                ImGui::PopFont();

                ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 8.0f, cw - 86.0f));
                if (p.running) DrawBadge("Running", kTealBg, kTealInk);
                else DrawBadge("Idle", kSurfHigh, kOnSurfaceVar);

                // Metadata line
                ImGui::PushFont(m_FontMono);
                if (!p.isOwner) {
                    const std::string ownerLabel = EmailHandle(p.ownerEmail);
                    ImGui::TextColored(kSky, "%s  •  by %s", p.role == "viewer" ? "Viewer" : "Editor", ownerLabel.c_str());
                } else if (p.running) {
                    ImGui::TextColored(kTeal, "%d online", p.playerCount);
                    ImGui::SameLine(0, 10.0f);
                    ImGui::TextColored(kOnSurfaceVar, "•  %d assets", p.assetCount);
                } else {
                    ImGui::TextColored(kOnSurfaceVar, "%d assets  •  Click Play to start room", p.assetCount);
                }

                // Address / join code row
                if (p.running && !p.address.empty()) {
                    ImGui::TextColored(kSky, "%s", p.address.c_str());
                } else if (!p.joinCode.empty()) {
                    ImGui::TextColored(kOnSurfaceVar, "Join code: %s", p.joinCode.c_str());
                }
                ImGui::PopFont();

                ImGui::SetCursorPosY(cardH - 50.0f);
                ImGui::Separator();
                ImGui::SetCursorPosY(cardH - 42.0f);

                const bool canStartStop = p.isOwner || p.role == "editor";
                const bool isStarting = (m_StartingProjectId == p.id);
                const bool playDisabled = busy || m_Connecting || (!p.running && !canStartStop);
                const char* playText = isStarting
                    ? "Starting..."
                    : (p.running ? "Play Now" : (canStartStop ? "Start & Play" : "Offline (Viewer)"));
                if (DrawPrimaryButton(playText, ImVec2(138.0f, 32.0f), playDisabled)) {
                    m_ErrorBanner.clear();
                    if (p.running && !p.address.empty()) {
                        BeginJoin(p.address, p.name);
                    } else if (canStartStop) {
                        m_StartingProjectId = p.id;
                        m_StartingProjectName = p.name;
                        NotifyConnecting(p.name, p.name);
                        m_ConnectStatus = "Starting dedicated server for " + p.name + "...";
                        m_Cloud.StartProjectServerAsync(m_ApiUrl, m_AuthToken, p.id);
                    }
                }

                if (p.running && !p.address.empty()) {
                    ImGui::SameLine(0, 8.0f);
                    if (DrawSecondaryButton("Copy Link", ImVec2(92.0f, 32.0f))) {
                        if (m_Window) glfwSetClipboardString(m_Window, p.address.c_str());
                        m_ToastText = "Copied " + p.address;
                        m_ToastTimer = 2.0f;
                    }
                    if (canStartStop) {
                        ImGui::SameLine(0, 8.0f);
                        if (DrawSecondaryButton("Stop", ImVec2(64.0f, 32.0f), busy)) {
                            m_Cloud.StopProjectServerAsync(m_ApiUrl, m_AuthToken, p.id);
                        }
                    }
                }
            }
            ImGui::EndChild();
            ImGui::PopStyleVar();
            ImGui::PopStyleColor(2);
            ImGui::PopID();

            if (cols == 1 || (i % 2) == 1) ImGui::Spacing();
        }
        ImGui::Spacing();
    };

    renderGroup(collabs.empty() ? nullptr : "My Projects", owned);
    renderGroup("Collaborations", collabs);
    ImGui::EndChild();
}

void ClientLauncher::DrawJoinTab() {
    const float innerW = ImGui::GetContentRegionAvail().x;
    const float maxW = std::min(760.0f, innerW);

    ImGui::PushFont(m_FontDisplay);
    ImGui::TextUnformatted("Join a Multiplayer Room");
    ImGui::PopFont();
    ImGui::TextColored(kOnSurfaceVar, "Paste the room link copied from the ShawntyEngine web editor (e.g. localhost:7777/RSKEKEAW).");
    ImGui::Spacing();

    ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfCard);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(22.0f, 20.0f));
    if (ImGui::BeginChild("##JoinCard", ImVec2(maxW, 218.0f), true)) {
        const float cw = ImGui::GetContentRegionAvail().x;

        ImGui::TextColored(kOnSurfaceVar, "Display Name");
        ImGui::SetNextItemWidth(std::min(300.0f, cw));
        if (ImGui::InputTextWithHint("##DisplayName", "Guest_1234", m_DisplayNameBuf, sizeof(m_DisplayNameBuf))) {
            m_DisplayName = m_DisplayNameBuf;
        }

        ImGui::Spacing();
        ImGui::TextColored(kOnSurfaceVar, "Server Link or Address");
        const float pasteW = 84.0f;
        ImGui::PushFont(m_FontMono);
        ImGui::SetNextItemWidth(cw - pasteW - 8.0f);
        const bool pressedEnter = ImGui::InputTextWithHint(
            "##JoinAddr", "localhost:7777/RSKEKEAW", m_JoinAddrBuf, sizeof(m_JoinAddrBuf),
            ImGuiInputTextFlags_EnterReturnsTrue
        );
        ImGui::PopFont();
        ImGui::SameLine(0, 8.0f);
        if (DrawSecondaryButton("Paste", ImVec2(pasteW, 34.0f))) {
            if (m_Window) {
                const char* clip = glfwGetClipboardString(m_Window);
                if (clip && *clip) {
                    CopyStrToBuf(m_JoinAddrBuf, sizeof(m_JoinAddrBuf), clip);
                    m_ToastText = "Pasted link from clipboard";
                    m_ToastTimer = 1.8f;
                }
            }
        }

        ImGui::Spacing();
        if (DrawPrimaryButton("Join Room", ImVec2(148.0f, 38.0f), m_Connecting) || (pressedEnter && !m_Connecting)) {
            m_ErrorBanner.clear();
            BeginJoin(m_JoinAddrBuf, "");
        }
        ImGui::SameLine(0, 10.0f);
        if (DrawSecondaryButton("Join with Another Guest Window", ImVec2(246.0f, 38.0f))) {
            SpawnGuestInstance(m_JoinAddrBuf[0] ? std::string(m_JoinAddrBuf) : "");
        }
    }
    ImGui::EndChild();
    ImGui::PopStyleVar();
    ImGui::PopStyleColor();

    ImGui::Spacing();
    ImGui::Spacing();

    // Recent Rooms
    ImGui::PushFont(m_FontHeading);
    ImGui::TextUnformatted("Recent Rooms");
    ImGui::PopFont();
    ImGui::Spacing();

    if (m_RecentRooms.empty()) {
        ImGui::TextColored(kOnSurfaceVar, "Rooms you join will appear here for one-click reconnect.");
        return;
    }

    ImGui::BeginChild("##RecentList", ImVec2(maxW, ImGui::GetContentRegionAvail().y), false);
    for (size_t i = 0; i < m_RecentRooms.size(); ++i) {
        const RecentRoom& r = m_RecentRooms[i];
        ImGui::PushID(static_cast<int>(i));
        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLow);
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(14.0f, 10.0f));
        if (ImGui::BeginChild("##RecentRow", ImVec2(ImGui::GetContentRegionAvail().x, 54.0f), true)) {
            const float rw = ImGui::GetContentRegionAvail().x;
            ImGui::BeginGroup();
            ImGui::TextUnformatted(r.label.c_str());
            if (r.label != r.address) {
                ImGui::PushFont(m_FontMono);
                ImGui::TextColored(kSky, "%s", r.address.c_str());
                ImGui::PopFont();
            }
            ImGui::EndGroup();

            ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 12.0f, rw - 122.0f));
            ImGui::SetCursorPosY(11.0f);
            if (DrawPrimaryButton("Join", ImVec2(76.0f, 30.0f), m_Connecting)) {
                CopyStrToBuf(m_JoinAddrBuf, sizeof(m_JoinAddrBuf), r.address);
                BeginJoin(r.address, r.label);
            }
            ImGui::SameLine(0, 6.0f);
            if (DrawSecondaryButton("X", ImVec2(32.0f, 30.0f))) {
                RemoveRecentRoom(i);
                ImGui::EndChild();
                ImGui::PopStyleVar();
                ImGui::PopStyleColor();
                ImGui::PopID();
                break;
            }
        }
        ImGui::EndChild();
        ImGui::PopStyleVar();
        ImGui::PopStyleColor();
        ImGui::PopID();
    }
    ImGui::EndChild();
}

void ClientLauncher::RefreshCacheStats() {
    m_CacheStats = ContentClient::InspectCache();
    m_CacheLoaded = true;
    m_ConfirmClearAll = false;
}

void ClientLauncher::DrawCacheTab() {
    if (!m_CacheLoaded) RefreshCacheStats();

    const float innerW = ImGui::GetContentRegionAvail().x;
    const float maxW = std::min(820.0f, innerW);

    ImGui::PushFont(m_FontDisplay);
    ImGui::TextUnformatted("Cached Games & Storage");
    ImGui::PopFont();
    ImGui::TextColored(kOnSurfaceVar, "Downloaded scenes, sprites, and prefabs are cached locally for instant reconnects. Delete games you no longer play to free disk space.");
    ImGui::Spacing();

    // Storage summary card
    ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfCard);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(20.0f, 16.0f));
    if (ImGui::BeginChild("##CacheSummary", ImVec2(maxW, 118.0f), true)) {
        const float cw = ImGui::GetContentRegionAvail().x;
        const std::string totalStr = ContentClient::FormatBytes(m_CacheStats.totalBytes);

        ImGui::PushFont(m_FontHeading);
        ImGui::Text("Local Cache: %s", totalStr.c_str());
        ImGui::PopFont();
        ImGui::SameLine(0, 12.0f);
        char badgeBuf[64];
        std::snprintf(badgeBuf, sizeof(badgeBuf), "%zu games  |  %zu files", m_CacheStats.games.size(), m_CacheStats.blobCount);
        DrawBadge(badgeBuf, kSkyBg, kSkyInk);

        ImGui::PushFont(m_FontMono);
        ImGui::TextColored(kOnSurfaceVar, "%s", m_CacheStats.cacheDir.string().c_str());
        ImGui::PopFont();

        ImGui::Spacing();
        if (DrawSecondaryButton("Refresh", ImVec2(96.0f, 32.0f))) {
            RefreshCacheStats();
        }
        ImGui::SameLine(0, 10.0f);

        const bool emptyCache = (m_CacheStats.totalBytes == 0 && m_CacheStats.games.empty() && m_CacheStats.blobCount == 0);
        if (!m_ConfirmClearAll) {
            if (DrawDangerButton("Clear All Cache", ImVec2(146.0f, 32.0f), emptyCache)) {
                m_ConfirmClearAll = true;
            }
        } else {
            if (DrawDangerButton("Confirm Clear All", ImVec2(156.0f, 32.0f))) {
                const uint64_t freed = ContentClient::ClearAllCache();
                RefreshCacheStats();
                m_ToastText = "Cleared all cached games (freed " + ContentClient::FormatBytes(freed) + ")";
                m_ToastTimer = 2.6f;
            }
            ImGui::SameLine(0, 8.0f);
            if (DrawSecondaryButton("Cancel", ImVec2(80.0f, 32.0f))) {
                m_ConfirmClearAll = false;
            }
        }
        (void)cw;
    }
    ImGui::EndChild();
    ImGui::PopStyleVar();
    ImGui::PopStyleColor();

    ImGui::Spacing();
    ImGui::Spacing();

    ImGui::PushFont(m_FontHeading);
    ImGui::TextUnformatted("Downloaded Games");
    ImGui::PopFont();
    ImGui::Spacing();

    if (m_CacheStats.games.empty()) {
        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLow);
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(20.0f, 18.0f));
        if (ImGui::BeginChild("##EmptyCache", ImVec2(maxW, 112.0f), true)) {
            if (m_CacheStats.blobCount > 0) {
                ImGui::PushFont(m_FontHeading);
                ImGui::Text("Unindexed cache files (%s)", ContentClient::FormatBytes(m_CacheStats.blobBytes).c_str());
                ImGui::PopFont();
                ImGui::TextColored(kOnSurfaceVar, "Found %zu cached asset files from earlier sessions. Click Clear All Cache above to remove them.", m_CacheStats.blobCount);
            } else {
                ImGui::PushFont(m_FontHeading);
                ImGui::TextUnformatted("No cached games on disk");
                ImGui::PopFont();
                ImGui::TextColored(kOnSurfaceVar, "Games you play will be listed here with their disk size and a one-click Delete button.");
            }
        }
        ImGui::EndChild();
        ImGui::PopStyleVar();
        ImGui::PopStyleColor();
        return;
    }

    ImGui::BeginChild("##CachedGamesList", ImVec2(maxW, ImGui::GetContentRegionAvail().y), false);
    for (size_t i = 0; i < m_CacheStats.games.size(); ++i) {
        const CachedGameEntry& g = m_CacheStats.games[i];
        ImGui::PushID(g.id.c_str());
        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLow);
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(16.0f, 12.0f));
        if (ImGui::BeginChild("##CacheRow", ImVec2(ImGui::GetContentRegionAvail().x, 66.0f), true)) {
            const float rw = ImGui::GetContentRegionAvail().x;
            ImGui::BeginGroup();
            ImGui::PushFont(m_FontHeading);
            ImGui::TextUnformatted(g.label.c_str());
            ImGui::PopFont();
            ImGui::PushFont(m_FontMono);
            const std::string szStr = ContentClient::FormatBytes(g.totalBytes);
            if (!g.address.empty() && g.address != g.label) {
                ImGui::TextColored(kSky, "%s", g.address.c_str());
                ImGui::SameLine(0, 10.0f);
                ImGui::TextColored(kOnSurfaceVar, "•  %zu assets  •  %s", g.fileCount, szStr.c_str());
            } else {
                ImGui::TextColored(kOnSurfaceVar, "%zu assets  •  %s", g.fileCount, szStr.c_str());
            }
            ImGui::PopFont();
            ImGui::EndGroup();

            const bool hasAddr = !g.address.empty();
            const float btnBlockW = hasAddr ? 166.0f : 86.0f;
            ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 12.0f, rw - btnBlockW));
            ImGui::SetCursorPosY(16.0f);
            if (hasAddr) {
                if (DrawSecondaryButton("Join", ImVec2(72.0f, 32.0f), m_Connecting)) {
                    BeginJoin(g.address, g.label);
                }
                ImGui::SameLine(0, 8.0f);
            }
            if (DrawDangerButton("Delete", ImVec2(82.0f, 32.0f))) {
                const std::string deletedLabel = g.label;
                const uint64_t freed = ContentClient::DeleteCachedGame(g.id);
                RefreshCacheStats();
                m_ToastText = "Deleted '" + deletedLabel + "' (freed " + ContentClient::FormatBytes(freed) + ")";
                m_ToastTimer = 2.4f;
                ImGui::EndChild();
                ImGui::PopStyleVar();
                ImGui::PopStyleColor();
                ImGui::PopID();
                break;
            }
        }
        ImGui::EndChild();
        ImGui::PopStyleVar();
        ImGui::PopStyleColor();
        ImGui::PopID();
        ImGui::Spacing();
    }
    ImGui::EndChild();
}

void ClientLauncher::DrawConnectingModal() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;

    // Full-screen dim backdrop rendered beneath the connecting card
    ImGui::SetNextWindowPos(ImVec2(0, 0));
    ImGui::SetNextWindowSize(display);
    ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0.063f, 0.055f, 0.059f, 0.78f));
    ImGui::Begin("##ConnectBackdrop", nullptr,
                 ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                 ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoSavedSettings |
                 ImGuiWindowFlags_NoBringToFrontOnFocus);
    ImGui::End();
    ImGui::PopStyleColor();

    const float w = 440.0f;
    const float h = 196.0f;
    ImGui::SetNextWindowPos(ImVec2((display.x - w) * 0.5f, (display.y - h) * 0.5f));
    ImGui::SetNextWindowSize(ImVec2(w, h));
    ImGui::SetNextWindowFocus();
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutline);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(24.0f, 22.0f));

    if (ImGui::Begin("##ConnectingCard", nullptr,
                     ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings)) {
        const ImVec2 wp = ImGui::GetWindowPos();
        const ImVec2 ws = ImGui::GetWindowSize();
        DrawVermilionHairline(ImGui::GetWindowDrawList(), wp, ImVec2(wp.x + ws.x, wp.y));

        ImGui::PushFont(m_FontHeading);
        ImGui::TextUnformatted("Joining Room");
        ImGui::PopFont();
        ImGui::Spacing();
        ImGui::TextWrapped("%s", m_ConnectStatus.c_str());
        ImGui::Spacing();

        const float prog = (m_ConnectProgress >= 0.0f)
            ? m_ConnectProgress
            : static_cast<float>(0.5 + 0.45 * std::sin(ImGui::GetTime() * 3.5));
        ImGui::ProgressBar(prog, ImVec2(ImGui::GetContentRegionAvail().x, 8.0f), "");
        ImGui::Spacing();
        ImGui::Spacing();

        if (DrawSecondaryButton("Cancel", ImVec2(110.0f, 34.0f))) {
            m_Connecting = false;
            m_StartingProjectId.clear();
            m_StartingProjectName.clear();
            if (OnCancelConnect) OnCancelConnect();
        }
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawToast() {
    if (m_ToastText.empty()) return;
    const ImVec2 display = ImGui::GetIO().DisplaySize;
    const ImVec2 textSz = ImGui::CalcTextSize(m_ToastText.c_str());
    const float w = textSz.x + 28.0f;
    const float h = 36.0f;

    ImGui::SetNextWindowPos(ImVec2(display.x - w - 20.0f, display.y - h - 20.0f));
    ImGui::SetNextWindowSize(ImVec2(w, h));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfCard);
    ImGui::PushStyleColor(ImGuiCol_Border, kVermilion);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 8.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(14.0f, 9.0f));
    if (ImGui::Begin("##Toast", nullptr,
                     ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoInputs |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings)) {
        ImGui::TextUnformatted(m_ToastText.c_str());
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawPauseOverlay() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;

    // Translucent Charcoal backdrop over live game
    ImGui::SetNextWindowPos(ImVec2(0, 0));
    ImGui::SetNextWindowSize(display);
    ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0.063f, 0.055f, 0.059f, 0.72f));
    ImGui::Begin("##PauseBackdrop", nullptr,
                 ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                 ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoSavedSettings |
                 ImGuiWindowFlags_NoBringToFrontOnFocus);
    ImGui::End();
    ImGui::PopStyleColor();

    if (m_PauseKeybindsOpen) {
        DrawKeybindsModal();
        return;
    }

    const float w = std::min(436.0f, display.x - 40.0f);
    ImGui::SetNextWindowPos(ImVec2(display.x * 0.5f, display.y * 0.5f), ImGuiCond_Always, ImVec2(0.5f, 0.5f));
    ImGui::SetNextWindowSize(ImVec2(w, 0.0f));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutlineVar);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(26.0f, 24.0f));

    if (ImGui::Begin("##PauseModal", nullptr,
                     ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings |
                     ImGuiWindowFlags_AlwaysAutoResize | ImGuiWindowFlags_NoScrollbar)) {
        const ImVec2 wp = ImGui::GetWindowPos();
        const ImVec2 ws = ImGui::GetWindowSize();
        DrawVermilionHairline(ImGui::GetWindowDrawList(), wp, ImVec2(wp.x + ws.x, wp.y));

        const float innerW = ImGui::GetContentRegionAvail().x;

        // Header: Brand mark + Paused + Connection/Ping badge
        ImDrawList* dl = ImGui::GetWindowDrawList();
        const ImVec2 p = ImGui::GetCursorScreenPos();
        DrawBrandMark(dl, ImVec2(p.x, p.y + 2.0f), 26.0f);
        ImGui::Dummy(ImVec2(32.0f, 26.0f));
        ImGui::SameLine(0, 6.0f);

        ImGui::PushFont(m_FontHeading);
        ImGui::TextUnformatted("Paused");
        ImGui::PopFont();

        char pingBuf[32];
        if (m_Telemetry.pingMs >= 0) std::snprintf(pingBuf, sizeof(pingBuf), "%d ms", m_Telemetry.pingMs);
        else std::snprintf(pingBuf, sizeof(pingBuf), "Online");
        ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 8.0f, innerW - 62.0f));
        DrawBadge(pingBuf, kTealBg, kTealInk);

        // Room Info Box (avoid duplicating raw address when title == address)
        ImGui::Spacing();
        const std::string& rawTitle = !m_Telemetry.roomLabel.empty() ? m_Telemetry.roomLabel : m_ActiveRoomLabel;
        const std::string& roomAddr = !m_Telemetry.roomAddress.empty() ? m_Telemetry.roomAddress : m_ActiveRoomAddress;
        const std::string displayTitle = (!rawTitle.empty() && rawTitle != roomAddr) ? rawTitle : "Multiplayer Room";

        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLowest);
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(12.0f, 10.0f));
        if (ImGui::BeginChild("##PauseRoomBox", ImVec2(innerW, 64.0f), true, ImGuiWindowFlags_NoScrollbar)) {
            const float bw = ImGui::GetContentRegionAvail().x;
            ImGui::TextUnformatted(displayTitle.c_str());
            if (!roomAddr.empty()) {
                ImGui::PushFont(m_FontMono);
                ImGui::TextColored(kSky, "%s", roomAddr.c_str());
                ImGui::PopFont();
                ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 8.0f, bw - 82.0f));
                ImGui::SetCursorPosY(16.0f);
                if (DrawSecondaryButton("Copy Link", ImVec2(82.0f, 30.0f))) {
                    if (m_Window) glfwSetClipboardString(m_Window, roomAddr.c_str());
                    m_ToastText = "Copied " + roomAddr;
                    m_ToastTimer = 2.0f;
                }
            }
        }
        ImGui::EndChild();
        ImGui::PopStyleVar();
        ImGui::PopStyleColor();

        ImGui::Spacing();

        // Primary CTA: Resume
        if (DrawPrimaryButton("Resume Game  (ESC)", ImVec2(innerW, 40.0f))) {
            m_PauseOpen = false;
            m_PauseKeybindsOpen = false;
        }

        ImGui::Spacing();

        // Controls & dev shortcuts
        if (DrawSecondaryButton("Keybinds & Controls", ImVec2(innerW, 36.0f))) {
            m_PauseKeybindsOpen = true;
        }

        if (DrawSecondaryButton("Spawn Another Guest in This Room", ImVec2(innerW, 36.0f))) {
            SpawnGuestInstance(roomAddr);
        }

        const float halfW = (innerW - 8.0f) * 0.5f;
        if (DrawSecondaryButton("Reconnect", ImVec2(halfW, 36.0f))) {
            m_PauseOpen = false;
            m_PauseKeybindsOpen = false;
            if (OnReconnectRequested) OnReconnectRequested();
        }
        ImGui::SameLine(0, 8.0f);
        if (DrawSecondaryButton(m_DebugHudOpen ? "Debug HUD: On" : "Debug HUD: Off", ImVec2(halfW, 36.0f))) {
            m_DebugHudOpen = !m_DebugHudOpen;
        }

        // Audio mixer controls (Master / SFX / Music + Mute)
        ImGui::Spacing();
        ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLowest);
        ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(12.0f, 10.0f));
        if (ImGui::BeginChild("##PauseAudioBox", ImVec2(innerW, 118.0f), true, ImGuiWindowFlags_NoScrollbar)) {
            bool audioChanged = false;
            ImGui::TextColored(kOnSurfaceVar, "Audio");
            ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 8.0f, ImGui::GetContentRegionAvail().x - 54.0f));
            if (ImGui::Checkbox("Mute", &m_Audio.muted)) {
                audioChanged = true;
            }
            ImGui::PushItemWidth(ImGui::GetContentRegionAvail().x - 62.0f);
            ImGui::BeginDisabled(m_Audio.muted);
            int masterPct = static_cast<int>(std::round(m_Audio.master * 100.0f));
            if (ImGui::SliderInt("Master", &masterPct, 0, 100, "%d%%")) {
                m_Audio.master = masterPct / 100.0f;
                audioChanged = true;
            }
            int sfxPct = static_cast<int>(std::round(m_Audio.sfx * 100.0f));
            if (ImGui::SliderInt("SFX", &sfxPct, 0, 100, "%d%%")) {
                m_Audio.sfx = sfxPct / 100.0f;
                audioChanged = true;
            }
            int musicPct = static_cast<int>(std::round(m_Audio.music * 100.0f));
            if (ImGui::SliderInt("Music", &musicPct, 0, 100, "%d%%")) {
                m_Audio.music = musicPct / 100.0f;
                audioChanged = true;
            }
            ImGui::EndDisabled();
            ImGui::PopItemWidth();
            if (audioChanged && OnAudioSettingsChanged) {
                OnAudioSettingsChanged(m_Audio);
            }
        }
        ImGui::EndChild();
        ImGui::PopStyleVar();
        ImGui::PopStyleColor();

        ImGui::Spacing();
        ImGui::Separator();
        ImGui::Spacing();

        // Disconnect (danger-tinted charcoal button)
        ImGui::PushStyleColor(ImGuiCol_Button, kErrorBg);
        ImGui::PushStyleColor(ImGuiCol_ButtonHovered, kVermilion);
        ImGui::PushStyleColor(ImGuiCol_ButtonActive, kVermilionHov);
        ImGui::PushStyleColor(ImGuiCol_Text, kErrorInk);
        if (ImGui::Button("Disconnect to Launcher", ImVec2(innerW, 38.0f))) {
            m_PauseOpen = false;
            m_PauseKeybindsOpen = false;
            if (OnDisconnectRequested) OnDisconnectRequested();
        }
        ImGui::PopStyleColor(4);

        if (DrawSecondaryButton("Quit Game", ImVec2(innerW, 34.0f))) {
            if (OnQuitRequested) OnQuitRequested();
        }
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawKeybindsModal() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;
    const float w = std::min(500.0f, display.x - 40.0f);
    const float maxH = std::min(560.0f, display.y - 60.0f);

    ImGui::SetNextWindowPos(ImVec2(display.x * 0.5f, display.y * 0.5f), ImGuiCond_Always, ImVec2(0.5f, 0.5f));
    ImGui::SetNextWindowSizeConstraints(ImVec2(w, 240.0f), ImVec2(w, maxH));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutlineVar);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(26.0f, 24.0f));

    if (ImGui::Begin("##KeybindsModal", nullptr,
                     ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings |
                     ImGuiWindowFlags_AlwaysAutoResize)) {
        const ImVec2 wp = ImGui::GetWindowPos();
        const ImVec2 ws = ImGui::GetWindowSize();
        DrawVermilionHairline(ImGui::GetWindowDrawList(), wp, ImVec2(wp.x + ws.x, wp.y));

        const float innerW = ImGui::GetContentRegionAvail().x;

        ImGui::PushFont(m_FontHeading);
        ImGui::TextUnformatted("Controls & Keybinds");
        ImGui::PopFont();
        ImGui::SameLine(std::max(ImGui::GetCursorPosX() + 10.0f, innerW - 76.0f));
        if (DrawSecondaryButton("Back", ImVec2(76.0f, 30.0f))) {
            m_PauseKeybindsOpen = false;
        }

        ImGui::Spacing();
        ImGui::Separator();
        ImGui::Spacing();

        const auto drawRow = [&](const char* keyLabel, const char* actionLabel, ImVec4 keyBg, ImVec4 keyFg) {
            ImGui::PushStyleColor(ImGuiCol_ChildBg, kSurfLowest);
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(10.0f, 7.0f));
            if (ImGui::BeginChild(ImGui::GetID(keyLabel), ImVec2(ImGui::GetContentRegionAvail().x, 36.0f), true, ImGuiWindowFlags_NoScrollbar)) {
                ImGui::PushFont(m_FontMono);
                DrawBadge(keyLabel, keyBg, keyFg);
                ImGui::PopFont();
                ImGui::SameLine(132.0f);
                ImGui::SetCursorPosY(ImGui::GetCursorPosY() + 2.0f);
                ImGui::TextUnformatted(actionLabel);
            }
            ImGui::EndChild();
            ImGui::PopStyleVar();
            ImGui::PopStyleColor();
        };

        // Scrollable list area if a game declares many custom controls
        const float listMaxH = std::max(180.0f, maxH - 130.0f);
        ImGui::BeginChild("##KeybindsScroll", ImVec2(innerW, listMaxH), false);

        // 1. Developer-declared Game Controls
        ImGui::TextColored(kVermilionHov, "GAME CONTROLS");
        ImGui::Spacing();
        if (m_GameKeybinds.empty()) {
            ImGui::TextWrapped("No custom game controls declared for this project yet. Developers can add them in Web Editor -> Project Settings -> Game Keybinds.");
        } else {
            for (size_t i = 0; i < m_GameKeybinds.size(); ++i) {
                ImGui::PushID(static_cast<int>(i));
                drawRow(m_GameKeybinds[i].key.c_str(), m_GameKeybinds[i].action.c_str(), kSkyBg, kSkyInk);
                ImGui::PopID();
            }
        }

        ImGui::Spacing();
        ImGui::Spacing();

        // 2. Default Engine & Client Shortcuts
        ImGui::TextColored(kTeal, "DEFAULT ENGINE SHORTCUTS");
        ImGui::Spacing();
        static const std::pair<const char*, const char*> kDefaultBinds[] = {
            {"ESC",       "Pause Menu / Resume"},
            {"F3",        "Toggle Debug Telemetry HUD"},
            {"W A S D",   "Move / Steer (Built-in Controller)"},
            {"Arrows",    "Alternate Movement"},
            {"Space",     "Jump (Platformer Controller)"},
            {"F",         "Freeze Toggle (when enabled)"},
        };
        for (size_t i = 0; i < sizeof(kDefaultBinds) / sizeof(kDefaultBinds[0]); ++i) {
            ImGui::PushID(1000 + static_cast<int>(i));
            drawRow(kDefaultBinds[i].first, kDefaultBinds[i].second, kSurfHigh, kOnSurface);
            ImGui::PopID();
        }

        ImGui::EndChild();

        ImGui::Spacing();
        if (DrawPrimaryButton("Back to Pause Menu  (ESC)", ImVec2(innerW, 36.0f))) {
            m_PauseKeybindsOpen = false;
        }
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawReconnectingOverlay() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;

    ImGui::SetNextWindowPos(ImVec2(0, 0));
    ImGui::SetNextWindowSize(display);
    ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0.063f, 0.055f, 0.059f, 0.72f));
    ImGui::Begin("##ReconnectBackdrop", nullptr,
                 ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                 ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoSavedSettings |
                 ImGuiWindowFlags_NoBringToFrontOnFocus);
    ImGui::End();
    ImGui::PopStyleColor();

    const float w = 440.0f;
    const float h = 196.0f;
    ImGui::SetNextWindowPos(ImVec2((display.x - w) * 0.5f, (display.y - h) * 0.5f));
    ImGui::SetNextWindowSize(ImVec2(w, h));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, kSurfLow);
    ImGui::PushStyleColor(ImGuiCol_Border, kOutline);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 12.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(24.0f, 22.0f));

    if (ImGui::Begin("##ReconnectCard", nullptr,
                     ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoResize |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings)) {
        const ImVec2 wp = ImGui::GetWindowPos();
        const ImVec2 ws = ImGui::GetWindowSize();
        DrawVermilionHairline(ImGui::GetWindowDrawList(), wp, ImVec2(wp.x + ws.x, wp.y));

        ImGui::PushFont(m_FontHeading);
        ImGui::TextUnformatted("Reconnecting...");
        ImGui::PopFont();
        ImGui::Spacing();
        ImGui::TextWrapped("%s", m_ConnectStatus.c_str());
        ImGui::Spacing();

        const float prog = (m_ConnectProgress >= 0.0f)
            ? m_ConnectProgress
            : static_cast<float>(0.5 + 0.45 * std::sin(ImGui::GetTime() * 3.5));
        ImGui::ProgressBar(prog, ImVec2(ImGui::GetContentRegionAvail().x, 8.0f), "");
        ImGui::Spacing();
        ImGui::Spacing();

        if (DrawSecondaryButton("Back to Launcher", ImVec2(156.0f, 34.0f))) {
            m_Reconnecting = false;
            if (OnDisconnectRequested) OnDisconnectRequested();
        }
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::DrawDebugHud() {
    const ImVec2 display = ImGui::GetIO().DisplaySize;
    const float w = 286.0f;
    ImGui::SetNextWindowPos(ImVec2(display.x - w - 14.0f, 14.0f));
    ImGui::SetNextWindowSize(ImVec2(w, 0.0f));
    ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0.082f, 0.075f, 0.078f, 0.86f));
    ImGui::PushStyleColor(ImGuiCol_Border, kOutlineVar);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowRounding, 8.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowBorderSize, 1.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(12.0f, 10.0f));

    if (ImGui::Begin("##DebugHud", nullptr,
                     ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoInputs |
                     ImGuiWindowFlags_NoMove | ImGuiWindowFlags_NoSavedSettings |
                     ImGuiWindowFlags_AlwaysAutoResize)) {
        ImGui::PushFont(m_FontMono);
        ImGui::TextColored(kVermilionHov, "SHAWNTY DEBUG (F3)");
        ImGui::Separator();

        ImGui::TextColored(kOnSurface, "FPS:  %.0f  (%.1f ms)", m_Telemetry.fps, m_Telemetry.frameMs);

        const ImVec4 pingCol = (m_Telemetry.pingMs < 0) ? kOnSurfaceVar
            : (m_Telemetry.pingMs < 60 ? kTeal : (m_Telemetry.pingMs < 120 ? kSky : kVermilion));
        if (m_Telemetry.pingMs >= 0) {
            ImGui::TextColored(pingCol, "Ping: %d ms  (%d pkt/s)", m_Telemetry.pingMs, m_Telemetry.packetsPerSec);
        } else {
            ImGui::TextColored(pingCol, "Ping: --  (%d pkt/s)", m_Telemetry.packetsPerSec);
        }
        ImGui::TextColored(kSky, "Lead: +%u ticks  |  Rollbacks: %u", m_Telemetry.clientLeadTicks, m_Telemetry.rollbackCount);

        ImGui::TextColored(kOnSurfaceVar, "Ents: %zu", m_Telemetry.entityCount);
        if (!m_Telemetry.sceneName.empty()) {
            ImGui::TextColored(kOnSurfaceVar, "Scene: %s", m_Telemetry.sceneName.c_str());
        }
        if (!m_Telemetry.roomAddress.empty()) {
            std::string addr = m_Telemetry.roomAddress;
            if (addr.size() > 26) addr = addr.substr(0, 23) + "...";
            ImGui::TextColored(kSky, "Room:  %s", addr.c_str());
        }
        ImGui::PopFont();
    }
    ImGui::End();
    ImGui::PopStyleVar(3);
    ImGui::PopStyleColor(2);
}

void ClientLauncher::Render() {
    if (!m_Initialized) return;
    const bool anyOverlay = m_Visible || m_PauseOpen || m_Reconnecting || m_DebugHudOpen || !m_ToastText.empty();
    if (!anyOverlay) return;

    ImGui_ImplOpenGL3_NewFrame();
    ImGui_ImplGlfw_NewFrame();
    ImGui::NewFrame();

    if (m_Visible) {
        DrawBackgroundGrid();
        DrawTopBar();

        if (m_Screen == Screen::Auth) {
            DrawAuthCard();
        } else {
            const ImVec2 display = ImGui::GetIO().DisplaySize;
            const float maxW = std::min(1040.0f, display.x - 48.0f);
            const float startX = (display.x - maxW) * 0.5f;

            ImGui::SetNextWindowPos(ImVec2(startX, 76.0f));
            ImGui::SetNextWindowSize(ImVec2(maxW, std::max(260.0f, display.y - 96.0f)));
            ImGui::PushStyleColor(ImGuiCol_WindowBg, ImVec4(0, 0, 0, 0));
            ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(4.0f, 8.0f));

            if (ImGui::Begin("##HubMain", nullptr,
                             ImGuiWindowFlags_NoDecoration | ImGuiWindowFlags_NoMove |
                             ImGuiWindowFlags_NoResize | ImGuiWindowFlags_NoSavedSettings)) {
                if (!m_ErrorBanner.empty()) {
                    const float bw = ImGui::GetContentRegionAvail().x;
                    ImGui::PushStyleColor(ImGuiCol_ChildBg, kErrorBg);
                    ImGui::PushStyleColor(ImGuiCol_Border, kVermilion);
                    if (ImGui::BeginChild("##HubErr", ImVec2(bw, 44.0f), true)) {
                        ImGui::TextColored(kErrorInk, "%s", m_ErrorBanner.c_str());
                        ImGui::SameLine(bw - 42.0f);
                        if (ImGui::SmallButton("X")) m_ErrorBanner.clear();
                    }
                    ImGui::EndChild();
                    ImGui::PopStyleColor(2);
                    ImGui::Spacing();
                }

                if (m_HubTab == HubTab::Projects && !m_GuestMode && !m_AuthToken.empty()) {
                    DrawProjectsTab();
                } else if (m_HubTab == HubTab::Cache) {
                    DrawCacheTab();
                } else {
                    DrawJoinTab();
                }
            }
            ImGui::End();
            ImGui::PopStyleVar();
            ImGui::PopStyleColor();
        }

        if (m_Connecting) {
            DrawConnectingModal();
        }
    } else {
        if (m_DebugHudOpen) {
            DrawDebugHud();
        }
        if (m_Reconnecting) {
            DrawReconnectingOverlay();
        } else if (m_PauseOpen) {
            DrawPauseOverlay();
        }
    }

    DrawToast();

    ImGui::Render();
    ImGui_ImplOpenGL3_RenderDrawData(ImGui::GetDrawData());
}
