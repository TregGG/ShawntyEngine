#include "contentsync.h"
#include "networkservice.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iomanip>
#include <set>
#include <sstream>
#include <system_error>
#include <cerrno>
#include <ctime>
#include <nlohmann/json.hpp>
#ifdef _WIN32
#include <process.h>
#include <windows.h>
#else
#include <csignal>
#include <unistd.h>
#endif

#define ENGINE_CLASS "ContentSync"
#include "../core/enginedebug.h"

namespace fs = std::filesystem;
using namespace ContentLimits;

namespace
{
    int CurrentPid()
    {
#ifdef _WIN32
        return _getpid();
#else
        return static_cast<int>(getpid());
#endif
    }

    bool IsProcessDead(int pid)
    {
        if (pid <= 0) return false;
#ifdef _WIN32
        HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, static_cast<DWORD>(pid));
        if (!h) return GetLastError() == ERROR_INVALID_PARAMETER;
        DWORD code = 0;
        const bool dead = GetExitCodeProcess(h, &code) && code != STILL_ACTIVE;
        CloseHandle(h);
        return dead;
#else
        return kill(pid, 0) != 0 && errno == ESRCH;
#endif
    }

    class Writer
    {
    public:
        explicit Writer(PacketType type)
        {
            PacketHeader header{};
            header.type = type;
            Raw(&header, sizeof(header));
        }
        void Raw(const void* p, size_t n)
        {
            const auto* b = static_cast<const uint8_t*>(p);
            m_Bytes.insert(m_Bytes.end(), b, b + n);
        }
        template <typename T> void Value(const T& v) { Raw(&v, sizeof(T)); }
        void Send(NetworkService& net, ENetPeer* peer) const
        {
            net.SendPacket(peer, kChannel, m_Bytes.data(), m_Bytes.size(), ENET_PACKET_FLAG_RELIABLE);
        }
    private:
        std::vector<uint8_t> m_Bytes;
    };

    // Every read is bounds checked; after a failed read, Ok() stays false.
    class Reader
    {
    public:
        Reader(const uint8_t* p, size_t n) : m_Pos(p), m_Left(n) {}
        const uint8_t* Raw(size_t n)
        {
            if (!m_Ok || n > m_Left) { m_Ok = false; return nullptr; }
            const uint8_t* p = m_Pos;
            m_Pos += n;
            m_Left -= n;
            return p;
        }
        template <typename T> T Value()
        {
            T v{};
            if (const uint8_t* p = Raw(sizeof(T))) std::memcpy(&v, p, sizeof(T));
            return v;
        }
        bool Ok() const { return m_Ok; }
        size_t Left() const { return m_Left; }
    private:
        const uint8_t* m_Pos;
        size_t m_Left;
        bool m_Ok = true;
    };

    bool ReadFile(const fs::path& path, std::vector<uint8_t>& out)
    {
        std::ifstream file(path, std::ios::binary);
        if (!file) return false;
        out.assign(std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>());
        return !file.bad();
    }

    uint64_t ShortVersion(const Sha256Digest& version)
    {
        uint64_t v;
        std::memcpy(&v, version.data(), sizeof(v));
        return v;
    }

    std::string FormatPeerIp(const ENetPeer* peer)
    {
        if (!peer) return "";
        char buf[64] = {0};
        if (enet_address_get_host_ip(&peer->address, buf, sizeof(buf)) == 0) {
            return std::string(buf);
        }
        return "";
    }

    std::string SanitizePlayerName(const std::string& raw)
    {
        std::string out;
        out.reserve(24);
        for (unsigned char c : raw) {
            if (c >= 32 && c < 127) {
                out.push_back(static_cast<char>(c));
                if (out.size() >= 24) break;
            }
        }
        const auto first = out.find_first_not_of(' ');
        if (first == std::string::npos) return "Player";
        return out.substr(first, out.find_last_not_of(' ') - first + 1);
    }

    Sha256Digest HashFileList(const std::vector<ContentFile>& files)
    {
        std::vector<uint8_t> all;
        for (const ContentFile& f : files) {
            all.insert(all.end(), f.path.begin(), f.path.end());
            all.push_back(0);
            all.insert(all.end(), f.hash.begin(), f.hash.end());
        }
        return Sha256(all.data(), all.size());
    }

    bool IsWantedExtension(const std::string& dir, const std::string& ext)
    {
        if (dir == "audio") {
            return ext == ".wav" || ext == ".mp3" || ext == ".flac";
        }
        static const std::map<std::string, std::string> kDirs = {
            {"scenes", ".scene"}, {"textures", ".tga"}, {"spritesheets", ".ssheet"},
            {"animations", ".anim"}, {"objects", ".objasset"}, {"prefabs", ".prefab"}};
        const auto it = kDirs.find(dir);
        return it != kDirs.end() && it->second == ext;
    }
}

const char* DescribeDisconnect(uint32_t reason)
{
    switch (static_cast<DisconnectReason>(reason)) {
        case DisconnectReason::BadJoinCode:  return "Wrong join code";
        case DisconnectReason::WrongVersion: return "Client and server versions differ";
        case DisconnectReason::JoinTimeout:  return "Timed out while joining";
        case DisconnectReason::Misbehaving:  return "Disconnected by the server";
        case DisconnectReason::Kicked:       return "You were kicked by the host";
        case DisconnectReason::Banned:       return "You are banned from this server";
        default:                             return "Connection lost";
    }
}

// "project.json" or "<known dir>/<name><its extension>". Nothing else is ever sent or written.
bool IsSafeContentPath(const std::string& path)
{
    if (path == "project.json") return true;
    const auto slash = path.find('/');
    if (slash == std::string::npos || path.size() > 160) return false;
    const std::string name = path.substr(slash + 1);
    if (name.empty() || name.front() == '.' || name.find("..") != std::string::npos) return false;
    for (const unsigned char c : name) {
        const bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                        || c == '_' || c == '-' || c == '.' || c == ' ';
        if (!ok) return false;
    }
    const auto dot = name.rfind('.');
    return dot != std::string::npos && dot > 0 && IsWantedExtension(path.substr(0, slash), name.substr(dot));
}

// ============================================================
// Server
// ============================================================
bool ContentServer::Load(const std::string& root, std::string& error)
{
    std::vector<ContentFile> files;
    std::vector<std::vector<uint8_t>> data;
    std::vector<std::string> paths;

    std::error_code ec;
    for (const char* dir : {"scenes", "textures", "spritesheets", "animations", "objects", "prefabs", "audio"}) {
        for (fs::directory_iterator it(fs::path(root) / dir, ec), end; !ec && it != end; it.increment(ec)) {
            std::error_code entryError;
            if (it->is_regular_file(entryError) && !it->is_symlink(entryError))
                paths.push_back(std::string(dir) + "/" + it->path().filename().string());
        }
        ec.clear();
    }
    if (fs::is_regular_file(fs::path(root) / "project.json", ec)) paths.push_back("project.json");
    std::sort(paths.begin(), paths.end());

    uint64_t total = 0;
    for (const std::string& path : paths) {
        if (!IsSafeContentPath(path)) continue;
        std::vector<uint8_t> bytes;
        const auto size = fs::file_size(fs::path(root) / path, ec);
        if (ec || size > kMaxFileSize) {
            error = path + " is larger than 16 MB";
            return false;
        }
        if (!ReadFile(fs::path(root) / path, bytes)) {
            error = "Could not read " + path;
            return false;
        }
        total += bytes.size();
        if (total > kMaxTotalSize || files.size() >= kMaxFiles) {
            error = "The project is larger than 64 MB or has more than 2000 files";
            return false;
        }
        files.push_back({path, static_cast<uint32_t>(bytes.size()), Sha256(bytes.data(), bytes.size())});
        data.push_back(std::move(bytes));
    }

    m_Files = std::move(files);
    m_Data = std::move(data);
    m_Version = HashFileList(m_Files);
    return true;
}

void ContentServer::OnPeerConnected(ENetPeer* peer)
{
    const std::string ip = FormatPeerIp(peer);
    if (!ip.empty() && m_BannedIps.count(ip)) {
        ENGINE_LOG("Rejecting banned IP %s on connect", ip.c_str());
        enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::Banned));
        return;
    }
    PeerState st;
    st.peerId = ++m_NextPeerId;
    st.ip = ip;
    st.connectedAt = Clock::now();
    st.windowStart = st.connectedAt;
    m_Peers[peer] = std::move(st);
    if (OnClientsChanged) OnClientsChanged();
}

void ContentServer::OnPeerDisconnected(ENetPeer* peer)
{
    if (m_Peers.erase(peer) > 0 && OnClientsChanged) {
        OnClientsChanged();
    }
}

void ContentServer::SetBannedIps(const std::set<std::string>& ips)
{
    m_BannedIps = ips;
    DisconnectBannedPeers();
}

void ContentServer::AddBan(const std::string& ip)
{
    if (ip.empty()) return;
    m_BannedIps.insert(ip);
    DisconnectBannedPeers();
}

void ContentServer::RemoveBan(const std::string& ip)
{
    m_BannedIps.erase(ip);
}

void ContentServer::DisconnectBannedPeers()
{
    bool changed = false;
    for (auto it = m_Peers.begin(); it != m_Peers.end(); ) {
        if (!it->second.ip.empty() && m_BannedIps.count(it->second.ip)) {
            ENGINE_LOG("Disconnecting banned peer %u (%s, %s)", it->second.peerId, it->second.name.c_str(), it->second.ip.c_str());
            enet_peer_disconnect_later(it->first, static_cast<uint32_t>(DisconnectReason::Banned));
            it = m_Peers.erase(it);
            changed = true;
        } else {
            ++it;
        }
    }
    if (changed && OnClientsChanged) OnClientsChanged();
}

bool ContentServer::KickPeer(uint32_t peerId, std::string* outName)
{
    for (auto it = m_Peers.begin(); it != m_Peers.end(); ++it) {
        if (it->second.peerId == peerId) {
            if (outName) *outName = it->second.name;
            ENGINE_LOG("Kicking peer %u (%s, %s)", peerId, it->second.name.c_str(), it->second.ip.c_str());
            enet_peer_disconnect_later(it->first, static_cast<uint32_t>(DisconnectReason::Kicked));
            m_Peers.erase(it);
            if (OnClientsChanged) OnClientsChanged();
            return true;
        }
    }
    return false;
}

bool ContentServer::BanPeer(uint32_t peerId, std::string* outIp, std::string* outName)
{
    for (const auto& [peer, state] : m_Peers) {
        if (state.peerId == peerId) {
            const std::string ip = state.ip;
            const std::string name = state.name;
            if (outIp) *outIp = ip;
            if (outName) *outName = name;
            if (!ip.empty()) {
                AddBan(ip);
            } else {
                KickPeer(peerId);
            }
            return true;
        }
    }
    return false;
}

std::vector<ClientPeerInfo> ContentServer::GetClients() const
{
    std::vector<ClientPeerInfo> out;
    const auto now = Clock::now();
    out.reserve(m_Peers.size());
    for (const auto& [peer, state] : m_Peers) {
        ClientPeerInfo info;
        info.peerId = state.peerId;
        info.peer = peer;
        info.name = state.name;
        info.ip = state.ip;
        info.isGuest = state.isGuest;
        info.joined = state.joined;
        info.pingMs = peer ? static_cast<int>(peer->roundTripTime) : 0;
        info.connectedSec = static_cast<int>(std::chrono::duration_cast<std::chrono::seconds>(now - state.connectedAt).count());
        out.push_back(std::move(info));
    }
    std::sort(out.begin(), out.end(), [](const ClientPeerInfo& a, const ClientPeerInfo& b) {
        return a.peerId < b.peerId;
    });
    return out;
}

bool ContentServer::IsReady(ENetPeer* peer) const
{
    const auto it = m_Peers.find(peer);
    return it != m_Peers.end() && it->second.joined && it->second.readyVersion == m_Version;
}

void ContentServer::SendManifest(NetworkService& net, ENetPeer* peer) const
{
    Writer w(PacketType::ContentManifest);
    w.Value(m_Version);
    w.Value(static_cast<uint32_t>(m_Files.size()));
    for (const ContentFile& f : m_Files) {
        w.Value(static_cast<uint16_t>(f.path.size()));
        w.Raw(f.path.data(), f.path.size());
        w.Value(f.size);
        w.Value(f.hash);
    }
    w.Send(net, peer);
}

void ContentServer::Announce(NetworkService& net)
{
    for (const auto& [peer, state] : m_Peers)
        if (state.joined) SendManifest(net, peer);
}

void ContentServer::Update(NetworkService&)
{
    const auto now = Clock::now();
    for (auto& [peer, state] : m_Peers) {
        if (!state.joined && now - state.connectedAt > std::chrono::seconds(10)) {
            enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::JoinTimeout));
            state.connectedAt = now;
        }
    }
}

bool ContentServer::OnPacket(NetworkService& net, ENetPeer* peer, const void* data, size_t size)
{
    if (size < sizeof(PacketHeader)) return false;
    const PacketType type = static_cast<const PacketHeader*>(data)->type;
    if (type < PacketType::JoinRequest || type > PacketType::ContentReady) return false;

    const auto it = m_Peers.find(peer);
    if (it == m_Peers.end()) return true;
    PeerState& state = it->second;
    Reader r(static_cast<const uint8_t*>(data) + sizeof(PacketHeader), size - sizeof(PacketHeader));

    if (type == PacketType::JoinRequest) {
        const auto protocol = r.Value<uint8_t>();
        const auto code = r.Value<std::array<char, 16>>();
        if (!r.Ok() || state.joined) return true;

        // Optional trailing player identity (1 byte flags + 24 bytes displayName)
        if (r.Left() >= 25) {
            const auto flags = r.Value<uint8_t>();
            const auto nameBuf = r.Value<std::array<char, 24>>();
            if (r.Ok()) {
                state.isGuest = (flags & 1u) != 0;
                state.name = SanitizePlayerName(std::string(nameBuf.data(), strnlen(nameBuf.data(), nameBuf.size())));
            }
        }

        if (!state.ip.empty() && m_BannedIps.count(state.ip)) {
            enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::Banned));
            m_Peers.erase(it);
        } else if (protocol != kProtocol) {
            enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::WrongVersion));
        } else if (!m_JoinCode.empty() && m_JoinCode != std::string(code.data(), strnlen(code.data(), code.size()))) {
            // One attempt per connection, so codes can't be guessed quickly
            enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::BadJoinCode));
            m_Peers.erase(it);
        } else {
            state.joined = true;
            SendManifest(net, peer);
            if (OnClientsChanged) OnClientsChanged();
        }
        return true;
    }
    if (!state.joined) return true;

    if (type == PacketType::ContentReady) {
        const auto version = r.Value<Sha256Digest>();
        if (r.Ok()) state.readyVersion = version;
    } else if (type == PacketType::ContentRequest) {
        const auto version = r.Value<uint64_t>();
        const auto index = r.Value<uint32_t>();
        const auto offset = r.Value<uint32_t>();
        if (!r.Ok()) return true;

        // Normal clients can't exceed this: at most kWindow requests per server tick
        const auto now = Clock::now();
        if (now - state.windowStart > std::chrono::seconds(1)) {
            state.windowStart = now;
            state.requestsInWindow = 0;
        }
        if (++state.requestsInWindow > 4000) {
            enet_peer_disconnect_later(peer, static_cast<uint32_t>(DisconnectReason::Misbehaving));
            m_Peers.erase(it);
            return true;
        }
        if (version != ShortVersion(m_Version) || index >= m_Data.size() || offset >= m_Data[index].size()) return true;

        const uint32_t length = std::min<uint32_t>(kChunkSize, static_cast<uint32_t>(m_Data[index].size()) - offset);
        Writer w(PacketType::ContentChunk);
        w.Value(version);
        w.Value(index);
        w.Value(offset);
        w.Raw(m_Data[index].data() + offset, length);
        w.Send(net, peer);
    }
    return true;
}

// ============================================================
// Client
// ============================================================
fs::path ContentClient::DefaultCacheDir()
{
#ifdef _WIN32
    if (const char* local = std::getenv("LOCALAPPDATA"); local && *local) return fs::path(local) / "ShawntyEngine" / "cache";
    return fs::temp_directory_path() / "shawnty-cache";
#else
    if (const char* dir = std::getenv("XDG_CACHE_HOME"); dir && *dir) return fs::path(dir) / "shawnty";
    if (const char* home = std::getenv("HOME"); home && *home) return fs::path(home) / ".cache" / "shawnty";
    return fs::temp_directory_path() / "shawnty-cache";
#endif
}

ContentClient::ContentClient(fs::path cacheDir) : m_CacheDir(std::move(cacheDir)) {}
ContentClient::~ContentClient() { RemoveProjectDir(); }

void ContentClient::RemoveProjectDir()
{
    std::error_code ec;
    if (!m_ProjectDir.empty()) fs::remove_all(m_ProjectDir, ec);
    m_ProjectDir.clear();
}

void ContentClient::OnConnected(NetworkService& net)
{
    OnDisconnected();
    std::array<char, 16> code{};
    std::memcpy(code.data(), m_JoinCode.data(), std::min(m_JoinCode.size(), code.size()));
    const uint8_t flags = m_IsGuest ? 1u : 0u;
    std::array<char, 24> nameBuf{};
    const std::string safeName = SanitizePlayerName(m_PlayerName);
    std::memcpy(nameBuf.data(), safeName.data(), std::min(safeName.size(), nameBuf.size()));

    Writer w(PacketType::JoinRequest);
    w.Value(kProtocol);
    w.Value(code);
    w.Value(flags);
    w.Value(nameBuf);
    w.Send(net, net.GetServerPeer());
}

void ContentClient::OnDisconnected()
{
    m_Ready = false;
    m_Files.clear();
    m_Missing.clear();
    m_Buffer.clear();
    m_Requested = m_Received = 0;
}

bool ContentClient::OnPacket(NetworkService& net, const void* data, size_t size)
{
    if (size < sizeof(PacketHeader)) return false;
    const PacketType type = static_cast<const PacketHeader*>(data)->type;
    const uint8_t* body = static_cast<const uint8_t*>(data) + sizeof(PacketHeader);
    if (type == PacketType::ContentManifest) OnManifest(net, body, size - sizeof(PacketHeader));
    else if (type == PacketType::ContentChunk) OnChunk(net, body, size - sizeof(PacketHeader));
    else return false;
    return true;
}

void ContentClient::Fail(NetworkService& net, const std::string& error)
{
    ENGINE_ERROR("%s", error.c_str());
    OnDisconnected();
    if (OnError) OnError(error);
    if (net.GetServerPeer()) enet_peer_disconnect_later(net.GetServerPeer(), 0);
}

bool ContentClient::HasBlob(const ContentFile& file) const
{
    std::error_code ec;
    const fs::path path = BlobPath(file.hash);
    if (!fs::is_regular_file(path, ec) || fs::file_size(path, ec) != file.size) return false;
    std::vector<uint8_t> bytes;
    return ReadFile(path, bytes) && Sha256(bytes.data(), bytes.size()) == file.hash;
}

void ContentClient::OnManifest(NetworkService& net, const uint8_t* data, size_t size)
{
    Reader r(data, size);
    const auto version = r.Value<Sha256Digest>();
    const auto count = r.Value<uint32_t>();
    if (!r.Ok() || count > kMaxFiles) return Fail(net, "Invalid content list from server");

    std::vector<ContentFile> files;
    std::set<std::string> seen;
    uint64_t total = 0;
    for (uint32_t i = 0; i < count; ++i) {
        ContentFile f;
        const auto length = r.Value<uint16_t>();
        if (const uint8_t* p = r.Raw(length)) f.path.assign(reinterpret_cast<const char*>(p), length);
        f.size = r.Value<uint32_t>();
        f.hash = r.Value<Sha256Digest>();
        total += f.size;
        if (!r.Ok() || !IsSafeContentPath(f.path) || f.size > kMaxFileSize || total > kMaxTotalSize
            || !seen.insert(f.path).second)
            return Fail(net, "Invalid content list from server");
        files.push_back(std::move(f));
    }
    if (HashFileList(files) != version) return Fail(net, "Invalid content list from server");

    OnDisconnected();
    m_Files = std::move(files);
    m_Version = version;
    m_Downloaded = 0;
    if (OnUpdating) OnUpdating();

    std::set<Sha256Digest> queued;
    for (uint32_t i = 0; i < m_Files.size(); ++i)
        if (!HasBlob(m_Files[i]) && queued.insert(m_Files[i].hash).second) m_Missing.push_back(i);
    m_TotalMissing = m_Missing.size();
    NextFile(net);
}

void ContentClient::NextFile(NetworkService& net)
{
    for (;;) {
        if (OnProgress) OnProgress(m_Downloaded, m_TotalMissing);
        if (m_Missing.empty()) {
            Finish();
            return;
        }
        const ContentFile& file = m_Files[m_Missing.back()];
        m_Buffer.assign(file.size, 0);
        m_Requested = m_Received = 0;
        if (file.size > 0) break;

        // Empty files need no request
        std::error_code ec;
        fs::create_directories(m_CacheDir / "blobs", ec);
        std::ofstream(BlobPath(file.hash), std::ios::binary);
        if (Sha256(nullptr, 0) != file.hash) return Fail(net, "Corrupt file from server: " + file.path);
        m_Missing.pop_back();
        ++m_Downloaded;
    }
    Pump(net);
}

void ContentClient::Pump(NetworkService& net)
{
    const uint32_t size = static_cast<uint32_t>(m_Buffer.size());
    while (m_Requested < size && m_Requested - m_Received < kWindow * kChunkSize) {
        Writer w(PacketType::ContentRequest);
        w.Value(ShortVersion(m_Version));
        w.Value(m_Missing.back());
        w.Value(m_Requested);
        w.Send(net, net.GetServerPeer());
        m_Requested += std::min(kChunkSize, size - m_Requested);
    }
}

void ContentClient::OnChunk(NetworkService& net, const uint8_t* data, size_t size)
{
    Reader r(data, size);
    const auto version = r.Value<uint64_t>();
    const auto index = r.Value<uint32_t>();
    const auto offset = r.Value<uint32_t>();
    if (!r.Ok()) return Fail(net, "Invalid data from server");
    if (m_Missing.empty() || version != ShortVersion(m_Version)) return; // left over from an older version

    // The channel is ordered, so chunks arrive exactly as requested
    const uint32_t remaining = static_cast<uint32_t>(m_Buffer.size()) - m_Received;
    const uint32_t expected = std::min(kChunkSize, remaining);
    if (index != m_Missing.back() || offset != m_Received || r.Left() != expected || m_Received >= m_Requested)
        return Fail(net, "Invalid data from server");
    std::memcpy(m_Buffer.data() + offset, r.Raw(expected), expected);
    m_Received += expected;

    if (m_Received < m_Buffer.size()) {
        Pump(net);
        return;
    }

    const ContentFile& file = m_Files[index];
    if (Sha256(m_Buffer.data(), m_Buffer.size()) != file.hash)
        return Fail(net, "Corrupt file from server: " + file.path);

    std::error_code ec;
    fs::create_directories(m_CacheDir / "blobs", ec);
    const fs::path temp = BlobPath(file.hash).string() + "." + std::to_string(CurrentPid());
    {
        std::ofstream out(temp, std::ios::binary);
        out.write(reinterpret_cast<const char*>(m_Buffer.data()), static_cast<std::streamsize>(m_Buffer.size()));
        out.close();
        if (!out) return Fail(net, "Could not write to the cache: " + temp.string());
    }
    fs::rename(temp, BlobPath(file.hash), ec);
    if (ec) return Fail(net, "Could not write to the cache: " + ec.message());

    m_Missing.pop_back();
    ++m_Downloaded;
    NextFile(net);
}

void ContentClient::Finish()
{
    // Each process and version has its own folder, so nothing in use is ever modified
    const fs::path previous = m_ProjectDir;
    const fs::path dir = m_CacheDir / "projects"
        / (ToHex(m_Version).substr(0, 16) + "-" + std::to_string(CurrentPid()) + "-" + std::to_string(++m_Generation));
    std::error_code ec;
    fs::remove_all(dir, ec);
    for (const char* sub : {"scenes", "textures", "spritesheets", "animations", "objects", "prefabs", "audio"})
        fs::create_directories(dir / sub, ec);
    for (const ContentFile& f : m_Files) {
        const fs::path target = dir / f.path;
        fs::copy_file(BlobPath(f.hash), target, fs::copy_options::overwrite_existing, ec);
        if (ec) {
            if (OnError) OnError("Could not write " + target.string());
            return;
        }
    }
    m_ProjectDir = dir;
    // Record per-game cache manifest so the launcher can display & delete individual cached games
    try {
        const fs::path gamesDir = m_CacheDir / "games";
        fs::create_directories(gamesDir, ec);
        const std::string keySource = !m_RoomAddress.empty() ? m_RoomAddress : ToHex(m_Version);
        const std::string gameId = ToHex(Sha256(keySource.data(), keySource.size())).substr(0, 16);
        std::set<std::string> uniqueHashes;
        for (const ContentFile& f : m_Files) uniqueHashes.insert(ToHex(f.hash));

        nlohmann::json meta;
        meta["id"] = gameId;
        meta["label"] = !m_RoomLabel.empty() ? m_RoomLabel : (!m_RoomAddress.empty() ? m_RoomAddress : ("Game " + ToHex(m_Version).substr(0, 8)));
        meta["address"] = m_RoomAddress;
        meta["version"] = ToHex(m_Version).substr(0, 16);
        meta["fileCount"] = m_Files.size();
        meta["lastPlayed"] = static_cast<int64_t>(std::time(nullptr));
        meta["hashes"] = std::vector<std::string>(uniqueHashes.begin(), uniqueHashes.end());

        std::ofstream mf(gamesDir / (gameId + ".json"));
        if (mf.is_open()) mf << meta.dump(2);
    } catch (...) {
    }
    PruneCache();
    if (OnContent) OnContent(dir.string());
    if (!previous.empty()) fs::remove_all(previous, ec);
}

std::string ContentClient::FormatBytes(uint64_t bytes)
{
    std::ostringstream oss;
    oss << std::fixed;
    if (bytes >= (1024ull * 1024ull * 1024ull)) {
        oss << std::setprecision(2) << (static_cast<double>(bytes) / (1024.0 * 1024.0 * 1024.0)) << " GB";
    } else if (bytes >= (1024ull * 1024ull)) {
        oss << std::setprecision(1) << (static_cast<double>(bytes) / (1024.0 * 1024.0)) << " MB";
    } else if (bytes >= 1024ull) {
        oss << std::setprecision(0) << (static_cast<double>(bytes) / 1024.0) << " KB";
    } else {
        oss << bytes << " B";
    }
    return oss.str();
}

CacheStats ContentClient::InspectCache(const fs::path& cacheDir)
{
    CacheStats stats;
    stats.cacheDir = cacheDir;

    std::unordered_map<std::string, uint64_t> blobSizes;
    std::error_code ec;
    for (fs::directory_iterator it(cacheDir / "blobs", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        if (!it->is_regular_file(e) || e) continue;
        const uint64_t sz = it->file_size(e);
        if (e) continue;
        blobSizes[it->path().filename().string()] = sz;
        stats.blobBytes += sz;
        stats.blobCount += 1;
    }
    stats.totalBytes = stats.blobBytes;

    // Count stale project working directories (from crashed processes)
    ec.clear();
    for (fs::directory_iterator it(cacheDir / "projects", ec), end; !ec && it != end; it.increment(ec)) {
        const std::string name = it->path().filename().string();
        const auto dash = name.find('-');
        const int pid = dash == std::string::npos ? 0 : std::atoi(name.c_str() + dash + 1);
        if (IsProcessDead(pid)) {
            stats.staleProjectDirs += 1;
        }
        std::error_code rec;
        for (fs::recursive_directory_iterator rit(it->path(), rec), rend; !rec && rit != rend; rit.increment(rec)) {
            std::error_code e;
            if (rit->is_regular_file(e) && !e) {
                const uint64_t sz = rit->file_size(e);
                if (!e) stats.totalBytes += sz;
            }
        }
    }

    // Load recorded cached games
    ec.clear();
    for (fs::directory_iterator it(cacheDir / "games", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        if (!it->is_regular_file(e) || e || it->path().extension() != ".json") continue;
        try {
            std::ifstream f(it->path());
            if (!f.is_open()) continue;
            auto j = nlohmann::json::parse(f);
            if (!j.is_object()) continue;
            CachedGameEntry entry;
            entry.id = j.value("id", it->path().stem().string());
            entry.label = j.value("label", entry.id);
            entry.address = j.value("address", "");
            entry.version = j.value("version", "");
            entry.fileCount = j.value("fileCount", static_cast<size_t>(0));
            entry.lastPlayed = j.value("lastPlayed", static_cast<int64_t>(0));
            if (j.contains("hashes") && j["hashes"].is_array()) {
                for (const auto& h : j["hashes"]) {
                    if (h.is_string()) {
                        const std::string hs = h.get<std::string>();
                        entry.hashes.push_back(hs);
                        auto bsIt = blobSizes.find(hs);
                        if (bsIt != blobSizes.end()) entry.totalBytes += bsIt->second;
                    }
                }
            }
            stats.games.push_back(std::move(entry));
        } catch (...) {
        }
    }

    std::sort(stats.games.begin(), stats.games.end(), [](const CachedGameEntry& a, const CachedGameEntry& b) {
        return a.lastPlayed > b.lastPlayed;
    });
    return stats;
}

uint64_t ContentClient::DeleteCachedGame(const std::string& gameId, const fs::path& cacheDir)
{
    if (gameId.empty() || gameId.find('/') != std::string::npos || gameId.find('\\') != std::string::npos || gameId.find("..") != std::string::npos)
        return 0;

    uint64_t freed = 0;
    std::vector<std::string> targetHashes;
    std::set<std::string> keepHashes;
    std::error_code ec;

    for (fs::directory_iterator it(cacheDir / "games", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        if (!it->is_regular_file(e) || e || it->path().extension() != ".json") continue;
        try {
            std::ifstream f(it->path());
            auto j = nlohmann::json::parse(f);
            const std::string id = j.value("id", it->path().stem().string());
            if (j.contains("hashes") && j["hashes"].is_array()) {
                for (const auto& h : j["hashes"]) {
                    if (!h.is_string()) continue;
                    if (id == gameId) targetHashes.push_back(h.get<std::string>());
                    else keepHashes.insert(h.get<std::string>());
                }
            }
        } catch (...) {
        }
    }

    // Remove the game manifest
    const fs::path manifestPath = cacheDir / "games" / (gameId + ".json");
    if (fs::exists(manifestPath, ec)) {
        const uint64_t msz = fs::file_size(manifestPath, ec);
        if (!ec) freed += msz;
        fs::remove(manifestPath, ec);
    }

    // Delete blobs not referenced by any other cached game
    for (const std::string& h : targetHashes) {
        if (keepHashes.count(h)) continue;
        const fs::path bp = cacheDir / "blobs" / h;
        std::error_code e;
        if (fs::is_regular_file(bp, e) && !e) {
            const uint64_t sz = fs::file_size(bp, e);
            if (!e && fs::remove(bp, e)) freed += sz;
        }
    }

    // Also clean any stale dead-PID project directories
    ec.clear();
    for (fs::directory_iterator it(cacheDir / "projects", ec), end; !ec && it != end; it.increment(ec)) {
        const std::string name = it->path().filename().string();
        const auto dash = name.find('-');
        const int pid = dash == std::string::npos ? 0 : std::atoi(name.c_str() + dash + 1);
        if (!IsProcessDead(pid)) continue;
        std::error_code rec;
        for (fs::recursive_directory_iterator rit(it->path(), rec), rend; !rec && rit != rend; rit.increment(rec)) {
            std::error_code e;
            if (rit->is_regular_file(e) && !e) {
                const uint64_t sz = rit->file_size(e);
                if (!e) freed += sz;
            }
        }
        fs::remove_all(it->path(), rec);
    }
    return freed;
}

uint64_t ContentClient::ClearAllCache(const fs::path& cacheDir)
{
    uint64_t freed = 0;
    std::error_code ec;

    for (fs::directory_iterator it(cacheDir / "blobs", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        if (it->is_regular_file(e) && !e) {
            const uint64_t sz = it->file_size(e);
            if (!e && fs::remove(it->path(), e)) freed += sz;
        }
    }
    ec.clear();
    for (fs::directory_iterator it(cacheDir / "games", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        if (it->is_regular_file(e) && !e) {
            const uint64_t sz = it->file_size(e);
            if (!e && fs::remove(it->path(), e)) freed += sz;
        }
    }
    ec.clear();
    for (fs::directory_iterator it(cacheDir / "projects", ec), end; !ec && it != end; it.increment(ec)) {
        const std::string name = it->path().filename().string();
        const auto dash = name.find('-');
        const int pid = dash == std::string::npos ? 0 : std::atoi(name.c_str() + dash + 1);
        if (!IsProcessDead(pid)) continue;
        std::error_code rec;
        for (fs::recursive_directory_iterator rit(it->path(), rec), rend; !rec && rit != rend; rit.increment(rec)) {
            std::error_code e;
            if (rit->is_regular_file(e) && !e) {
                const uint64_t sz = rit->file_size(e);
                if (!e) freed += sz;
            }
        }
        fs::remove_all(it->path(), rec);
    }
    return freed;
}

// Keeps the downloaded files under 512 MB, dropping the oldest.
void ContentClient::PruneCache() const
{
    // Project copies left behind by clients that crashed
    std::error_code dirError;
    for (fs::directory_iterator it(m_CacheDir / "projects", dirError), end; !dirError && it != end; it.increment(dirError)) {
        const std::string name = it->path().filename().string();
        const auto dash = name.find('-');
        const int pid = dash == std::string::npos ? 0 : std::atoi(name.c_str() + dash + 1);
        std::error_code e;
        if (IsProcessDead(pid)) fs::remove_all(it->path(), e);
    }

    std::set<std::string> inUse;
    for (const ContentFile& f : m_Files) inUse.insert(ToHex(f.hash));

    struct Blob { fs::file_time_type time; uintmax_t size; fs::path path; };
    std::vector<Blob> blobs;
    uintmax_t total = 0;
    std::error_code ec;
    for (fs::directory_iterator it(m_CacheDir / "blobs", ec), end; !ec && it != end; it.increment(ec)) {
        std::error_code e;
        const auto size = it->file_size(e);
        const auto time = it->last_write_time(e);
        if (e) continue;
        total += size;
        blobs.push_back({time, size, it->path()});
    }
    std::sort(blobs.begin(), blobs.end(), [](const Blob& a, const Blob& b) { return a.time < b.time; });
    for (const Blob& b : blobs) {
        if (total <= (512u << 20)) break;
        if (inUse.count(b.path.filename().string())) continue;
        fs::remove(b.path, ec);
        total -= b.size;
    }
}

void ContentClient::SendReady(NetworkService& net)
{
    m_Ready = true;
    Writer w(PacketType::ContentReady);
    w.Value(m_Version);
    w.Send(net, net.GetServerPeer());
}
