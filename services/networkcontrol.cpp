#include "networkcontrol.h"
#include "networkservice.h"
#include "contentsync.h"
#include "../core/projectpaths.h"
#include "../assets/assetmanager.h"
#include "../levels/scene.h"
#include "../levels/datadrivenscene.h"
#include "../core/input.h"
#include "../core/logger.h"
#include "../objects/components/components.h"
#include "../objects/components/rigidbodycomponent.h"
#include <algorithm>
#include <cstdio>
#include <cmath>
#include <cstring>
#include <iterator>

#define ENGINE_CLASS "NetworkControl"
#include "../core/enginedebug.h"

NetworkControl::NetworkControl() {}
NetworkControl::~NetworkControl() {}

void NetworkControl::Init() {
    ENGINE_LOG("NetworkControl Initialized");
}

void NetworkControl::SetNetworkService(NetworkService* netService) {
    m_NetService = netService;
    if (m_NetService) {
        m_NetService->SetPacketCallback([this](ENetPeer* peer, void* data, size_t size) {
            this->OnPacketReceived(peer, data, size);
        });
        m_NetService->OnClientDisconnected = [this](ENetPeer* peer) {
            this->OnClientDisconnected(peer);
            if (m_ContentServer) m_ContentServer->OnPeerDisconnected(peer);
        };
        m_NetService->OnClientConnected = [this](ENetPeer* peer) {
            if (m_ContentServer) m_ContentServer->OnPeerConnected(peer);
        };
    }
}

void NetworkControl::Update(float dt) {
    if (m_NetService && m_NetService->GetMode() == NetworkMode::Client && m_Scene) {
        // Advance smooth remote-player interpolation clock (~4 ticks / ~67ms behind estimated server tick)
        if (m_InGame && m_Clock.GetTick() > 0) {
            constexpr double kInterpDelayTicks = 4.0;
            const double estServerTick = static_cast<double>(m_Clock.GetTick()) - static_cast<double>(m_Clock.GetLead());
            const double targetTick = estServerTick - kInterpDelayTicks;
            if (!m_HasRemoteInterpTick) {
                m_RemoteInterpTick = targetTick;
                m_HasRemoteInterpTick = true;
            } else {
                m_RemoteInterpTick += static_cast<double>(dt) * 60.0;
                const double drift = targetTick - m_RemoteInterpTick;
                if (std::abs(drift) > 15.0) {
                    m_RemoteInterpTick = targetTick;
                } else if (std::abs(drift) > 0.25) {
                    // Gently slew clock to stay centered in the interpolation buffer without visibly speeding up players
                    m_RemoteInterpTick += drift * std::min(1.0, static_cast<double>(dt) * 3.0);
                }
            }
        }

        for (auto& [netId, remote] : m_Remote) {
            if (!m_Scene->registry.HasComponent<TransformComponent>(remote.entity)) continue;
            auto& trans = m_Scene->registry.GetComponent<TransformComponent>(remote.entity);
            // Tick-deterministic MoverComponent entities are positioned directly by UpdateMovers(tick)
            if (m_Scene->registry.HasComponent<MoverComponent>(remote.entity) &&
                m_Scene->registry.GetComponent<MoverComponent>(remote.entity).enabled) {
                continue;
            }

            // Remote players: pure snapshot interpolation between real server positions (exact 1.0x speed, 0 overshoot!)
            if (remote.player && remote.entity != m_MyLocalPlayerID) {
                if (remote.samples.empty()) continue;
                while (remote.samples.size() > 2 &&
                       static_cast<double>(remote.samples[1].tick) <= m_RemoteInterpTick) {
                    remote.samples.pop_front();
                }
                glm::vec2& position = trans.parentTransform ? trans.localPosition : trans.position;
                if (remote.samples.size() == 1 || m_RemoteInterpTick <= static_cast<double>(remote.samples[0].tick)) {
                    position = remote.samples[0].position;
                    trans.rotation = remote.samples[0].rotation;
                } else {
                    const RemoteSample& a = remote.samples[0];
                    const RemoteSample& b = remote.samples[1];
                    const double span = static_cast<double>(b.tick - a.tick);
                    const float t = (span > 0.0001)
                        ? static_cast<float>(std::clamp((m_RemoteInterpTick - static_cast<double>(a.tick)) / span, 0.0, 1.0))
                        : 1.0f;
                    if (glm::distance(a.position, b.position) > 3.0f) {
                        // Teleport / respawn: snap cleanly instead of sliding across the map
                        position = b.position;
                        trans.rotation = b.rotation;
                    } else {
                        position = glm::mix(a.position, b.position, t);
                        float dRot = b.rotation - a.rotation;
                        while (dRot > 3.14159265f) dRot -= 6.2831853f;
                        while (dRot < -3.14159265f) dRot += 6.2831853f;
                        trans.rotation = a.rotation + dRot * t;
                    }
                }
                continue;
            }

            glm::vec2& position = trans.parentTransform ? trans.localPosition : trans.position;
            if (!remote.body) position += remote.velocity * dt;

            auto it = m_VelocityCorrections.find(remote.entity);
            if (it != m_VelocityCorrections.end()) {
                // Apply the correction velocity to the physical position
                position += it->second * dt;

                // Decay the correction cleanly (matches OnNetMotion gain so integral == exact error)
                const float decay = 12.0f;
                it->second *= std::exp(-decay * dt);
                if (glm::length(it->second) < 0.01f) m_VelocityCorrections.erase(it);
            }
        }
    }
}

void NetworkControl::Tick(float tickInterval) {
    if (!m_NetService || !m_Scene) return;

    if (m_NetService->GetMode() == NetworkMode::Server) {
        m_ServerTick++;
        if (m_ContentServer) m_ContentServer->Update(*m_NetService);

        // 0. Advance tick-deterministic moving platforms & carry resting players BEFORE input/ground checks
        if (auto* ddScene = dynamic_cast<DataDrivenScene*>(m_Scene)) {
            ddScene->GetPhysics().UpdateMovers(m_ServerTick, true);
        }

        // 1. Process client inputs (SimulateServerTick logic)
        for (auto const& [peer, entID] : m_PeerToEntity) {
            uint32_t lastInput = m_LastExecutedInputs[peer];
            auto peerInputsIt = m_BufferedPeerInputs.find(peer);
            
            if (peerInputsIt != m_BufferedPeerInputs.end()) {
                auto inputIt = peerInputsIt->second.find(m_ServerTick);
                if (inputIt != peerInputsIt->second.end()) {
                    lastInput = inputIt->second;
                    m_LastExecutedInputs[peer] = lastInput;
                    ++m_InputsUsed;
                } else {
                    ++m_InputsMissing;
                }
            }
            
            PlayerInput& input = m_PlayerInputs[entID];
            input.Apply(lastInput);
            input.aim = m_Aims[peer];
            OnApplyInput(entID, lastInput);
            
            // Garbage collect old inputs
            if (peerInputsIt != m_BufferedPeerInputs.end()) {
                for (auto it = peerInputsIt->second.begin(); it != peerInputsIt->second.end(); ) {
                    if (it->first + 100 < m_ServerTick) {
                        it = peerInputsIt->second.erase(it);
                    } else {
                        ++it;
                    }
                }
            }
        }
        
        if (s_PrintStats && m_ServerTick % 120 == 0 && m_InputsUsed + m_InputsMissing > 0) {
            std::fprintf(stderr, "inputs used=%u missing=%u (%.1f%%)\n", m_InputsUsed, m_InputsMissing,
                         100.0 * m_InputsMissing / (m_InputsUsed + m_InputsMissing));
            m_InputsUsed = m_InputsMissing = 0;
        }

        // 1b. Step authoritative physics in exact 1-to-1 lockstep with this server tick
        // so NetOwnState and entity snapshots always reflect POST-PHYSICS state for m_ServerTick.
        if (auto* ddScene = dynamic_cast<DataDrivenScene*>(m_Scene)) {
            if (ddScene->IsExternalPhysicsStepping()) {
                ddScene->StepFixedTick(tickInterval);
            }
        }

        // 2. Broadcast TickSync
        if (m_ServerTick % 60 == 0) {
            PacketHeader tickHeader;
            tickHeader.type = PacketType::TickSync;
            tickHeader.tick = m_ServerTick;
            SendToPlayers(&tickHeader, sizeof(PacketHeader), ENET_PACKET_FLAG_RELIABLE);
        }

        // 3. Entity state & authoritative local-player state (position + velocity + rotation)
        EnsureReplicationScene();
        std::map<ENetPeer*, NetOwnState> own;
        for (auto const& [peer, entID] : m_PeerToEntity) {
            if (!m_Scene->registry.HasComponent<TransformComponent>(entID)) continue;
            NetOwnState st;
            const auto& tr = m_Scene->registry.GetComponent<TransformComponent>(entID);
            st.position = tr.position;
            st.rotation = tr.rotation;
            if (m_Scene->registry.HasComponent<RigidBodyComponent>(entID)) {
                st.velocity = m_Scene->registry.GetComponent<RigidBodyComponent>(entID).GetVelocity();
                st.hasVelocity = true;
            }
            const auto prevVelIt = m_LastSentOwnVel.find(entID);
            const auto prevPosIt = m_LastSentOwnPos.find(entID);
            if (prevVelIt != m_LastSentOwnVel.end() && glm::length(st.velocity - prevVelIt->second) > 4.0f) {
                st.urgent = true;
            }
            if (prevPosIt != m_LastSentOwnPos.end() && glm::distance(st.position, prevPosIt->second) > 1.5f) {
                st.urgent = true;
            }
            m_LastSentOwnVel[entID] = st.velocity;
            m_LastSentOwnPos[entID] = st.position;
            own[peer] = st;
        }
        m_ReplicationServer.Tick(*m_NetService, m_ServerTick, own);

    } else if (m_NetService->GetMode() == NetworkMode::Client) {
        if (m_ContentClient && !m_ContentClient->IsReady()) return; // still downloading

        const uint32_t inputMask = m_Input ? OnGenerateInputMask(m_Input) : 0;
        for (int i = m_Clock.TicksToRun(); i > 0; --i) RunClientTick(inputMask, tickInterval);
    }
}

void NetworkControl::RunClientTick(uint32_t inputMask, float tickInterval) {
    m_Clock.Advance();
    const uint32_t tick = m_Clock.GetTick();

    for (int i = ClientInputPacket::kInputs - 1; i > 0; --i) m_RecentInputs[i] = m_RecentInputs[i - 1];
    m_RecentInputs[0] = inputMask;
    SendClientInput(AimPosition());
    m_ClientInputHistory[tick] = inputMask;

    // Clean history
    for (auto it = m_ClientInputHistory.begin(); it != m_ClientInputHistory.end();) {
        if (it->first + 100 < tick) it = m_ClientInputHistory.erase(it);
        else ++it;
    }
    for (auto it = m_ClientStateHistory.begin(); it != m_ClientStateHistory.end();) {
        if (it->first + 100 < tick) it = m_ClientStateHistory.erase(it);
        else ++it;
    }

    // Advance tick-deterministic moving platforms & carry local player BEFORE input/ground checks (exact match with server!)
    auto* ddScene = dynamic_cast<DataDrivenScene*>(m_Scene);
    if (ddScene) {
        ddScene->GetPhysics().UpdateMovers(tick, true, m_MyLocalPlayerID);
    }

    // Apply input locally, then step physics in 1-to-1 lockstep, then record POST-PHYSICS state
    if (m_MyLocalPlayerID != 0) {
        OnApplyInput(m_MyLocalPlayerID, inputMask);
    }
    if (ddScene && ddScene->IsExternalPhysicsStepping()) {
        ddScene->StepFixedTick(tickInterval);
    }
    if (m_MyLocalPlayerID != 0) {
        if (m_Scene->registry.HasComponent<TransformComponent>(m_MyLocalPlayerID) && m_Scene->registry.HasComponent<RigidBodyComponent>(m_MyLocalPlayerID)) {
            auto& trans = m_Scene->registry.GetComponent<TransformComponent>(m_MyLocalPlayerID);
            auto& rb = m_Scene->registry.GetComponent<RigidBodyComponent>(m_MyLocalPlayerID);
            m_ClientStateHistory[tick] = { trans.position, rb.GetVelocity(), trans.rotation };
        }
    }
}

const PlayerInput* NetworkControl::FindPlayerInput(EntityID player) const {
    const auto it = m_PlayerInputs.find(player);
    return it == m_PlayerInputs.end() ? nullptr : &it->second;
}

void NetworkControl::EndScriptFrame() {
    for (auto& [player, input] : m_PlayerInputs) input.pressed = input.released = 0;
}

// The mouse position in the world, from the camera
glm::vec2 NetworkControl::AimPosition() const {
    if (!m_Input || !m_Scene || m_Scene->GetViewportWidth() <= 0 || m_Scene->GetViewportHeight() <= 0) return glm::vec2(0.0f);
    double x, y;
    m_Input->GetMousePosition(x, y);
    const Camera& camera = m_Scene->GetCamera();
    const glm::vec2 view = camera.GetViewSize();
    return camera.GetCameraPosition() + glm::vec2((static_cast<float>(x) / m_Scene->GetViewportWidth() - 0.5f) * view.x,
                                                  (0.5f - static_cast<float>(y) / m_Scene->GetViewportHeight()) * view.y);
}

void NetworkControl::SyncClock(uint32_t serverTick) {
    if (m_Clock.OnServerTick(serverTick, m_NetService->GetServerPeer())) {
        m_ClientStateHistory.clear();
        m_ClientInputHistory.clear();
        ENGINE_LOG("[Client] Clock resynchronized to tick %u.", m_Clock.GetTick());
    }
}

// Only players in the game: not people still joining, or without the join code
void NetworkControl::SendToPlayers(const void* data, size_t size, enet_uint32 flags) {
    m_Receivers.clear();
    for (auto const& [peer, entID] : m_PeerToEntity) m_Receivers.push_back(peer);
    m_NetService->Multicast(m_Receivers, 0, data, size, flags);
}

void NetworkControl::SendClientInput(const glm::vec2& aim) {
    if (!m_NetService) return;
    ClientInputPacket packet;
    packet.header.type = PacketType::ClientInput;
    packet.header.tick = m_Clock.GetTick();
    std::memcpy(packet.inputMasks, m_RecentInputs, sizeof(packet.inputMasks));
    packet.aimX = aim.x;
    packet.aimY = aim.y;
    packet.epoch = m_Replication.GetEpoch();
    packet.ackSeq = m_Replication.GetAckSeq();
    packet.ackBits = m_Replication.GetAckBits();
    m_NetService->SendPacket(m_NetService->GetServerPeer(), 0, &packet, sizeof(packet), 0);
}

glm::vec2 NetworkControl::ProjectPlayerState(EntityID entID, ENetPeer* peer, uint32_t startTick, int numTicks) {
    if (!m_Scene || !m_Scene->registry.HasComponent<TransformComponent>(entID) || !m_Scene->registry.HasComponent<RigidBodyComponent>(entID)) {
        return glm::vec2(0.0f);
    }
    glm::vec2 pos = m_Scene->registry.GetComponent<TransformComponent>(entID).position;
    glm::vec2 vel = m_Scene->registry.GetComponent<RigidBodyComponent>(entID).GetVelocity();
    
    // Default projection doesn't know input application rules precisely unless overridden,
    // but a child could override this.
    return pos + vel * (numTicks / 60.0f);
}

void NetworkControl::Shutdown() {}

void NetworkControl::ProcessCommandString(const std::string& command) {}

void NetworkControl::SetHud(const std::string& id, const std::string& text, float x, float y, float scale, float r, float g, float b, EntityID targetPlayer) {
    if (id.empty()) return;
    const std::string safeId = id.substr(0, sizeof(HudUpdatePacket::id) - 1);
    const std::string safeText = text.substr(0, sizeof(HudUpdatePacket::text) - 1);
    const float clampedScale = std::clamp(scale, 0.25f, 8.0f);
    const float cr = std::clamp(r, 0.0f, 1.0f);
    const float cg = std::clamp(g, 0.0f, 1.0f);
    const float cb = std::clamp(b, 0.0f, 1.0f);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        HudUpdatePacket pkt;
        std::memset(&pkt, 0, sizeof(pkt));
        pkt.header.type = PacketType::HudUpdate;
        pkt.header.tick = m_ServerTick;
        std::strncpy(pkt.id, safeId.c_str(), sizeof(pkt.id) - 1);
        std::strncpy(pkt.text, safeText.c_str(), sizeof(pkt.text) - 1);
        pkt.x = x;
        pkt.y = y;
        pkt.scale = clampedScale;
        pkt.r = cr;
        pkt.g = cg;
        pkt.b = cb;

        if (targetPlayer == 0) {
            if (safeText.empty()) m_GlobalHud.erase(safeId);
            else m_GlobalHud[safeId] = {safeText, x, y, clampedScale, cr, cg, cb};
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            if (safeText.empty()) {
                auto it = m_PlayerHud.find(targetPlayer);
                if (it != m_PlayerHud.end()) it->second.erase(safeId);
            } else {
                m_PlayerHud[targetPlayer][safeId] = {safeText, x, y, clampedScale, cr, cg, cb};
            }
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnHudUpdateCallback) OnHudUpdateCallback(safeId, safeText, x, y, clampedScale, cr, cg, cb);
    }
}

void NetworkControl::ClearHud(const std::string& id, EntityID targetPlayer) {
    SetHud(id, "", 0.0f, 0.0f, 1.0f, 1.0f, 1.0f, 1.0f, targetPlayer);
}

void NetworkControl::PlayAudioEvent(AudioEventAction action, const std::string& clip,
                                    float volume, float pitch, float x, float y,
                                    bool loop, bool spatial, float maxDistance,
                                    EntityID targetPlayer) {
    const std::string safeClip = clip.substr(0, sizeof(AudioEventPacket::clip) - 1);
    const float clampedVol = std::clamp(volume, 0.0f, 2.0f);
    const float clampedPitch = std::clamp(pitch, 0.25f, 4.0f);
    const float clampedDist = std::clamp(maxDistance, 1.0f, 200.0f);
    const uint8_t flags = (loop ? AudioEventPacket::kFlagLoop : 0) |
                          (spatial ? AudioEventPacket::kFlagSpatial : 0);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        AudioEventPacket pkt;
        std::memset(&pkt, 0, sizeof(pkt));
        pkt.header.type = PacketType::AudioEvent;
        pkt.header.tick = m_ServerTick;
        pkt.action = static_cast<uint8_t>(action);
        pkt.flags = flags;
        std::strncpy(pkt.clip, safeClip.c_str(), sizeof(pkt.clip) - 1);
        pkt.volume = clampedVol;
        pkt.pitch = clampedPitch;
        pkt.x = std::isfinite(x) ? x : 0.0f;
        pkt.y = std::isfinite(y) ? y : 0.0f;
        pkt.maxDistance = clampedDist;

        if (targetPlayer == 0) {
            if (action == AudioEventAction::PlayMusic) {
                m_GlobalMusic = {true, safeClip, clampedVol, loop};
            } else if (action == AudioEventAction::StopMusic) {
                m_GlobalMusic.active = false;
                m_GlobalMusic.clip.clear();
            }
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnAudioEventCallback) {
            OnAudioEventCallback(action, safeClip, clampedVol, clampedPitch, x, y, loop, spatial, clampedDist);
        }
    }
}

void NetworkControl::EmitParticleBurst(const ParticleBurstPacket& rawPkt, EntityID targetPlayer) {
    ParticleBurstPacket pkt = rawPkt;
    pkt.header.type = PacketType::ParticleBurst;
    pkt.header.tick = m_ServerTick;
    pkt.count = static_cast<uint16_t>(std::clamp<int>(pkt.count, 1, 256));
    pkt.shape = std::min<uint8_t>(pkt.shape, 2);
    if (!std::isfinite(pkt.x)) pkt.x = 0.0f;
    if (!std::isfinite(pkt.y)) pkt.y = 0.0f;
    pkt.speed = std::clamp(std::isfinite(pkt.speed) ? pkt.speed : 3.5f, 0.0f, 80.0f);
    pkt.angleDeg = std::isfinite(pkt.angleDeg) ? pkt.angleDeg : 90.0f;
    pkt.spreadDeg = std::clamp(std::isfinite(pkt.spreadDeg) ? pkt.spreadDeg : 360.0f, 0.0f, 360.0f);
    pkt.gravity = std::clamp(std::isfinite(pkt.gravity) ? pkt.gravity : -6.0f, -60.0f, 60.0f);
    pkt.sizeStart = std::clamp(std::isfinite(pkt.sizeStart) ? pkt.sizeStart : 0.22f, 0.01f, 8.0f);
    pkt.sizeEnd = std::clamp(std::isfinite(pkt.sizeEnd) ? pkt.sizeEnd : 0.03f, 0.0f, 8.0f);
    pkt.lifetime = std::clamp(std::isfinite(pkt.lifetime) ? pkt.lifetime : 0.45f, 0.05f, 10.0f);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        if (targetPlayer == 0) {
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnParticleBurstCallback) OnParticleBurstCallback(pkt);
    }
}

void NetworkControl::SendCameraEffect(const CameraEffectPacket& rawPkt, EntityID targetPlayer) {
    CameraEffectPacket pkt = rawPkt;
    pkt.header.type = PacketType::CameraEffect;
    pkt.header.tick = m_ServerTick;
    if (pkt.action > static_cast<uint8_t>(CameraEffectAction::Reset)) return;
    if (!std::isfinite(pkt.p0)) pkt.p0 = 0.0f;
    if (!std::isfinite(pkt.p1)) pkt.p1 = 0.0f;
    if (!std::isfinite(pkt.p2)) pkt.p2 = 0.0f;
    if (!std::isfinite(pkt.p3)) pkt.p3 = 0.0f;

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        if (targetPlayer == 0) {
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnCameraEffectCallback) OnCameraEffectCallback(pkt);
    }
}

void NetworkControl::SendLightingUpdate(bool enabled, float r, float g, float b, float intensity, EntityID targetPlayer) {
    LightingUpdatePacket pkt{};
    pkt.header.type = PacketType::LightingUpdate;
    pkt.header.tick = m_ServerTick;
    pkt.flags = enabled ? LightingUpdatePacket::kFlagEnabled : 0;
    pkt.r = std::clamp(std::isfinite(r) ? r : 0.28f, 0.0f, 1.0f);
    pkt.g = std::clamp(std::isfinite(g) ? g : 0.32f, 0.0f, 1.0f);
    pkt.b = std::clamp(std::isfinite(b) ? b : 0.44f, 0.0f, 1.0f);
    pkt.intensity = std::clamp(std::isfinite(intensity) ? intensity : 0.4f, 0.0f, 1.0f);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        if (targetPlayer == 0) {
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnLightingUpdateCallback) OnLightingUpdateCallback(enabled, pkt.r, pkt.g, pkt.b, pkt.intensity);
    }
}

void NetworkControl::SendPredictedShotConfig(const PredictedShotConfigPacket& rawPkt, EntityID targetPlayer) {
    PredictedShotConfigPacket pkt = rawPkt;
    pkt.header.type = PacketType::PredictedShotConfig;
    pkt.header.tick = m_ServerTick;
    pkt.sprite[sizeof(pkt.sprite) - 1] = '\0';
    pkt.speed = std::clamp(std::isfinite(pkt.speed) ? pkt.speed : 14.0f, 0.5f, 80.0f);
    pkt.size = std::clamp(std::isfinite(pkt.size) ? pkt.size : 0.6f, 0.1f, 8.0f);
    pkt.lifetime = std::clamp(std::isfinite(pkt.lifetime) ? pkt.lifetime : 0.18f, 0.04f, 1.5f);
    pkt.cooldown = std::clamp(std::isfinite(pkt.cooldown) ? pkt.cooldown : 0.25f, 0.0f, 15.0f);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        if (targetPlayer == 0) {
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnPredictedShotConfigCallback) OnPredictedShotConfigCallback(pkt);
    }
}

void NetworkControl::SendUIUpdate(UIUpdateAction action, const std::string& target, bool active, const std::string& text, EntityID targetPlayer) {
    if (target.empty()) return;
    const std::string safeTarget = target.substr(0, sizeof(UIUpdatePacket::target) - 1);
    const std::string safeText = text.substr(0, sizeof(UIUpdatePacket::text) - 1);

    if (m_NetService && m_NetService->GetMode() == NetworkMode::Server) {
        UIUpdatePacket pkt;
        std::memset(&pkt, 0, sizeof(pkt));
        pkt.header.type = PacketType::UIUpdate;
        pkt.header.tick = m_ServerTick;
        pkt.action = static_cast<uint8_t>(action);
        pkt.flags = active ? UIUpdatePacket::kFlagActive : 0;
        std::strncpy(pkt.target, safeTarget.c_str(), sizeof(pkt.target) - 1);
        std::strncpy(pkt.text, safeText.c_str(), sizeof(pkt.text) - 1);

        if (targetPlayer == 0) {
            SendToPlayers(&pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        } else {
            for (const auto& [peer, entID] : m_PeerToEntity) {
                if (entID == targetPlayer) {
                    m_NetService->SendPacket(peer, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
                    break;
                }
            }
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (OnUIUpdateCallback) OnUIUpdateCallback(action, safeTarget, active, safeText);
    }
}

void NetworkControl::SendUIAction(const std::string& target) {
    if (target.empty()) return;
    const std::string safeTarget = target.substr(0, sizeof(UIActionPacket::target) - 1);
    if (m_NetService && m_NetService->GetMode() == NetworkMode::Client) {
        UIActionPacket pkt;
        std::memset(&pkt, 0, sizeof(pkt));
        pkt.header.type = PacketType::UIAction;
        pkt.header.tick = GetClientTick();
        std::strncpy(pkt.target, safeTarget.c_str(), sizeof(pkt.target) - 1);
        if (ENetPeer* srv = m_NetService->GetServerPeer()) {
            m_NetService->SendPacket(srv, 0, &pkt, sizeof(pkt), ENET_PACKET_FLAG_RELIABLE);
        }
    } else if (!m_NetService || m_NetService->GetMode() == NetworkMode::Offline) {
        if (auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene)) {
            scene->NotifyUIAction(m_MyLocalPlayerID, safeTarget);
        }
    }
}

int NetworkControl::GetPlayerPingMs(EntityID playerEntity) const {
    if (!m_NetService || m_NetService->GetMode() != NetworkMode::Server || playerEntity == 0) return 0;
    for (const auto& [peer, entID] : m_PeerToEntity) {
        if (entID == playerEntity && peer) {
            return static_cast<int>(peer->roundTripTime);
        }
    }
    return 0;
}

void NetworkControl::OnPacketReceived(ENetPeer* peer, void* data, size_t size) {
    if (!m_NetService || !data || size < sizeof(PacketHeader)) return;
    PacketHeader header;
    std::memcpy(&header, data, sizeof(header));

    if (m_NetService->GetMode() == NetworkMode::Server && m_ContentServer) {
        if (m_ContentServer->OnPacket(*m_NetService, peer, data, size)) return;
        if (!m_ContentServer->IsReady(peer)) return; // not joined, or still on an older version
    } else if (m_NetService->GetMode() == NetworkMode::Client && m_ContentClient) {
        if (m_ContentClient->OnPacket(*m_NetService, data, size)) return;
        if (!m_ContentClient->IsReady()) return;
    }

    if (m_NetService->GetMode() == NetworkMode::Server) {
        if (header.type == PacketType::ClientInput && size >= sizeof(ClientInputPacket)) {
            if (m_PeerToEntity.find(peer) == m_PeerToEntity.end()) {
                EnsureReplicationScene();
                EntityID pID = OnSpawnPlayer(peer, false);
                m_PeerToEntity[peer] = pID;

                const auto remembered = m_RememberedPositions.find(peer);
                if (remembered != m_RememberedPositions.end()) {
                    if (m_Scene && m_Scene->registry.HasComponent<TransformComponent>(pID))
                        m_Scene->registry.GetComponent<TransformComponent>(pID).position = remembered->second;
                    m_RememberedPositions.erase(remembered);
                }

                ConnectPacket welcomePacket;
                std::memset(&welcomePacket, 0, sizeof(welcomePacket));
                welcomePacket.header.type = PacketType::Connect;
                welcomePacket.header.tick = m_ServerTick;
                welcomePacket.clientEntityID = m_ReplicationServer.RegisterPlayer(*m_NetService, pID, m_ServerTick);
                welcomePacket.sceneEntityCount = m_ReplicationServer.GetSceneEntityCount();
                welcomePacket.epoch = m_ReplicationServer.GetEpoch();
                
                std::string scenePath = "";
                if (m_Scene && dynamic_cast<DataDrivenScene*>(m_Scene)) {
                    scenePath = ProjectPaths::MakeRelative(dynamic_cast<DataDrivenScene*>(m_Scene)->GetSceneFilePath());
                }
                strncpy(welcomePacket.sceneName, scenePath.c_str(), sizeof(welcomePacket.sceneName) - 1);
                welcomePacket.sceneName[sizeof(welcomePacket.sceneName) - 1] = '\0';
                
                m_NetService->SendPacket(peer, 0, &welcomePacket, sizeof(welcomePacket), ENET_PACKET_FLAG_RELIABLE);
                m_ReplicationServer.AddPeer(*m_NetService, peer, pID, m_ServerTick);
                for (const auto& [hudId, item] : m_GlobalHud) {
                    HudUpdatePacket hudPkt;
                    std::memset(&hudPkt, 0, sizeof(hudPkt));
                    hudPkt.header.type = PacketType::HudUpdate;
                    hudPkt.header.tick = m_ServerTick;
                    std::strncpy(hudPkt.id, hudId.c_str(), sizeof(hudPkt.id) - 1);
                    std::strncpy(hudPkt.text, item.text.c_str(), sizeof(hudPkt.text) - 1);
                    hudPkt.x = item.x;
                    hudPkt.y = item.y;
                    hudPkt.scale = item.scale;
                    hudPkt.r = item.r;
                    hudPkt.g = item.g;
                    hudPkt.b = item.b;
                    m_NetService->SendPacket(peer, 0, &hudPkt, sizeof(hudPkt), ENET_PACKET_FLAG_RELIABLE);
                }
                if (m_GlobalMusic.active && !m_GlobalMusic.clip.empty()) {
                    AudioEventPacket musicPkt;
                    std::memset(&musicPkt, 0, sizeof(musicPkt));
                    musicPkt.header.type = PacketType::AudioEvent;
                    musicPkt.header.tick = m_ServerTick;
                    musicPkt.action = static_cast<uint8_t>(AudioEventAction::PlayMusic);
                    musicPkt.flags = m_GlobalMusic.loop ? AudioEventPacket::kFlagLoop : 0;
                    std::strncpy(musicPkt.clip, m_GlobalMusic.clip.c_str(), sizeof(musicPkt.clip) - 1);
                    musicPkt.volume = m_GlobalMusic.volume;
                    musicPkt.pitch = 1.0f;
                    musicPkt.maxDistance = 24.0f;
                    m_NetService->SendPacket(peer, 0, &musicPkt, sizeof(musicPkt), ENET_PACKET_FLAG_RELIABLE);
                }
                if (auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene)) scene->NotifyPlayer(pID, true);
            }
            
            ClientInputPacket inputPacket;
            std::memcpy(&inputPacket, data, sizeof(inputPacket));
            const float aimX = inputPacket.aimX;
            const float aimY = inputPacket.aimY;
            if (std::isfinite(aimX) && std::isfinite(aimY)) {
                m_Aims[peer] = {
                    std::clamp(aimX, -1e5f, 1e5f),
                    std::clamp(aimY, -1e5f, 1e5f),
                };
            }
            m_ReplicationServer.OnAck(peer, inputPacket.epoch, inputPacket.ackSeq, inputPacket.ackBits);
            uint32_t targetTick = inputPacket.header.tick;
            auto& buffered = m_BufferedPeerInputs[peer];
            for (int i = 0; i < ClientInputPacket::kInputs; ++i) {
                const uint32_t tick = targetTick - static_cast<uint32_t>(i);
                // Too late to use, or further ahead than any real connection needs
                if (tick <= m_ServerTick || tick > m_ServerTick + 240) continue;
                const uint32_t mask = inputPacket.inputMasks[i];
                buffered.emplace(tick, mask); // the first copy to arrive counts
            }
        } else if (header.type == PacketType::UIAction && size >= sizeof(UIActionPacket)) {
            const auto it = m_PeerToEntity.find(peer);
            if (it != m_PeerToEntity.end()) {
                UIActionPacket uiPkt;
                std::memcpy(&uiPkt, data, sizeof(UIActionPacket));
                uiPkt.target[sizeof(uiPkt.target) - 1] = '\0';
                if (auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene)) {
                    scene->NotifyUIAction(it->second, uiPkt.target);
                }
            }
        }
    } else if (m_NetService->GetMode() == NetworkMode::Client) {
        if (header.type == PacketType::Connect && size >= sizeof(ConnectPacket)) {
            ConnectPacket connectPacket;
            std::memcpy(&connectPacket, data, sizeof(connectPacket));
            
            // Clean up old state completely, because this is a fresh connection or scene transition
            m_ServerTick = 0;
            m_MyLocalPlayerID = 0;
            m_PeerToEntity.clear();
            m_Remote.clear();
            m_BufferedPeerInputs.clear();
            m_LastExecutedInputs.clear();
            m_ClientStateHistory.clear();
            m_ClientInputHistory.clear();

            m_MyServerPlayerID = connectPacket.clientEntityID;
            m_PendingEpoch = connectPacket.epoch;
            m_PendingSceneCount = connectPacket.sceneEntityCount;
            
            uint32_t serverTick = connectPacket.header.tick;
            m_Clock.Start(serverTick, m_NetService->GetServerPeer());
            std::fill(std::begin(m_RecentInputs), std::end(m_RecentInputs), 0);

            connectPacket.sceneName[sizeof(connectPacket.sceneName) - 1] = '\0';
            std::string sceneName(connectPacket.sceneName);
            if (OnClientConnectedCallback) {
                OnClientConnectedCallback(sceneName);
            } else {
                SpawnLocalPlayer();
            }
        } else if (header.type == PacketType::ServerCommand && size >= sizeof(ServerCommandPacket)) {
            ServerCommandPacket cmdPacket;
            std::memcpy(&cmdPacket, data, sizeof(cmdPacket));
            cmdPacket.command[sizeof(cmdPacket.command) - 1] = '\0';
            if (OnServerCommandReceived) {
                OnServerCommandReceived(cmdPacket.command);
            }
        } else if (header.type == PacketType::HudUpdate && size >= sizeof(HudUpdatePacket)) {
            HudUpdatePacket hudPkt;
            std::memcpy(&hudPkt, data, sizeof(hudPkt));
            hudPkt.id[sizeof(hudPkt.id) - 1] = '\0';
            hudPkt.text[sizeof(hudPkt.text) - 1] = '\0';
            if (std::isfinite(hudPkt.x) && std::isfinite(hudPkt.y) && std::isfinite(hudPkt.scale) &&
                std::isfinite(hudPkt.r) && std::isfinite(hudPkt.g) && std::isfinite(hudPkt.b)) {
                if (OnHudUpdateCallback) {
                    OnHudUpdateCallback(hudPkt.id, hudPkt.text, hudPkt.x, hudPkt.y, hudPkt.scale, hudPkt.r, hudPkt.g, hudPkt.b);
                }
            }
        } else if (header.type == PacketType::AudioEvent && size >= sizeof(AudioEventPacket)) {
            AudioEventPacket audioPkt;
            std::memcpy(&audioPkt, data, sizeof(audioPkt));
            audioPkt.clip[sizeof(audioPkt.clip) - 1] = '\0';
            if (std::isfinite(audioPkt.volume) && std::isfinite(audioPkt.pitch) &&
                std::isfinite(audioPkt.x) && std::isfinite(audioPkt.y) &&
                std::isfinite(audioPkt.maxDistance) && audioPkt.action <= 2) {
                if (OnAudioEventCallback) {
                    OnAudioEventCallback(
                        static_cast<AudioEventAction>(audioPkt.action),
                        audioPkt.clip,
                        audioPkt.volume,
                        audioPkt.pitch,
                        audioPkt.x,
                        audioPkt.y,
                        (audioPkt.flags & AudioEventPacket::kFlagLoop) != 0,
                        (audioPkt.flags & AudioEventPacket::kFlagSpatial) != 0,
                        audioPkt.maxDistance);
                }
            }
        } else if (header.type == PacketType::ParticleBurst && size >= sizeof(ParticleBurstPacket)) {
            ParticleBurstPacket pPkt;
            std::memcpy(&pPkt, data, sizeof(ParticleBurstPacket));
            if (std::isfinite(pPkt.x) && std::isfinite(pPkt.y) &&
                std::isfinite(pPkt.speed) && std::isfinite(pPkt.angleDeg) &&
                std::isfinite(pPkt.spreadDeg) && std::isfinite(pPkt.gravity) &&
                std::isfinite(pPkt.sizeStart) && std::isfinite(pPkt.sizeEnd) &&
                std::isfinite(pPkt.lifetime) && pPkt.shape <= 2) {
                if (OnParticleBurstCallback) {
                    OnParticleBurstCallback(pPkt);
                }
            }
        } else if (header.type == PacketType::CameraEffect && size >= sizeof(CameraEffectPacket)) {
            CameraEffectPacket cPkt;
            std::memcpy(&cPkt, data, sizeof(CameraEffectPacket));
            if (cPkt.action <= static_cast<uint8_t>(CameraEffectAction::Reset) &&
                std::isfinite(cPkt.p0) && std::isfinite(cPkt.p1) &&
                std::isfinite(cPkt.p2) && std::isfinite(cPkt.p3)) {
                if (OnCameraEffectCallback) {
                    OnCameraEffectCallback(cPkt);
                }
            }
        } else if (header.type == PacketType::LightingUpdate && size >= sizeof(LightingUpdatePacket)) {
            LightingUpdatePacket lPkt;
            std::memcpy(&lPkt, data, sizeof(LightingUpdatePacket));
            if (std::isfinite(lPkt.r) && std::isfinite(lPkt.g) &&
                std::isfinite(lPkt.b) && std::isfinite(lPkt.intensity)) {
                if (OnLightingUpdateCallback) {
                    OnLightingUpdateCallback(
                        (lPkt.flags & LightingUpdatePacket::kFlagEnabled) != 0,
                        std::clamp(lPkt.r, 0.0f, 1.0f),
                        std::clamp(lPkt.g, 0.0f, 1.0f),
                        std::clamp(lPkt.b, 0.0f, 1.0f),
                        std::clamp(lPkt.intensity, 0.0f, 1.0f));
                }
            }
        } else if (header.type == PacketType::PredictedShotConfig && size >= sizeof(PredictedShotConfigPacket)) {
            PredictedShotConfigPacket sPkt;
            std::memcpy(&sPkt, data, sizeof(PredictedShotConfigPacket));
            sPkt.sprite[sizeof(sPkt.sprite) - 1] = '\0';
            if (std::isfinite(sPkt.speed) && std::isfinite(sPkt.size) &&
                std::isfinite(sPkt.lifetime) && std::isfinite(sPkt.cooldown)) {
                if (OnPredictedShotConfigCallback) {
                    OnPredictedShotConfigCallback(sPkt);
                }
            }
        } else if (header.type == PacketType::UIUpdate && size >= sizeof(UIUpdatePacket)) {
            UIUpdatePacket uPkt;
            std::memcpy(&uPkt, data, sizeof(UIUpdatePacket));
            uPkt.target[sizeof(uPkt.target) - 1] = '\0';
            uPkt.text[sizeof(uPkt.text) - 1] = '\0';
            if (uPkt.action <= static_cast<uint8_t>(UIUpdateAction::SetText) && OnUIUpdateCallback) {
                OnUIUpdateCallback(
                    static_cast<UIUpdateAction>(uPkt.action),
                    uPkt.target,
                    (uPkt.flags & UIUpdatePacket::kFlagActive) != 0,
                    uPkt.text);
            }
        } else if (header.type == PacketType::TickSync) {
            SyncClock(header.tick);
        } else if (m_InGame && m_Scene && m_Replication.OnPacket(data, size, *this)) {
            if (header.type == PacketType::NetSnapshot) SyncClock(header.tick);
        }
    }
}

// ============================================================
// Entities
// ============================================================
void NetworkControl::EnsureReplicationScene() {
    auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene);
    if (!m_ReplicationStale || !scene) return;
    m_ReplicationStale = false;
    m_ReplicationServer.BeginScene(scene->registry, scene->GetSceneEntities(), scene->GetSceneBaseline());
}

// The scene was just loaded and the local player created. From here on the server moves everything else.
void NetworkControl::BeginClientScene() {
    m_Remote.clear();
    m_VelocityCorrections.clear();
    m_Replication.Reset(m_PendingEpoch);

    if (auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene)) {
        const auto& entities = scene->GetSceneEntities();
        if (entities.size() != m_PendingSceneCount) {
            ENGINE_ERROR("The scene has %zu entities, the server has %u", entities.size(), m_PendingSceneCount);
            return;
        }
        for (uint32_t i = 0; i < entities.size(); ++i) {
            RemoteEntity remote;
            remote.entity = entities[i];
            if (scene->registry.HasComponent<RigidBodyComponent>(entities[i])) {
                auto& rb = scene->registry.GetComponent<RigidBodyComponent>(entities[i]);
                // Only bodies with a collider are moved by the physics system
                if (rb.GetType() != BodyType::Static && scene->registry.HasComponent<ColliderComponent>(entities[i])) {
                    remote.body = true;
                    rb.SetType(BodyType::Kinematic);
                    rb.SetUseGravity(false);
                    rb.SetDrag(0.0f);
                }
            }
            if (scene->registry.HasComponent<AnimatorComponent>(entities[i]))
                remote.animCommand = scene->registry.GetComponent<AnimatorComponent>(entities[i]).GetCommandCount();
            m_Remote[i + 1] = remote;
        }
    }
    RemoteEntity self;
    self.entity = m_MyLocalPlayerID;
    self.player = self.body = true;
    m_Remote[m_MyServerPlayerID] = self;
    ApplyOwnController();
}

void NetworkControl::OnNetSpawn(const NetSpawn& spawn, uint32_t tick) {
    if (!m_Scene || m_Remote.find(spawn.netId) != m_Remote.end()) return;
    RemoteEntity remote;
    auto& registry = m_Scene->registry;
    const NetLook& look = spawn.state.look;

    if (spawn.kind == NetSpawn::kPlayer) {
        remote.entity = OnSpawnPlayer(nullptr, false);
        remote.player = true;
        remote.body = true;
        if (remote.entity == 0) return;
    } else {
        const EntityCategory safeCat = spawn.category < static_cast<uint8_t>(EntityCategory::Count)
            ? static_cast<EntityCategory>(spawn.category)
            : EntityCategory::Environment;
        remote.entity = m_Scene->CreateEntity(safeCat, spawn.name);
        if (!spawn.categoryName.empty()) registry.SetCategoryName(remote.entity, spawn.categoryName);
        registry.AddComponent<TransformComponent>(remote.entity);
        if (look.flags & NetLook::kSprite) registry.AddComponent<SpriteComponent2D>(remote.entity);
        if (look.flags & NetLook::kAnimator) registry.AddComponent<AnimatorComponent>(remote.entity);
        if (look.flags & NetLook::kCollider) {
            ColliderComponent collider(spawn.colliderOffset, spawn.colliderSize, (look.flags & NetLook::kTrigger) != 0);
            collider.SetAutoBounds(spawn.autoBounds);
            collider.SetLayer(spawn.colliderLayer);
            collider.SetLayerMask(spawn.layerMask);
            registry.AddComponent<ColliderComponent>(remote.entity, collider);
            RigidBodyComponent rb;
            remote.body = (look.flags & NetLook::kBody) != 0;
            rb.SetType(remote.body ? BodyType::Kinematic : BodyType::Static);
            registry.AddComponent<RigidBodyComponent>(remote.entity, rb);
        }
    }
    m_Remote[spawn.netId] = remote;
    if (registry.HasComponent<TransformComponent>(remote.entity))
        registry.GetComponent<TransformComponent>(remote.entity).position = spawn.state.motion.Position();
    OnNetLook(spawn.netId, look);
    OnNetMotion(spawn.netId, spawn.state.motion, tick);
    if (spawn.category == static_cast<uint8_t>(EntityCategory::Projectile) && OnProjectileSpawnCallback) {
        OnProjectileSpawnCallback(remote.entity, look.sprite, spawn.state.motion.Position(), spawn.state.motion.Velocity());
    }
}

bool NetworkControl::OwnIsPredicted() const {
    return !m_Scene->registry.HasComponent<ControllerComponent>(m_MyLocalPlayerID)
        || m_Scene->registry.GetComponent<ControllerComponent>(m_MyLocalPlayerID).type != ControllerComponent::Type::None;
}

// Predicted players are simulated here; a player moved by scripts follows the server like anything else
void NetworkControl::ApplyOwnController() {
    auto& registry = m_Scene->registry;
    if (!registry.HasComponent<RigidBodyComponent>(m_MyLocalPlayerID)) return;
    auto& rb = registry.GetComponent<RigidBodyComponent>(m_MyLocalPlayerID);
    RemoteEntity& self = m_Remote[m_MyServerPlayerID];
    if (!OwnIsPredicted() && rb.GetType() == BodyType::Dynamic) {
        self.gravity = rb.GetUseGravity();
        rb.SetType(BodyType::Kinematic);
        rb.SetUseGravity(false);
    } else if (OwnIsPredicted() && rb.GetType() == BodyType::Kinematic) {
        rb.SetType(BodyType::Dynamic);
        rb.SetUseGravity(self.gravity);
        m_VelocityCorrections.erase(m_MyLocalPlayerID);
    }
}

void NetworkControl::OnNetDestroy(uint32_t netId) {
    const auto it = m_Remote.find(netId);
    if (it == m_Remote.end() || it->second.entity == m_MyLocalPlayerID) return;
    m_VelocityCorrections.erase(it->second.entity);
    if (it->second.player) OnDestroyPlayer(it->second.entity);
    else m_Scene->registry.Destroy(it->second.entity); // the server lists children separately
    m_Remote.erase(it);
}

void NetworkControl::OnNetLook(uint32_t netId, const NetLook& look) {
    if (!m_Scene) return;
    const auto it = m_Remote.find(netId);
    if (it == m_Remote.end()) return;
    RemoteEntity& remote = it->second;
    auto& registry = m_Scene->registry;
    const EntityID e = remote.entity;
    if (look.flags & NetLook::kController) {
        ControllerComponent c = registry.HasComponent<ControllerComponent>(e) ? registry.GetComponent<ControllerComponent>(e) : ControllerComponent();
        c.type = look.controller <= static_cast<uint8_t>(ControllerComponent::Type::Spaceship)
            ? static_cast<ControllerComponent::Type>(look.controller)
            : ControllerComponent::Type::Platformer;
        c.freeze = (look.controllerFlags & NetLook::kCtrlFreeze) != 0;
        c.speed = look.speed / 64.0f;
        c.jump = look.jump / 64.0f;
        c.acceleration = look.acceleration / 64.0f;
        c.damping = look.damping / 64.0f;
        c.turnSpeed = look.turnSpeed / 64.0f;
        c.grip = look.grip / 64.0f;
        c.fallGravity = look.fallGravity / 64.0f;
        c.maxFallSpeed = look.maxFallSpeed / 64.0f;
        c.airControl = look.airControl / 64.0f;
        c.coyoteTime = look.coyoteTime / 256.0f;
        c.groundCheckDist = look.groundCheckDist / 256.0f;
        c.brakeForce = look.brakeForce / 64.0f;
        c.reverseFactor = look.reverseFactor / 64.0f;
        c.minSteerSpeed = look.minSteerSpeed / 64.0f;
        c.groundCategories.clear();
        if (!look.groundCategories.empty()) {
            size_t start = 0;
            while (start <= look.groundCategories.size()) {
                size_t comma = look.groundCategories.find(',', start);
                std::string part = comma == std::string::npos
                    ? look.groundCategories.substr(start)
                    : look.groundCategories.substr(start, comma - start);
                if (!part.empty()) c.groundCategories.push_back(std::move(part));
                if (comma == std::string::npos) break;
                start = comma + 1;
            }
        }
        registry.AddComponent<ControllerComponent>(e, c);
        if (e == m_MyLocalPlayerID) {
            if ((look.controllerFlags & NetLook::kCtrlRbSync) && registry.HasComponent<RigidBodyComponent>(e)) {
                auto& rb = registry.GetComponent<RigidBodyComponent>(e);
                const bool useGrav = (look.controllerFlags & NetLook::kCtrlUseGravity) != 0;
                remote.gravity = useGrav;
                rb.SetGravityScale(look.rbGravityScale / 64.0f);
                rb.SetDrag(look.rbDrag / 64.0f);
                if (OwnIsPredicted()) rb.SetUseGravity(useGrav);
            }
            ApplyOwnController();
        }
    }
    if (registry.HasComponent<TransformComponent>(e))
        registry.GetComponent<TransformComponent>(e).size = {look.width / 256.0f, look.height / 256.0f};
    if (registry.HasComponent<ColliderComponent>(e))
        registry.GetComponent<ColliderComponent>(e).SetTrigger((look.flags & NetLook::kTrigger) != 0);

    if (look.flags & NetLook::kEffector) {
        EffectorComponent eff;
        eff.mode = look.effectorMode <= static_cast<uint8_t>(EffectorComponent::Mode::Surface)
            ? static_cast<EffectorComponent::Mode>(look.effectorMode)
            : EffectorComponent::Mode::Bounce;
        eff.enabled = (look.effectorFlags & NetLook::kEffEnabled) != 0;
        eff.preservePerpendicular = (look.effectorFlags & NetLook::kEffPreservePerp) != 0;
        eff.direction = {look.effDirX / 64.0f, look.effDirY / 64.0f};
        eff.strength = look.effStrength / 64.0f;
        eff.layerMask = look.effLayerMask;
        registry.AddComponent<EffectorComponent>(e, eff);
    } else if (registry.HasComponent<EffectorComponent>(e)) {
        registry.RemoveComponent<EffectorComponent>(e);
    }

    if (look.flags & NetLook::kMover) {
        MoverComponent mv;
        mv.mode = look.moverMode <= static_cast<uint8_t>(MoverComponent::Mode::Orbit)
            ? static_cast<MoverComponent::Mode>(look.moverMode)
            : MoverComponent::Mode::PingPong;
        mv.enabled = (look.moverFlags & NetLook::kMoverEnabled) != 0;
        mv.carryBodies = (look.moverFlags & NetLook::kMoverCarry) != 0;
        mv.hasAnchor = (look.moverFlags & NetLook::kMoverHasAnchor) != 0;
        mv.anchor = {look.moverAnchorX / 256.0f, look.moverAnchorY / 256.0f};
        mv.offset = {look.moverOffX / 256.0f, look.moverOffY / 256.0f};
        mv.speed = look.moverSpeed / 64.0f;
        mv.phase = look.moverPhase / 64.0f;
        mv.spinSpeed = look.moverSpin / 64.0f;
        mv.baseRotation = look.moverBaseRot / 64.0f;
        registry.AddComponent<MoverComponent>(e, mv);
        if (mv.enabled && mv.hasAnchor && registry.HasComponent<TransformComponent>(e)) {
            auto& tr = registry.GetComponent<TransformComponent>(e);
            const double t = static_cast<double>(GetClientTick()) / 60.0;
            tr.position = mv.EvaluatePosition(t);
            if (mv.spinSpeed != 0.0f) tr.rotation = mv.EvaluateRotation(t);
            m_VelocityCorrections.erase(e);
        }
    } else if (registry.HasComponent<MoverComponent>(e)) {
        registry.RemoveComponent<MoverComponent>(e);
    }

    if ((look.flags & NetLook::kSprite) && registry.HasComponent<SpriteComponent2D>(e)) {
        auto& sprite = registry.GetComponent<SpriteComponent2D>(e);
        sprite.frameIndex = look.frame;
        sprite.layer = look.layer <= static_cast<uint8_t>(Layer::UI)
            ? static_cast<Layer>(look.layer)
            : Layer::Foreground;
        if (m_AssetManager && !look.sprite.empty() && look.sprite != sprite.objectId) {
            try {
                sprite.spriteSheet = m_AssetManager->GetSpriteSheet(look.sprite);
                sprite.objectId = look.sprite;
            } catch (const std::out_of_range&) {
                ENGINE_WARN("Unknown sprite '%s'", look.sprite.c_str());
            }
        }
    }
    if ((look.flags & NetLook::kAnimator) && registry.HasComponent<AnimatorComponent>(e)) {
        auto& animator = registry.GetComponent<AnimatorComponent>(e);
        bool rebound = false;
        if (m_AssetManager && !look.animator.empty() && look.animator != animator.objectId) {
            try {
                animator.BindAnimationSet(m_AssetManager->GetAnimationSet(look.animator), m_AssetManager->GetSpriteSheet(look.animator));
                animator.objectId = look.animator;
                rebound = true;
            } catch (const std::out_of_range&) {
                ENGINE_WARN("Unknown animations '%s'", look.animator.c_str());
            }
        }
        animator.SetSpeed(look.animSpeed / 64.0f);
        if (rebound || look.animCommand != remote.animCommand) {
            remote.animCommand = look.animCommand;
            if (look.flags & NetLook::kAnimStopped) animator.Stop();
            else animator.Play(look.clip, (look.flags & NetLook::kAnimLoop) != 0);
        }
    }
}

void NetworkControl::OnNetMotion(uint32_t netId, const NetMotion& motion, uint32_t tick) {
    if (!m_Scene) return;
    const auto it = m_Remote.find(netId);
    if (it == m_Remote.end()) return;
    RemoteEntity& remote = it->second;
    auto& registry = m_Scene->registry;
    const bool own = remote.entity == m_MyLocalPlayerID;
    if ((own && OwnIsPredicted()) || !registry.HasComponent<TransformComponent>(remote.entity)) return;
    // Tick-deterministic MoverComponent entities stay locked to UpdateMovers(clientTick) — never drift/ease them!
    if (registry.HasComponent<MoverComponent>(remote.entity) &&
        registry.GetComponent<MoverComponent>(remote.entity).enabled) {
        m_VelocityCorrections.erase(remote.entity);
        return;
    }
    auto& trans = registry.GetComponent<TransformComponent>(remote.entity);
    glm::vec2& position = trans.parentTransform ? trans.localPosition : trans.position;
    const glm::vec2 velocity = motion.Velocity();

    // Remote players use pure authoritative snapshot interpolation (no future extrapolation, no client physics drift)
    if (remote.player && !own) {
        remote.velocity = velocity;
        if (registry.HasComponent<RigidBodyComponent>(remote.entity)) {
            registry.GetComponent<RigidBodyComponent>(remote.entity).SetVelocity(glm::vec2(0.0f));
        }
        m_VelocityCorrections.erase(remote.entity);

        if (!m_HasRemoteInterpTick || static_cast<int32_t>(tick - m_LatestServerSnapTick) > 0) {
            m_LatestServerSnapTick = tick;
            if (!m_HasRemoteInterpTick) {
                m_RemoteInterpTick = static_cast<double>(tick) - 3.5;
                m_HasRemoteInterpTick = true;
            }
        }
        const RemoteSample sample{ tick, motion.Position(), motion.Rotation() };
        if (remote.samples.empty()) {
            remote.samples.push_back(sample);
            position = sample.position;
            trans.rotation = sample.rotation;
        } else if (static_cast<int32_t>(tick - remote.samples.back().tick) > 0) {
            const RemoteSample prev = remote.samples.back();
            if (glm::distance(prev.position, sample.position) > 3.0f) {
                remote.samples.clear();
                position = sample.position;
                trans.rotation = sample.rotation;
            } else if (tick - prev.tick > 6) {
                // Player was idle before starting to move: back-date idle anchor by actual travel ticks
                const float dist = glm::distance(prev.position, sample.position);
                const float spd = glm::length(velocity);
                uint32_t anchorDelta = 1;
                if (spd > 0.1f && dist > 0.001f) {
                    anchorDelta = static_cast<uint32_t>(std::clamp(static_cast<int>(std::lround((dist / spd) * 60.0f)), 1, 6));
                }
                const uint32_t anchorTick = (tick > anchorDelta) ? (tick - anchorDelta) : prev.tick;
                if (anchorTick > prev.tick) {
                    remote.samples.push_back({ anchorTick, prev.position, prev.rotation });
                }
            }
            remote.samples.push_back(sample);
            while (remote.samples.size() > 16) remote.samples.pop_front();
        } else if (tick == remote.samples.back().tick) {
            remote.samples.back() = sample;
        }
        return;
    }

    trans.rotation = motion.Rotation();
    remote.velocity = velocity;
    if (remote.body && registry.HasComponent<RigidBodyComponent>(remote.entity))
        registry.GetComponent<RigidBodyComponent>(remote.entity).SetVelocity(velocity);

    // Non-player entities: cap projectile extrapolation tightly so ClientClock lead/jitter
    // never teleports freshly spawned bullets far ahead of the shooter's muzzle.
    const bool isProjectile = registry.GetCategory(remote.entity) == EntityCategory::Projectile;
    const int maxAhead = isProjectile ? 3 : 120;
    const int minAhead = isProjectile ? 0 : -120;
    const int ticksAhead = std::clamp(static_cast<int32_t>(GetClientTick() - tick), minAhead, maxAhead);
    const glm::vec2 target = motion.Position() + velocity * (static_cast<float>(ticksAhead) / 60.0f);
    const glm::vec2 error = target - position;
    const float dist = glm::length(error);

    if (dist > 0.8f && !isProjectile) {
        position = target;
        m_VelocityCorrections.erase(remote.entity);
    } else if (dist > 2.5f) {
        position = target;
        m_VelocityCorrections.erase(remote.entity);
    } else if (dist < 0.002f) {
        m_VelocityCorrections.erase(remote.entity);
    } else {
        m_VelocityCorrections[remote.entity] = error * 12.0f;
    }
}

void NetworkControl::OnNetOwnState(const NetOwnState& serverState, uint32_t serverTick) {
    if (!serverState.hasVelocity) {
        OnNetOwnPosition(serverState.position, serverTick);
        return;
    }
    if (m_MyLocalPlayerID == 0 || !m_Scene || !OwnIsPredicted()) return;
    auto& registry = m_Scene->registry;
    if (!registry.HasComponent<TransformComponent>(m_MyLocalPlayerID) ||
        !registry.HasComponent<RigidBodyComponent>(m_MyLocalPlayerID)) return;

    auto& trans = registry.GetComponent<TransformComponent>(m_MyLocalPlayerID);
    auto& rb = registry.GetComponent<RigidBodyComponent>(m_MyLocalPlayerID);

    bool syncRotation = false;
    if (registry.HasComponent<ControllerComponent>(m_MyLocalPlayerID)) {
        const auto ctrlType = registry.GetComponent<ControllerComponent>(m_MyLocalPlayerID).type;
        syncRotation = (ctrlType == ControllerComponent::Type::Car ||
                        ctrlType == ControllerComponent::Type::Spaceship);
    }

    const uint32_t currentTick = m_Clock.GetTick();
    auto* ddScene = dynamic_cast<DataDrivenScene*>(m_Scene);

    // Find the best-matching history entry in a small +/-2 tick phase window around serverTick.
    // Because network & physics accumulators can be 1 tick out of phase, checking +/-2 ticks
    // avoids false-positive rollbacks during normal smooth movement while still catching real
    // velocity impulses (trampolines, boost pads, dashes) and teleports immediately.
    auto bestIt = m_ClientStateHistory.end();
    float bestScore = 1e9f;
    uint32_t matchedTick = serverTick;
    for (int offset = -2; offset <= 2; ++offset) {
        const uint32_t candidate = static_cast<uint32_t>(static_cast<int64_t>(serverTick) + offset);
        const auto it = m_ClientStateHistory.find(candidate);
        if (it == m_ClientStateHistory.end()) continue;
        const float pErr = glm::length(serverState.position - it->second.position);
        const float vErr = glm::length(serverState.velocity - it->second.velocity);
        const float score = pErr + vErr * 0.08f;
        if (score < bestScore) {
            bestScore = score;
            bestIt = it;
            matchedTick = candidate;
        }
    }

    if (bestIt != m_ClientStateHistory.end()) {
        const glm::vec2 posError = serverState.position - bestIt->second.position;
        const glm::vec2 velError = serverState.velocity - bestIt->second.velocity;
        const float posErrLen = glm::length(posError);
        const float velErrLen = glm::length(velError);
        float rotErr = 0.0f;
        if (syncRotation) {
            constexpr float kTwoPi = 6.2831853f;
            rotErr = std::abs(std::remainder(serverState.rotation - bestIt->second.rotation, kTwoPi));
        }

        // Normal prediction: velocity matches -> smoothly ease any tiny positional drift without snapping
        if (posErrLen < 1.1f && velErrLen < 2.5f && rotErr < 0.35f) {
            if (posErrLen > 0.04f) {
                const glm::vec2 correction = posError * 0.18f;
                trans.position += correction;
                for (auto& [tick, state] : m_ClientStateHistory) {
                    if (tick >= matchedTick) state.position += correction;
                }
            }
            return;
        }

        // Real divergence (server script impulse, respawn teleport, or solid wall/player hit):
        // Roll back to authoritative post-physics server state at serverTick and replay
        // buffered inputs + physics forward through currentTick in exact lockstep.
        ++m_RollbackCount;
        trans.position = serverState.position;
        rb.SetVelocity(serverState.velocity);
        if (syncRotation) trans.rotation = serverState.rotation;
        m_ClientStateHistory[serverTick] = { trans.position, rb.GetVelocity(), trans.rotation };

        constexpr float dt = 1.0f / 60.0f;
        const uint32_t ticksAhead = (currentTick > serverTick)
            ? std::min<uint32_t>(currentTick - serverTick, 45u)
            : 0u;

        const bool lockstep = ddScene && ddScene->IsExternalPhysicsStepping();
        if (ddScene) {
            ddScene->GetPhysics().UpdateMovers(serverTick, false);
        }
        if (ddScene && !lockstep && ticksAhead > 0) {
            ddScene->GetPhysics().StepBody(m_MyLocalPlayerID, dt);
        }

        for (uint32_t step = 1; step <= ticksAhead; ++step) {
            const uint32_t t = serverTick + step;
            if (ddScene) {
                ddScene->GetPhysics().UpdateMovers(t, true, m_MyLocalPlayerID);
            }
            const auto inIt = m_ClientInputHistory.find(t);
            const uint32_t mask = (inIt != m_ClientInputHistory.end()) ? inIt->second : m_RecentInputs[0];
            OnApplyInput(m_MyLocalPlayerID, mask);
            if (ddScene && (lockstep || step < ticksAhead)) {
                ddScene->GetPhysics().StepBody(m_MyLocalPlayerID, dt);
            }
            m_ClientStateHistory[t] = { trans.position, rb.GetVelocity(), trans.rotation };
        }
        if (ddScene) {
            ddScene->GetPhysics().UpdateMovers(currentTick, false);
        }
        return;
    }

    // No history entry for serverTick (just joined or clock resynced): adopt state and project forward
    trans.position = serverState.position;
    rb.SetVelocity(serverState.velocity);
    if (syncRotation) trans.rotation = serverState.rotation;

    const int32_t delta = static_cast<int32_t>(currentTick - serverTick);
    const int ticksAhead = std::clamp(delta, 0, 15);
    if (ddScene) {
        for (int i = 0; i < ticksAhead; ++i) {
            ddScene->GetPhysics().StepBody(m_MyLocalPlayerID, 1.0f / 60.0f);
        }
    }
}

void NetworkControl::OnNetOwnPosition(const glm::vec2& serverPos, uint32_t serverUpdateTick) {
    if (m_MyLocalPlayerID == 0 || !m_Scene->registry.HasComponent<TransformComponent>(m_MyLocalPlayerID) || !OwnIsPredicted()) return;
    auto& trans = m_Scene->registry.GetComponent<TransformComponent>(m_MyLocalPlayerID);
    const auto stop = [&] {
        if (m_Scene->registry.HasComponent<RigidBodyComponent>(m_MyLocalPlayerID))
            m_Scene->registry.GetComponent<RigidBodyComponent>(m_MyLocalPlayerID).SetVelocity(glm::vec2(0.0f));
    };

    const uint32_t reconTick = serverUpdateTick + 3;
    const auto historyIt = m_ClientStateHistory.find(reconTick);
    if (historyIt != m_ClientStateHistory.end()) {
        const glm::vec2 error = serverPos - historyIt->second.position;
        const float errorLen = glm::length(error);
        if (errorLen > 1.5f) {
            // Shift by the error instead of moving to serverPos: that is where the player was some
            // ticks ago, so a fast player would be wrong again right away
            trans.position += error;
            for (auto& [tick, state] : m_ClientStateHistory)
                if (tick >= reconTick) state.position += error;
            ENGINE_LOG("[Client] Large desync detected (%.2f units) at tick %u. Snapping.", errorLen, reconTick);
        } else if (errorLen > 0.001f) {
            const glm::vec2 correction = error * 0.5f;
            trans.position += correction;
            for (auto& [tick, state] : m_ClientStateHistory)
                if (tick > reconTick) state.position += correction;
        }
    } else {
        const float dist = glm::distance(trans.position, serverPos);
        if (dist > 1.5f) {
            trans.position = serverPos;
            stop();
            ENGINE_LOG("[Client] No history for tick %u and large desync (%.2f units). Snapping.", reconTick, dist);
        } else {
            trans.position = glm::mix(trans.position, serverPos, 0.4f);
        }
    }
}

void NetworkControl::RememberPlayerPositions() {
    m_RememberedPositions.clear();
    if (!m_Scene) return;
    for (auto const& [peer, entID] : m_PeerToEntity)
        if (m_Scene->registry.HasComponent<TransformComponent>(entID))
            m_RememberedPositions[peer] = m_Scene->registry.GetComponent<TransformComponent>(entID).position;
}

void NetworkControl::OnClientDisconnected(ENetPeer* peer) {
    m_ReplicationServer.RemovePeer(peer);
    m_Aims.erase(peer);
    m_RememberedPositions.erase(peer);
    m_BufferedPeerInputs.erase(peer);
    m_LastExecutedInputs.erase(peer);
    if (m_PeerToEntity.find(peer) != m_PeerToEntity.end()) {
        EntityID entID = m_PeerToEntity[peer];
        m_PlayerInputs.erase(entID);
        m_PlayerHud.erase(entID);
        m_LastSentOwnVel.erase(entID);
        m_LastSentOwnPos.erase(entID);
        if (auto* scene = dynamic_cast<DataDrivenScene*>(m_Scene)) scene->NotifyPlayer(entID, false);
        OnDestroyPlayer(entID);
        m_PeerToEntity.erase(peer);
    }
}

std::vector<EntityID> NetworkControl::GetActivePlayerEntities() const {
    std::vector<EntityID> players;
    for (auto const& [peer, entID] : m_PeerToEntity) {
        players.push_back(entID);
    }
    return players;
}

void NetworkControl::OnSceneChanged() {
    m_MyLocalPlayerID = 0;
    // m_MyServerPlayerID stays: the scene is often reloaded between the welcome and the spawn
    m_PeerToEntity.clear();
    m_Remote.clear();
    m_RemoteInterpTick = 0.0;
    m_LatestServerSnapTick = 0;
    m_HasRemoteInterpTick = false;
    m_BufferedPeerInputs.clear();
    m_LastExecutedInputs.clear();
    m_ClientStateHistory.clear();
    m_ClientInputHistory.clear();
    m_VelocityCorrections.clear();
    m_RollbackCount = 0;
    m_InGame = false;
    m_PlayerInputs.clear();
    m_LastSentOwnVel.clear();
    m_LastSentOwnPos.clear();
    m_GlobalHud.clear();
    m_GlobalMusic = {};
    m_PlayerHud.clear();
    m_ReplicationStale = true;
    ENGINE_LOG("NetworkControl: Cleared connection entities and ticks for scene transition.");
}

void NetworkControl::SpawnLocalPlayer() {
    m_MyLocalPlayerID = OnSpawnPlayer(nullptr, true);
    if (m_NetService && m_NetService->GetMode() == NetworkMode::Client) {
        m_InGame = true;
        BeginClientScene();
    }
}
