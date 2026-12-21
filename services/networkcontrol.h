#pragma once

#include "service.h"
#include <string>
#include <map>
#include <cstdint>
#include <vector>
#include <functional>
#include <glm/vec2.hpp>
#include <enet/enet.h>
#include "../core/network_data.h"
#include "clientclock.h"
#include "../core/playerinput.h"
#include "replication.h"
#include "../services/base/entityregistry/entityregistry.h" // For EntityID

class NetworkService;
class ContentServer;
class ContentClient;
class Scene;
class Input;

class AssetManager;

class NetworkControl : public Service, private ReplicationClient::Sink {
public:
    NetworkControl();
    virtual ~NetworkControl() override;

    void Init() override;
    void Update(float dt) override;
    void Shutdown() override;
    
    // Core game loop ticks this
    virtual void Tick(float tickInterval);

    void SetNetworkService(NetworkService* netService);
    // With content sync, clients must hold the current project version before they play.
    void SetContentServer(ContentServer* content) { m_ContentServer = content; }
    void SetContentClient(ContentClient* content) { m_ContentClient = content; }

    // Players rejoining after a hot reload continue where they were.
    void RememberPlayerPositions();
    void ForgetPlayerPositions() { m_RememberedPositions.clear(); }

    void SetAssets(AssetManager* assets) { m_AssetManager = assets; }

    void BindScene(Scene* scene, Input* input) { m_Scene = scene; m_Input = input; }

    // Client/Host calls this when user types in console/UI
    virtual void ProcessCommandString(const std::string& command);

    // Remote interpolation data
    std::unordered_map<EntityID, glm::vec2> m_VelocityCorrections;
    virtual void OnPacketReceived(ENetPeer* peer, void* data, size_t size);
    
    // NetworkService calls this when a client disconnects
    virtual void OnClientDisconnected(ENetPeer* peer);
    
    uint32_t GetLocalPlayerID() const { return m_MyLocalPlayerID; }
    // Scripts read players' input through these
    const PlayerInput* FindPlayerInput(EntityID player) const;
    void EndScriptFrame();

    uint32_t GetServerTick() const { return m_ServerTick; }
    uint32_t GetClientTick() const { return m_Clock.GetTick(); }
    uint32_t GetClientLead() const { return m_Clock.GetLead(); }
    uint32_t GetRollbackCount() const { return m_RollbackCount; }
    static void SetPrintStats(bool enabled) { s_PrintStats = enabled; }

    std::function<void(const std::string&)> OnServerCommandReceived;
    std::function<void(const std::string&)> OnClientConnectedCallback;
    std::function<void(const std::string& id, const std::string& text, float x, float y, float scale, float r, float g, float b)> OnHudUpdateCallback;
    std::function<void(AudioEventAction action, const std::string& clip, float volume, float pitch, float x, float y, bool loop, bool spatial, float maxDistance)> OnAudioEventCallback;
    std::function<void(const ParticleBurstPacket& pkt)> OnParticleBurstCallback;
    std::function<void(const CameraEffectPacket& pkt)> OnCameraEffectCallback;
    std::function<void(bool enabled, float r, float g, float b, float intensity)> OnLightingUpdateCallback;
    std::function<void(const PredictedShotConfigPacket& pkt)> OnPredictedShotConfigCallback;
    std::function<void(UIUpdateAction action, const std::string& target, bool active, const std::string& text)> OnUIUpdateCallback;
    std::function<void(EntityID entity, const std::string& sprite, const glm::vec2& position, const glm::vec2& velocity)> OnProjectileSpawnCallback;
    void SetHud(const std::string& id, const std::string& text, float x, float y, float scale, float r, float g, float b, EntityID targetPlayer = 0);
    void ClearHud(const std::string& id, EntityID targetPlayer = 0);
    void PlayAudioEvent(AudioEventAction action, const std::string& clip, float volume, float pitch, float x, float y, bool loop, bool spatial, float maxDistance, EntityID targetPlayer = 0);
    void EmitParticleBurst(const ParticleBurstPacket& pkt, EntityID targetPlayer = 0);
    void SendCameraEffect(const CameraEffectPacket& pkt, EntityID targetPlayer = 0);
    void SendLightingUpdate(bool enabled, float r, float g, float b, float intensity, EntityID targetPlayer = 0);
    void SendPredictedShotConfig(const PredictedShotConfigPacket& pkt, EntityID targetPlayer = 0);
    void SendUIUpdate(UIUpdateAction action, const std::string& target, bool active, const std::string& text, EntityID targetPlayer = 0);
    void SendUIAction(const std::string& target);
    int GetPlayerPingMs(EntityID playerEntity) const;
    std::vector<EntityID> GetActivePlayerEntities() const;
    EntityID GetEntityForPeer(ENetPeer* peer) const {
        auto it = m_PeerToEntity.find(peer);
        return it != m_PeerToEntity.end() ? it->second : 0;
    }
    virtual void OnSceneChanged();
    void SpawnLocalPlayer();

protected:
    // Game-specific virtual callbacks
    virtual EntityID OnSpawnPlayer(ENetPeer* /*peer*/, bool /*isLocal*/) { return 0; }
    virtual void OnDestroyPlayer(EntityID /*entity*/) {}
    virtual uint32_t OnGenerateInputMask(Input* /*input*/) { return 0; }
    virtual void OnApplyInput(EntityID /*entity*/, uint32_t /*inputMask*/) {}
    
    // Default prediction logic
    virtual glm::vec2 ProjectPlayerState(EntityID entID, ENetPeer* peer, uint32_t startTick, int numTicks);

    NetworkService* m_NetService = nullptr;
    Scene* m_Scene = nullptr;
    Input* m_Input = nullptr;
    
    // Server state
    std::map<ENetPeer*, EntityID> m_PeerToEntity;
    std::map<ENetPeer*, std::map<uint32_t, uint32_t>> m_BufferedPeerInputs;
    std::map<ENetPeer*, uint32_t> m_LastExecutedInputs;
    uint32_t m_ServerTick = 0;
    ReplicationServer m_ReplicationServer;
    bool m_ReplicationStale = true;
    void EnsureReplicationScene();
    void SendToPlayers(const void* data, size_t size, enet_uint32 flags);
    std::vector<ENetPeer*> m_Receivers;
    inline static bool s_PrintStats = false;
    std::map<EntityID, PlayerInput> m_PlayerInputs;
    std::map<ENetPeer*, glm::vec2> m_Aims;
    std::map<EntityID, glm::vec2> m_LastSentOwnVel;
    std::map<EntityID, glm::vec2> m_LastSentOwnPos;
    uint32_t m_InputsUsed = 0;
    uint32_t m_InputsMissing = 0;
    ContentServer* m_ContentServer = nullptr;
    std::map<ENetPeer*, glm::vec2> m_RememberedPositions;
    struct HudItem {
        std::string text;
        float x = 24.0f;
        float y = 24.0f;
        float scale = 1.0f;
        float r = 1.0f;
        float g = 1.0f;
        float b = 1.0f;
    };
    struct GlobalMusicState {
        bool active = false;
        std::string clip;
        float volume = 0.65f;
        bool loop = true;
    };
    GlobalMusicState m_GlobalMusic;
    std::map<std::string, HudItem> m_GlobalHud;
    std::map<EntityID, std::map<std::string, HudItem>> m_PlayerHud;
    
    // Client state
    ContentClient* m_ContentClient = nullptr;
    bool m_InGame = false; // welcomed into the current scene
    AssetManager* m_AssetManager = nullptr;
    ReplicationClient m_Replication;
    uint16_t m_PendingEpoch = 0;
    uint32_t m_PendingSceneCount = 0;
    struct RemoteSample
    {
        uint32_t tick = 0;
        glm::vec2 position{0.0f};
        float rotation = 0.0f;
    };
    struct RemoteEntity
    {
        EntityID entity = 0;
        bool player = false;
        bool body = false;             // physics moves it
        glm::vec2 velocity{0.0f};      // otherwise this does
        uint8_t animCommand = 0;
        bool gravity = false;          // own player only: to restore after scripted movement
        std::deque<RemoteSample> samples; // authoritative server snapshots for remote-player interpolation
    };
    std::unordered_map<uint32_t, RemoteEntity> m_Remote; // by network ID
    double m_RemoteInterpTick = 0.0;
    uint32_t m_LatestServerSnapTick = 0;
    bool m_HasRemoteInterpTick = false;
    void BeginClientScene();
    bool OwnIsPredicted() const;
    void ApplyOwnController();
    bool OnNetKnows(uint32_t netId) override { return m_Remote.count(netId) > 0; }
    void OnNetSpawn(const NetSpawn& spawn, uint32_t tick) override;
    void OnNetDestroy(uint32_t netId) override;
    void OnNetMotion(uint32_t netId, const NetMotion& motion, uint32_t tick) override;
    void OnNetLook(uint32_t netId, const NetLook& look) override;
    void OnNetOwnPosition(const glm::vec2& position, uint32_t tick) override;
    void OnNetOwnState(const NetOwnState& state, uint32_t tick) override;
    uint32_t m_MyServerPlayerID = 0;
    EntityID m_MyLocalPlayerID = 0;
    ClientClock m_Clock;
    uint32_t m_RecentInputs[ClientInputPacket::kInputs] = {};
    uint32_t m_RollbackCount = 0;
    void RunClientTick(uint32_t inputMask, float tickInterval);
    void SyncClock(uint32_t serverTick);
    
    struct ClientState {
        glm::vec2 position;
        glm::vec2 velocity;
        float rotation = 0.0f;
    };
    std::map<uint32_t, ClientState> m_ClientStateHistory;
    std::map<uint32_t, uint32_t> m_ClientInputHistory;
    glm::vec2 AimPosition() const;
    
    // Helper to send packets
    void SendClientInput(const glm::vec2& aim);
};
