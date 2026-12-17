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

    if (controller.type == ControllerComponent::Type::TopDown) {
        glm::vec2 direction(0.0f);
        if (inputMask & PlayerKeys::kA) direction.x -= 1.0f;
        if (inputMask & PlayerKeys::kD) direction.x += 1.0f;
        if (inputMask & PlayerKeys::kS) direction.y -= 1.0f;
        if (inputMask & PlayerKeys::kW) direction.y += 1.0f;
        if (glm::length(direction) > 0.0f) direction = glm::normalize(direction);
        rb.SetVelocity(direction * controller.speed);
        return;
    }

    if (controller.type == ControllerComponent::Type::Car || controller.type == ControllerComponent::Type::Spaceship) {
        constexpr float dt = 1.0f / 60.0f;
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
            const float thrustScale = throttle >= 0.0f ? 1.0f : 0.5f;
            vel += forward * (throttle * thrustScale * controller.acceleration * dt);
            const float curSpeed = glm::length(vel);
            if (curSpeed > controller.speed && curSpeed > 0.0001f) {
                vel = (vel / curSpeed) * controller.speed;
            }
            rb.SetVelocity(vel);
            return;
        }

        // 2D Car: steering scales with forward/reverse speed + lateral tire grip/drift
        glm::vec2 forward(-std::sin(trans.rotation), std::cos(trans.rotation));
        const float signedForward = glm::dot(vel, forward);
        const float steerFactor = std::min(1.0f, std::abs(signedForward) / 1.2f);
        const float steerDir = signedForward >= -0.05f ? 1.0f : -1.0f;
        trans.rotation += steer * steerDir * steerFactor * controller.turnSpeed * dt;

        forward = glm::vec2(-std::sin(trans.rotation), std::cos(trans.rotation));
        const glm::vec2 right(std::cos(trans.rotation), std::sin(trans.rotation));

        float fwdSpeed = glm::dot(vel, forward);
        float sideSpeed = glm::dot(vel, right);

        if (throttle > 0.0f) {
            fwdSpeed += controller.acceleration * dt;
        } else if (throttle < 0.0f) {
            fwdSpeed -= controller.acceleration * (fwdSpeed > 0.1f ? 1.4f : 0.65f) * dt;
        } else {
            // Natural rolling resistance
            const float decel = std::max(2.0f, controller.acceleration * 0.35f) * dt;
            if (std::abs(fwdSpeed) <= decel) fwdSpeed = 0.0f;
            else fwdSpeed -= (fwdSpeed > 0.0f ? decel : -decel);
        }

        fwdSpeed = std::clamp(fwdSpeed, -controller.speed * 0.5f, controller.speed);
        sideSpeed *= std::exp(-std::max(0.0f, controller.grip) * dt);

        rb.SetVelocity(forward * fwdSpeed + right * sideSpeed);
        return;
    }

    glm::vec2 vel = rb.GetVelocity();
    
    glm::vec2 moveVel(0.0f);
    if (inputMask & 4) moveVel.x -= 1.0f; // A
    if (inputMask & 8) moveVel.x += 1.0f; // D
    
    moveVel *= controller.speed;
    vel.x = moveVel.x;
    
    bool isGrounded = false;
    bool ceilingHit = false;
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
        // Ground checks (filtered to selected ground categories if specified)
        bool hitCenter = physics.Raycast(bottomCenter, glm::vec2(0.0f, -1.0f), 0.15f, hit, 0xFFFFFFFF, entity, false, groundFilter);
        bool hitLeft = physics.Raycast(bottomCenter + glm::vec2(-width * 0.5f + 0.05f, 0.0f), glm::normalize(glm::vec2(-0.2f, -1.0f)), 0.2f, hit, 0xFFFFFFFF, entity, false, groundFilter);
        bool hitRight = physics.Raycast(bottomCenter + glm::vec2(width * 0.5f - 0.05f, 0.0f), glm::normalize(glm::vec2(0.2f, -1.0f)), 0.2f, hit, 0xFFFFFFFF, entity, false, groundFilter);
        
        isGrounded = hitCenter || hitLeft || hitRight;
        
        // Ceiling check (don't jump if something is right on top of us)
        ceilingHit = physics.Raycast(topCenter, glm::vec2(0.0f, 1.0f), 0.15f, hit, 0xFFFFFFFF, entity);
    }
    
    // Constant raycast update for coyote time
    if (isGrounded) {
        m_CoyoteTicks[entity] = 4; // 4 ticks of coyote time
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
