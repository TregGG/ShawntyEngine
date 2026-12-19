#include "testnetworkcontrol.h"
#include "../assets/assetmanager.h"
#include "../core/input.h"
#include "../levels/scene.h"
#include <algorithm>
#include <cmath>
#include "testplayer.h"
#include <chrono>
#include <iterator>
#include "../objects/components/rigidbodycomponent.h"
#include "../objects/components/components.h"
#include <GLFW/glfw3.h>

TestNetworkControl::TestNetworkControl(AssetManager* assets) : m_Assets(assets) {}

TestNetworkControl::~TestNetworkControl() {}

EntityID TestNetworkControl::OnSpawnPlayer(ENetPeer* peer, bool isLocal) {
    const SpriteSheetAsset* sheet = nullptr;
    try {
        sheet = m_Assets->GetSpriteSheet("player_box");
    } catch (const std::out_of_range&) {
        // The project has no such sprite; the player prefab may still provide one
    }
    auto playerObj = std::make_unique<TestPlayer>(m_Scene, "Player", sheet, m_Assets);
    EntityID lID = playerObj->GetID();

    if (!isLocal && peer == nullptr) { // It's a remote proxy on the client
        if (m_Scene->registry.HasComponent<RigidBodyComponent>(lID)) {
            auto& rb = m_Scene->registry.GetComponent<RigidBodyComponent>(lID);
            rb.SetType(BodyType::Kinematic);
            rb.SetUseGravity(false);
            rb.SetDrag(0.0f);
        }
    }
    
    m_ManagedObjects.push_back(std::move(playerObj));
    return lID;
}

void TestNetworkControl::OnDestroyPlayer(EntityID entity) {
    auto it = std::remove_if(m_ManagedObjects.begin(), m_ManagedObjects.end(), [entity](const std::unique_ptr<GameObject>& obj) {
        return obj->GetID() == entity;
    });
    if (it != m_ManagedObjects.end()) {
        m_ManagedObjects.erase(it, m_ManagedObjects.end());
    }
    
    m_LastMasks.erase(entity);
    m_Frozen.erase(entity);
    m_CoyoteTicks.erase(entity);
    if (m_Scene) {
        m_Scene->registry.DestroyRecursive(entity);
    }
}

uint32_t TestNetworkControl::OnGenerateInputMask(Input* input) {
    if (std::getenv("ENGINE_BOT")) {
        static auto startTime = std::chrono::steady_clock::now();
        auto now = std::chrono::steady_clock::now();
        if (std::chrono::duration_cast<std::chrono::seconds>(now - startTime).count() < 3) {
            return 0; // Wait for other bots to connect
        }

        if (m_Scene) {
            EntityID myID = GetLocalPlayerID();
            if (myID != 0 && m_Scene->registry.HasComponent<TransformComponent>(myID)) {
                auto const& trans = m_Scene->registry.GetComponent<TransformComponent>(myID);
                uint32_t mask = 0;
                if (trans.position.x < 5.0f) {
                    mask |= 8; // D (Move right)
                } else if (trans.position.x > 5.2f) {
                    mask |= 4; // A (Move left)
                }
                return mask;
            }
        }
        return 8; // Default move right
    }

    uint32_t mask = 0;
    for (size_t i = 0; i < std::size(PlayerKeys::kKeys); ++i) {
        const PlayerKeys::Key key = PlayerKeys::kKeys[i];
        if (key.mouse ? input->IsMouseButtonDown(key.code) : input->IsKeyDown(key.code)) mask |= 1u << i;
    }
    return mask;
}

#include "../levels/datadrivenscene.h"
#include "../services/base/raycast.h"

void TestNetworkControl::OnApplyInput(EntityID entity, uint32_t inputMask) {
    if (!m_Scene || !m_Scene->registry.HasComponent<RigidBodyComponent>(entity)) return;

    // Players without a controller keep the original platformer controls
    ControllerComponent controller;
    controller.freeze = true;
    if (m_Scene->registry.HasComponent<ControllerComponent>(entity))
        controller = m_Scene->registry.GetComponent<ControllerComponent>(entity);
    const uint32_t pressed = inputMask & ~m_LastMasks[entity];
    m_LastMasks[entity] = inputMask;
    if (controller.type == ControllerComponent::Type::None) return;

    auto& rb = m_Scene->registry.GetComponent<RigidBodyComponent>(entity);

    if (controller.freeze && (pressed & PlayerKeys::kF)) m_Frozen[entity] = !m_Frozen[entity];
    if (controller.freeze && m_Frozen[entity]) {
        // Freeze ability: turn into a static platform
        rb.SetType(BodyType::Static);
        rb.SetVelocity(glm::vec2(0.0f));
        return;
    }
    // Only set to dynamic if we are on the server or if this is our local player
    if (entity == m_MyLocalPlayerID || m_MyLocalPlayerID == 0) { // m_MyLocalPlayerID == 0 means we are the server
        rb.SetType(BodyType::Dynamic);
    }

    constexpr float dt = 1.0f / 60.0f;

    if (controller.type == ControllerComponent::Type::TopDown) {
        glm::vec2 direction(0.0f);
        if (inputMask & PlayerKeys::kA) direction.x -= 1.0f;
        if (inputMask & PlayerKeys::kD) direction.x += 1.0f;
        if (inputMask & PlayerKeys::kS) direction.y -= 1.0f;
        if (inputMask & PlayerKeys::kW) direction.y += 1.0f;
        if (glm::length(direction) > 0.0f) direction = glm::normalize(direction);

        if (controller.acceleration <= 0.0f && controller.damping <= 0.0f) {
            rb.SetVelocity(direction * controller.speed);
        } else {
            glm::vec2 vel = rb.GetVelocity();
            const glm::vec2 target = direction * controller.speed;
            if (glm::length(direction) > 0.0f) {
                if (controller.acceleration > 0.0f) {
                    const glm::vec2 diff = target - vel;
                    const float dist = glm::length(diff);
                    const float step = controller.acceleration * dt;
                    vel = dist <= step ? target : vel + (diff / dist) * step;
                } else {
                    vel = target;
                }
            } else if (controller.damping > 0.0f) {
                const float cur = glm::length(vel);
                const float step = controller.damping * dt;
                vel = cur <= step ? glm::vec2(0.0f) : vel * ((cur - step) / cur);
            } else if (controller.acceleration <= 0.0f) {
                vel = glm::vec2(0.0f);
            }
            rb.SetVelocity(vel);
        }
        return;
    }

    if (controller.type == ControllerComponent::Type::Car || controller.type == ControllerComponent::Type::Spaceship) {
        float steer = 0.0f;
        if (inputMask & PlayerKeys::kA) steer += 1.0f;
        if (inputMask & PlayerKeys::kD) steer -= 1.0f;
        float throttle = 0.0f;
        if (inputMask & PlayerKeys::kW) throttle += 1.0f;
        if (inputMask & PlayerKeys::kS) throttle -= 1.0f;

        if (!m_Scene->registry.HasComponent<TransformComponent>(entity)) return;
        auto& trans = m_Scene->registry.GetComponent<TransformComponent>(entity);
        glm::vec2 vel = rb.GetVelocity();

        if (controller.type == ControllerComponent::Type::Spaceship) {
            trans.rotation += steer * controller.turnSpeed * dt;
            const glm::vec2 forward(-std::sin(trans.rotation), std::cos(trans.rotation));
            const float revRatio = std::max(0.0f, controller.reverseFactor);
            const float thrustScale = throttle >= 0.0f ? 1.0f : revRatio;
            const float curSpeed = glm::length(vel);
            if (throttle != 0.0f) {
                const glm::vec2 nextVel = vel + forward * (throttle * thrustScale * controller.acceleration * dt);
                const float nextSpeed = glm::length(nextVel);
                // Allow warp dashes / external impulses to smoothly decay instead of hard-chopping them
                if (curSpeed <= controller.speed) {
                    vel = (nextSpeed > controller.speed && nextSpeed > 0.0001f)
                        ? (nextVel / nextSpeed) * controller.speed
                        : nextVel;
                } else if (nextSpeed < curSpeed) {
                    vel = nextVel;
                }
            }
            if (controller.damping > 0.0f) {
                vel *= std::exp(-controller.damping * dt);
            }
            rb.SetVelocity(vel);
            return;
        }

        // 2D Car: steering scales with forward/reverse speed + lateral tire grip/drift
        glm::vec2 forward(-std::sin(trans.rotation), std::cos(trans.rotation));
        const float signedForward = glm::dot(vel, forward);
        const float steerFactor = controller.minSteerSpeed <= 0.001f
            ? 1.0f
            : std::min(1.0f, std::abs(signedForward) / controller.minSteerSpeed);
        const float steerDir = signedForward >= -0.05f ? 1.0f : -1.0f;
        trans.rotation += steer * steerDir * steerFactor * controller.turnSpeed * dt;

        forward = glm::vec2(-std::sin(trans.rotation), std::cos(trans.rotation));
        const glm::vec2 right(std::cos(trans.rotation), std::sin(trans.rotation));

        float fwdSpeed = glm::dot(vel, forward);
        float sideSpeed = glm::dot(vel, right);

        const float revRatio = std::max(0.0f, controller.reverseFactor);
        const float brakeMult = std::max(0.0f, controller.brakeForce);
        const float maxRev = -controller.speed * revRatio;
        if (throttle > 0.0f) {
            if (fwdSpeed < controller.speed) {
                fwdSpeed = std::min(controller.speed, fwdSpeed + controller.acceleration * dt);
            } else {
                // Smoothly bleed boost-pad overspeed instead of hard-clamping it on the next tick
                fwdSpeed = std::max(controller.speed, fwdSpeed - std::max(2.0f, controller.damping) * dt);
            }
        } else if (throttle < 0.0f) {
            fwdSpeed = std::max(maxRev, fwdSpeed - controller.acceleration * (fwdSpeed > 0.1f ? brakeMult : std::max(0.1f, revRatio)) * dt);
        } else if (controller.damping > 0.0f) {
            const float decel = controller.damping * dt;
            if (std::abs(fwdSpeed) <= decel) fwdSpeed = 0.0f;
            else fwdSpeed -= (fwdSpeed > 0.0f ? decel : -decel);
        }

        sideSpeed *= std::exp(-std::max(0.0f, controller.grip) * dt);

        rb.SetVelocity(forward * fwdSpeed + right * sideSpeed);
        return;
    }

    // Platformer mode
    glm::vec2 vel = rb.GetVelocity();

    float moveDir = 0.0f;
    if (inputMask & 4) moveDir -= 1.0f; // A
    if (inputMask & 8) moveDir += 1.0f; // D
    const float targetVx = moveDir * controller.speed;

    bool isGrounded = false;
    bool ceilingHit = false;
    const float checkDist = std::max(0.02f, controller.groundCheckDist);
    auto* ddScene = dynamic_cast<DataDrivenScene*>(m_Scene);
    if (ddScene && m_Scene->registry.HasComponent<TransformComponent>(entity)) {
        const auto& trans = m_Scene->registry.GetComponent<TransformComponent>(entity);
        const auto& physics = ddScene->GetPhysics();

        float width = trans.size.x;
        float height = trans.size.y;
        glm::vec2 bottomCenter = trans.position + glm::vec2(0.0f, -height * 0.5f);
        glm::vec2 topCenter = trans.position + glm::vec2(0.0f, height * 0.5f);

        RaycastHit hit;
        const auto* groundFilter = controller.groundCategories.empty() ? nullptr : &controller.groundCategories;
        bool hitCenter = physics.Raycast(bottomCenter, glm::vec2(0.0f, -1.0f), checkDist, hit, 0xFFFFFFFF, entity, false, groundFilter);
        bool hitLeft = physics.Raycast(bottomCenter + glm::vec2(-width * 0.5f + 0.05f, 0.0f), glm::normalize(glm::vec2(-0.2f, -1.0f)), checkDist + 0.05f, hit, 0xFFFFFFFF, entity, false, groundFilter);
        bool hitRight = physics.Raycast(bottomCenter + glm::vec2(width * 0.5f - 0.05f, 0.0f), glm::normalize(glm::vec2(0.2f, -1.0f)), checkDist + 0.05f, hit, 0xFFFFFFFF, entity, false, groundFilter);

        isGrounded = hitCenter || hitLeft || hitRight;

        // Ceiling check (don't jump if something is right on top of us)
        ceilingHit = physics.Raycast(topCenter, glm::vec2(0.0f, 1.0f), checkDist, hit, 0xFFFFFFFF, entity);
    }

    const float airMult = std::max(0.0f, controller.airControl);
    if (controller.acceleration <= 0.0f && controller.damping <= 0.0f) {
        if (!isGrounded && airMult < 1.0f) {
            vel.x += (targetVx - vel.x) * std::clamp(airMult, 0.0f, 1.0f);
        } else {
            vel.x = targetVx;
        }
    } else {
        const float control = isGrounded ? 1.0f : airMult;
        if (moveDir != 0.0f) {
            if (controller.acceleration > 0.0f) {
                const float step = controller.acceleration * control * dt;
                if (vel.x < targetVx) vel.x = std::min(targetVx, vel.x + step);
                else if (vel.x > targetVx) vel.x = std::max(targetVx, vel.x - step);
            } else {
                vel.x = targetVx;
            }
        } else {
            if (controller.damping > 0.0f) {
                const float step = controller.damping * control * dt;
                if (std::abs(vel.x) <= step) vel.x = 0.0f;
                else vel.x -= (vel.x > 0.0f ? step : -step);
            } else if (controller.acceleration <= 0.0f) {
                vel.x = 0.0f;
            }
        }
    }

    // Extra fall gravity & terminal fall speed cap
    if (rb.GetUseGravity() && vel.y < 0.0f && controller.fallGravity != 1.0f) {
        vel.y += -9.81f * rb.GetGravityScale() * (controller.fallGravity - 1.0f) * dt;
    }
    if (controller.maxFallSpeed > 0.0f && vel.y < -controller.maxFallSpeed) {
        vel.y = -controller.maxFallSpeed;
    }

    // Coyote time grace ticks
    const int coyoteMax = std::max(0, static_cast<int>(std::lround(controller.coyoteTime * 60.0f)));
    if (isGrounded) {
        m_CoyoteTicks[entity] = std::max(1, coyoteMax);
    } else {
        if (m_CoyoteTicks[entity] > 0) m_CoyoteTicks[entity]--;
    }

    if (inputMask & 1) { // Space
        if (!ceilingHit && m_CoyoteTicks[entity] > 0) {
            vel.y = controller.jump;
            m_CoyoteTicks[entity] = 0; // Consume the jump
        }
    }

    rb.SetVelocity(vel);
}

void TestNetworkControl::OnSceneChanged() {
    NetworkControl::OnSceneChanged();
    m_ManagedObjects.clear();
    m_LastMasks.clear();
    m_Frozen.clear();
    m_CoyoteTicks.clear();
}
