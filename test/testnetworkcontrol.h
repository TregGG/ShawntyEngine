#pragma once
#include "../services/networkcontrol.h"
#include <vector>
#include <memory>

class AssetManager;
class GameObject;
class TestPlayer;

class TestNetworkControl : public NetworkControl {
public:
    TestNetworkControl(AssetManager* assets);
    ~TestNetworkControl() override;
    void OnSceneChanged() override;
    void AddMockPlayer(ENetPeer* peer, EntityID entityId) {
        m_PeerToEntity[peer] = entityId;
    }

protected:
    EntityID OnSpawnPlayer(ENetPeer* peer, bool isLocal) override;
    void OnDestroyPlayer(EntityID entity) override;
    uint32_t OnGenerateInputMask(Input* input) override;
    void OnApplyInput(EntityID entity, uint32_t inputMask) override;

private:
    AssetManager* m_Assets = nullptr;
    std::vector<std::unique_ptr<GameObject>> m_ManagedObjects;
    std::unordered_map<EntityID, uint32_t> m_LastMasks;
    std::unordered_map<EntityID, bool> m_Frozen;
    std::unordered_map<EntityID, int> m_CoyoteTicks;
};
