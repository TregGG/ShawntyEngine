#include "cloudclient.h"

#include <curl/curl.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <mutex>

#ifndef _WIN32
#include <sys/stat.h>
#endif

namespace fs = std::filesystem;
using json = nlohmann::json;

namespace {

std::once_flag g_CurlInitFlag;

void EnsureCurlInit() {
    std::call_once(g_CurlInitFlag, []() {
        curl_global_init(CURL_GLOBAL_DEFAULT);
    });
}

size_t WriteCallback(char* ptr, size_t size, size_t nmemb, void* userdata) {
    auto* out = static_cast<std::string*>(userdata);
    const size_t bytes = size * nmemb;
    if (out->size() + bytes > 2 * 1024 * 1024) return 0; // cap at 2 MiB
    out->append(ptr, bytes);
    return bytes;
}

fs::path SessionFilePath() {
#ifdef _WIN32
    const char* appData = std::getenv("APPDATA");
    fs::path base = appData ? fs::path(appData) : fs::temp_directory_path();
    return base / "ShawntyEngine" / "session.json";
#else
    const char* xdg = std::getenv("XDG_CONFIG_HOME");
    if (xdg && *xdg) {
        return fs::path(xdg) / "shawntyengine" / "session.json";
    }
    const char* home = std::getenv("HOME");
    fs::path base = (home && *home) ? fs::path(home) / ".config" : fs::temp_directory_path();
    return base / "shawntyengine" / "session.json";
#endif
}

std::string ExtractJsonError(const std::string& body, long statusCode) {
    if (!body.empty()) {
        try {
            auto j = json::parse(body);
            if (j.is_object() && j.contains("error") && j["error"].is_string()) {
                return j["error"].get<std::string>();
            }
        } catch (...) {
        }
    }
    if (statusCode == 401 || statusCode == 403) return "Session expired. Please sign in again.";
    if (statusCode == 404) return "Requested resource was not found.";
    if (statusCode == 429) return "Too many attempts. Please wait a moment and try again.";
    if (statusCode >= 500) return "Server error (" + std::to_string(statusCode) + ").";
    return "Request failed (HTTP " + std::to_string(statusCode) + ").";
}

} // namespace

std::string CloudClient::DefaultApiUrl() {
#ifdef SHAWNTY_PRODUCTION
    return kDeployedApiUrl;
#else
    return kLocalApiUrl;
#endif
}

std::string CloudClient::NormalizeApiUrl(const std::string& raw) {
    const auto first = raw.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return DefaultApiUrl();
    std::string s = raw.substr(first, raw.find_last_not_of(" \t\r\n") - first + 1);
    while (!s.empty() && s.back() == '/') s.pop_back();
    if (s.rfind("http://", 0) != 0 && s.rfind("https://", 0) != 0) {
        const bool looksLocal = (s.rfind("localhost", 0) == 0 || s.rfind("127.", 0) == 0);
        s = (looksLocal ? "http://" : "https://") + s;
    }
    return s;
}

CloudClient::CloudClient() {
    EnsureCurlInit();
}

CloudClient::~CloudClient() {
    m_ShuttingDown.store(true);
    // Detached threads check m_ShuttingDown before touching this; wait briefly for clean exit
    for (int i = 0; i < 40 && m_ActiveTasks.load() > 0; ++i) {
        std::this_thread::sleep_for(std::chrono::milliseconds(10));
    }
}

SavedSession CloudClient::LoadSession() {
    SavedSession out;
    try {
        const fs::path p = SessionFilePath();
        if (!fs::exists(p)) return out;
        std::ifstream f(p);
        if (!f.is_open()) return out;
        json j = json::parse(f);
        if (!j.is_object()) return out;
        if (j.contains("token") && j["token"].is_string()) out.token = j["token"].get<std::string>();
        if (j.contains("email") && j["email"].is_string()) out.email = j["email"].get<std::string>();
        if (j.contains("displayName") && j["displayName"].is_string()) out.displayName = j["displayName"].get<std::string>();
        if (j.contains("recentRooms") && j["recentRooms"].is_array()) {
            for (const auto& item : j["recentRooms"]) {
                if (!item.is_object()) continue;
                RecentRoom r;
                if (item.contains("address") && item["address"].is_string()) r.address = item["address"].get<std::string>();
                if (item.contains("label") && item["label"].is_string()) r.label = item["label"].get<std::string>();
                if (!r.address.empty()) out.recentRooms.push_back(std::move(r));
            }
        }
    } catch (...) {
    }
    return out;
}

void CloudClient::SaveSession(const SavedSession& session) {
    try {
        const fs::path p = SessionFilePath();
        fs::create_directories(p.parent_path());
        json rooms = json::array();
        for (const auto& r : session.recentRooms) {
            if (!r.address.empty()) {
                rooms.push_back({{"address", r.address}, {"label", r.label}});
            }
        }
        json j = {
            {"token", session.token},
            {"email", session.email},
            {"displayName", session.displayName},
            {"recentRooms", rooms},
        };
        std::ofstream f(p, std::ios::trunc);
        if (!f.is_open()) return;
        f << j.dump(2) << '\n';
        f.close();
#ifndef _WIN32
        ::chmod(p.c_str(), 0600);
#endif
    } catch (...) {
    }
}

void CloudClient::SaveRecentRoomsOnly(const std::vector<RecentRoom>& rooms, const std::string& displayName) {
    // Preserve any existing saved account token/email when in Guest mode
    SavedSession existing = LoadSession();
    existing.recentRooms = rooms;
    if (!displayName.empty()) existing.displayName = displayName;
    SaveSession(existing);
}

CloudClient::HttpResponse CloudClient::HttpRequest(
    const std::string& method,
    const std::string& url,
    const std::string& bearerToken,
    const std::string& jsonBody
) {
    EnsureCurlInit();
    HttpResponse res;
    CURL* curl = curl_easy_init();
    if (!curl) {
        res.error = "Failed to initialize HTTP client.";
        return res;
    }

    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "Accept: application/json");
    if (!jsonBody.empty() || method == "POST" || method == "PATCH" || method == "PUT") {
        headers = curl_slist_append(headers, "Content-Type: application/json");
    }
    if (!bearerToken.empty()) {
        std::string authHeader = "Authorization: Bearer " + bearerToken;
        headers = curl_slist_append(headers, authHeader.c_str());
    }

    curl_easy_setopt(curl, CURLOPT_URL, url.c_str());
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, WriteCallback);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &res.body);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 8L);
    curl_easy_setopt(curl, CURLOPT_TIMEOUT, 15L);
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(curl, CURLOPT_USERAGENT, "ShawntyEngineClient/1.0");

    if (method == "POST") {
        curl_easy_setopt(curl, CURLOPT_POST, 1L);
        curl_easy_setopt(curl, CURLOPT_POSTFIELDS, jsonBody.c_str());
        curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, static_cast<long>(jsonBody.size()));
    } else if (method != "GET") {
        curl_easy_setopt(curl, CURLOPT_CUSTOMREQUEST, method.c_str());
        if (!jsonBody.empty()) {
            curl_easy_setopt(curl, CURLOPT_POSTFIELDS, jsonBody.c_str());
            curl_easy_setopt(curl, CURLOPT_POSTFIELDSIZE, static_cast<long>(jsonBody.size()));
        }
    }

    char errBuf[CURL_ERROR_SIZE] = {0};
    curl_easy_setopt(curl, CURLOPT_ERRORBUFFER, errBuf);

    const CURLcode rc = curl_easy_perform(curl);
    if (rc == CURLE_OK) {
        res.transportOk = true;
        curl_easy_getinfo(curl, CURLINFO_RESPONSE_CODE, &res.statusCode);
    } else {
        res.transportOk = false;
        res.error = errBuf[0] ? std::string(errBuf) : std::string(curl_easy_strerror(rc));
    }

    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return res;
}

void CloudClient::RunAsync(std::function<CloudTaskResult()> fn) {
    m_ActiveTasks.fetch_add(1);
    std::thread([this, task = std::move(fn)]() {
        CloudTaskResult result = task();
        if (!m_ShuttingDown.load()) {
            PushResult(std::move(result));
        }
        m_ActiveTasks.fetch_sub(1);
    }).detach();
}

void CloudClient::PushResult(CloudTaskResult res) {
    std::lock_guard<std::mutex> lock(m_ResultMutex);
    m_PendingResults.push_back(std::move(res));
}

std::vector<CloudTaskResult> CloudClient::ConsumeResults() {
    std::lock_guard<std::mutex> lock(m_ResultMutex);
    std::vector<CloudTaskResult> out;
    out.swap(m_PendingResults);
    return out;
}

void CloudClient::LoginAsync(const std::string& apiUrl, const std::string& email, const std::string& password, bool remember) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, email, password, remember]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::Login;
        r.rememberAuth = remember;
        const std::string payload = json({{"email", email}, {"password", password}}).dump();
        const auto http = HttpRequest("POST", base + "/api/auth/login", "", payload);
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        try {
            auto j = json::parse(http.body);
            r.token = j.value("token", "");
            if (j.contains("user") && j["user"].is_object()) {
                r.email = j["user"].value("email", email);
            } else {
                r.email = email;
            }
            r.ok = !r.token.empty();
            if (!r.ok) r.error = "Server did not return an auth token.";
        } catch (...) {
            r.error = "Invalid JSON response from server.";
        }
        return r;
    });
}

void CloudClient::RegisterAsync(const std::string& apiUrl, const std::string& email, const std::string& password, bool remember) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, email, password, remember]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::Register;
        r.rememberAuth = remember;
        const std::string payload = json({{"email", email}, {"password", password}}).dump();
        const auto http = HttpRequest("POST", base + "/api/auth/register", "", payload);
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        try {
            auto j = json::parse(http.body);
            r.token = j.value("token", "");
            if (j.contains("user") && j["user"].is_object()) {
                r.email = j["user"].value("email", email);
            } else {
                r.email = email;
            }
            r.ok = !r.token.empty();
            if (!r.ok) r.error = "Server did not return an auth token.";
        } catch (...) {
            r.error = "Invalid JSON response from server.";
        }
        return r;
    });
}

void CloudClient::VerifySessionAsync(const std::string& apiUrl, const std::string& token) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, token]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::VerifySession;
        r.token = token;
        const auto http = HttpRequest("GET", base + "/api/auth/me", token, "");
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        try {
            auto j = json::parse(http.body);
            if (j.contains("user") && j["user"].is_object()) {
                r.email = j["user"].value("email", "");
                r.ok = !r.email.empty();
            }
        } catch (...) {
            r.error = "Invalid session response.";
        }
        return r;
    });
}

void CloudClient::FetchProjectsAsync(const std::string& apiUrl, const std::string& token) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, token]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::FetchProjects;
        const auto http = HttpRequest("GET", base + "/api/projects", token, "");
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        try {
            auto j = json::parse(http.body);
            if (!j.is_array()) {
                r.error = "Unexpected projects payload.";
                return r;
            }
            for (const auto& item : j) {
                if (!item.is_object()) continue;
                CloudProject p;
                p.id = item.value("id", "");
                p.name = item.value("name", "Untitled");
                p.joinCode = item.value("join_code", "");
                if (item.contains("address") && item["address"].is_string()) {
                    p.address = item["address"].get<std::string>();
                }
                p.createdAt = item.value("created_at", "");
                p.role = item.value("role", "owner");
                p.ownerEmail = item.value("owner_email", "");
                p.isOwner = item.value("is_owner", true);
                p.assetCount = item.value("asset_count", 0);
                p.playerCount = item.value("player_count", 0);
                p.running = item.value("running", false);
                if (!p.id.empty()) r.projects.push_back(std::move(p));
            }
            r.ok = true;
        } catch (...) {
            r.error = "Failed to parse projects list.";
        }
        return r;
    });
}

void CloudClient::StartProjectServerAsync(const std::string& apiUrl, const std::string& token, const std::string& projectId) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, token, projectId]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::StartServer;
        r.projectId = projectId;
        const auto http = HttpRequest("POST", base + "/api/projects/" + projectId + "/server/start", token, "{}");
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        try {
            auto j = json::parse(http.body);
            if (j.contains("server") && j["server"].is_object()) {
                const auto& srv = j["server"];
                r.running = srv.value("running", false);
                if (srv.contains("address") && srv["address"].is_string()) {
                    r.address = srv["address"].get<std::string>();
                }
            }
            if (r.running && !r.address.empty()) {
                // Give the newly spawned server process a moment to bind its UDP socket
                std::this_thread::sleep_for(std::chrono::milliseconds(300));
                r.ok = true;
            } else {
                r.error = "Game servers are unavailable or all room slots are currently full.";
            }
        } catch (...) {
            r.error = "Invalid server start response.";
        }
        return r;
    });
}

void CloudClient::StopProjectServerAsync(const std::string& apiUrl, const std::string& token, const std::string& projectId) {
    const std::string base = NormalizeApiUrl(apiUrl);
    RunAsync([base, token, projectId]() {
        CloudTaskResult r;
        r.kind = CloudTaskKind::StopServer;
        r.projectId = projectId;
        const auto http = HttpRequest("POST", base + "/api/projects/" + projectId + "/server/stop", token, "{}");
        r.httpStatus = static_cast<int>(http.statusCode);
        if (!http.transportOk) {
            r.error = "Could not reach " + base + " (" + http.error + ")";
            return r;
        }
        if (http.statusCode < 200 || http.statusCode >= 300) {
            r.error = ExtractJsonError(http.body, http.statusCode);
            return r;
        }
        r.ok = true;
        r.running = false;
        return r;
    });
}
