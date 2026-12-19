#pragma once

#include <atomic>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

struct CloudProject {
    std::string id;
    std::string name;
    std::string joinCode;
    std::string address;
    std::string createdAt;
    std::string role = "owner";
    std::string ownerEmail;
    bool isOwner = true;
    int assetCount = 0;
    int playerCount = 0;
    bool running = false;
};

struct RecentRoom {
    std::string address;
    std::string label;
};

struct SavedSession {
    std::string token;
    std::string email;
    std::string displayName;
    std::vector<RecentRoom> recentRooms;
};

enum class CloudTaskKind {
    None,
    Login,
    Register,
    VerifySession,
    FetchProjects,
    StartServer,
    StopServer,
};

struct CloudTaskResult {
    CloudTaskKind kind = CloudTaskKind::None;
    bool ok = false;
    int httpStatus = 0;
    std::string error;

    // Auth results
    std::string token;
    std::string email;
    bool rememberAuth = true;

    // Projects result
    std::vector<CloudProject> projects;

    // Server start/stop result
    std::string projectId;
    std::string address;
    bool running = false;
};

class CloudClient {
public:
    static constexpr const char* kLocalApiUrl = "http://localhost:3001";
    static constexpr const char* kDeployedApiUrl = "https://shawntyengine.centralindia.cloudapp.azure.com";

    static std::string DefaultApiUrl();
    static std::string NormalizeApiUrl(const std::string& raw);

    CloudClient();
    ~CloudClient();

    // Non-copyable
    CloudClient(const CloudClient&) = delete;
    CloudClient& operator=(const CloudClient&) = delete;

    // Local session file (~/.config/shawntyengine/session.json)
    static SavedSession LoadSession();
    static void SaveSession(const SavedSession& session);
    static void SaveRecentRoomsOnly(const std::vector<RecentRoom>& rooms, const std::string& displayName);

    // Async API operations (non-blocking — poll ConsumeResults() each frame)
    void LoginAsync(const std::string& apiUrl, const std::string& email, const std::string& password, bool remember);
    void RegisterAsync(const std::string& apiUrl, const std::string& email, const std::string& password, bool remember);
    void VerifySessionAsync(const std::string& apiUrl, const std::string& token);
    void FetchProjectsAsync(const std::string& apiUrl, const std::string& token);
    void StartProjectServerAsync(const std::string& apiUrl, const std::string& token, const std::string& projectId);
    void StopProjectServerAsync(const std::string& apiUrl, const std::string& token, const std::string& projectId);

    bool IsBusy() const { return m_ActiveTasks.load() > 0; }
    std::vector<CloudTaskResult> ConsumeResults();

private:
    struct HttpResponse {
        bool transportOk = false;
        long statusCode = 0;
        std::string body;
        std::string error;
    };

    static HttpResponse HttpRequest(
        const std::string& method,
        const std::string& url,
        const std::string& bearerToken,
        const std::string& jsonBody
    );

    void RunAsync(std::function<CloudTaskResult()> fn);
    void PushResult(CloudTaskResult res);

    std::mutex m_ResultMutex;
    std::vector<CloudTaskResult> m_PendingResults;
    std::atomic<int> m_ActiveTasks{0};
    std::atomic<bool> m_ShuttingDown{false};
};
