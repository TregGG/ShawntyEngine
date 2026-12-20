#include "physicssystem.h"
#define ENGINE_CLASS "PhysicsSystem"
#include "../../../core/enginedebug.h"
#include "../../../objects/components/collidercomponent.h"
#include "../../../objects/components/rigidbodycomponent.h"
#include "../../../objects/components/effectorcomponent.h"
#include "../raycast.h"
#include <glm/geometric.hpp>
#include <algorithm>
#include <cmath>

#include "../entityregistry/entityregistry.h"

namespace {

static bool IntersectAABBManifold(const ColliderComponent::AABB& boundsA,
                                  const ColliderComponent::AABB& boundsB,
                                  glm::vec2& outNormal,
                                  float& outDepth) {
    const float overlapX = std::min(boundsA.maxX - boundsB.minX, boundsB.maxX - boundsA.minX);
    if (overlapX <= 0.0f) return false;
    const float overlapY = std::min(boundsA.maxY - boundsB.minY, boundsB.maxY - boundsA.minY);
    if (overlapY <= 0.0f) return false;
    if (overlapX < overlapY) {
        outDepth = overlapX;
        outNormal = (boundsA.minX < boundsB.minX) ? glm::vec2(-1.0f, 0.0f) : glm::vec2(1.0f, 0.0f);
    } else {
        outDepth = overlapY;
        outNormal = (boundsA.minY < boundsB.minY) ? glm::vec2(0.0f, -1.0f) : glm::vec2(0.0f, 1.0f);
    }
    return true;
}

static void ResolveBodyAgainstTilemaps(EntityRegistryService& reg, EntityID entity) {
    if (!reg.IsAlive(entity) || !reg.HasComponent<ColliderComponent>(entity) ||
        !reg.HasComponent<TransformComponent>(entity) || !reg.HasComponent<RigidBodyComponent>(entity)) return;
    const auto& colA = reg.GetComponent<ColliderComponent>(entity);
    if (colA.IsTrigger()) return;
    auto& rb = reg.GetComponent<RigidBodyComponent>(entity);
    if (rb.GetType() == BodyType::Static) return;
    auto& transA = reg.GetComponent<TransformComponent>(entity);
    const uint32_t layerBitA = 1u << (colA.GetLayer() & 31);

    reg.ForEachAlive([&](EntityID tmEnt) {
        if (tmEnt == entity) return;
        if (!reg.HasComponent<TilemapComponent>(tmEnt) || !reg.HasComponent<TransformComponent>(tmEnt)) return;
        const auto& tm = reg.GetComponent<TilemapComponent>(tmEnt);
        if (!tm.enabled || !tm.generateColliders) return;

        const uint32_t tmLayerBit = 1u << (tm.physicsLayer & 31);
        if ((colA.GetLayerMask() & tmLayerBit) == 0 || (tm.layerMask & layerBitA) == 0) return;

        tm.RebuildMergedColliders();
        const glm::vec2 origin = reg.GetComponent<TransformComponent>(tmEnt).GetWorldPosition();
        for (const auto& rect : tm.mergedColliders) {
            const auto boundsA = colA.GetBounds(transA);
            const auto boundsB = TilemapComponent::RectToWorldAABB(rect, origin);
            glm::vec2 normal;
            float depth;
            if (!IntersectAABBManifold(boundsA, boundsB, normal, depth)) continue;

            transA.position += normal * depth;
            if (rb.GetType() == BodyType::Dynamic) {
                const glm::vec2 vA = rb.GetVelocity();
                const float vDot = glm::dot(vA, normal);
                if (vDot < 0.0f) {
                    const float e = rb.GetElasticity();
                    rb.SetVelocity(vA - (1.0f + e) * vDot * normal);
                }
            }
        }
    });
}

void ApplyEffectorToBody(EntityRegistryService& reg, EntityID effEnt, EntityID bodyEnt, float dt) {
    if (!reg.HasComponent<EffectorComponent>(effEnt) || !reg.HasComponent<RigidBodyComponent>(bodyEnt)) return;
    const auto& eff = reg.GetComponent<EffectorComponent>(effEnt);
    if (!eff.enabled) return;

    auto& rb = reg.GetComponent<RigidBodyComponent>(bodyEnt);
    if (rb.GetType() != BodyType::Dynamic) return;

    if (reg.HasComponent<ColliderComponent>(bodyEnt)) {
        const auto& bodyCol = reg.GetComponent<ColliderComponent>(bodyEnt);
        if ((eff.layerMask & (1u << bodyCol.GetLayer())) == 0) return;
    }

    glm::vec2 dir = eff.direction;
    const float dLen = glm::length(dir);
    dir = (dLen > 1e-5f) ? (dir / dLen) : glm::vec2(0.0f, 1.0f);

    glm::vec2 vel = rb.GetVelocity();
    switch (eff.mode) {
        case EffectorComponent::Mode::Bounce: {
            const float proj = glm::dot(vel, dir);
            if (eff.strength >= 0.0f ? (proj < eff.strength * 0.9f) : (proj > eff.strength * 0.9f)) {
                if (eff.preservePerpendicular) {
                    const glm::vec2 perp = vel - dir * proj;
                    vel = perp + dir * eff.strength;
                } else {
                    vel = dir * eff.strength;
                }
                rb.SetVelocity(vel);
            }
            break;
        }
        case EffectorComponent::Mode::Impulse: {
            const float proj = glm::dot(vel, dir);
            const float target = std::abs(eff.strength);
            const glm::vec2 effDir = eff.strength >= 0.0f ? dir : -dir;
            const float curAlong = glm::dot(vel, effDir);
            if (curAlong < target) {
                const float kick = std::min(target - curAlong, std::max(target * 10.0f * dt, target * 0.45f));
                vel += effDir * kick;
                rb.SetVelocity(vel);
            }
            (void)proj;
            break;
        }
        case EffectorComponent::Mode::Force: {
            vel += dir * (eff.strength * dt);
            rb.SetVelocity(vel);
            break;
        }
        case EffectorComponent::Mode::Radial: {
            if (!reg.HasComponent<TransformComponent>(effEnt) || !reg.HasComponent<TransformComponent>(bodyEnt)) return;
            const glm::vec2 delta = reg.GetComponent<TransformComponent>(bodyEnt).GetWorldPosition()
                - reg.GetComponent<TransformComponent>(effEnt).GetWorldPosition();
            const float dist = glm::length(delta);
            if (dist > 0.05f) {
                vel += (delta / dist) * (eff.strength * dt);
                rb.SetVelocity(vel);
            }
            break;
        }
        case EffectorComponent::Mode::Surface: {
            // strength < 1 slows down (e.g. 0.4 mud), strength > 1 accelerates gently (e.g. 1.4 speed zone)
            const float mult = std::clamp(eff.strength, 0.05f, 4.0f);
            if (mult < 1.0f) {
                const float damp = std::exp(-(1.0f - mult) * 10.0f * dt);
                rb.SetVelocity(vel * damp);
            } else if (mult > 1.0f && glm::length(vel) > 0.1f) {
                const float boost = 1.0f + (mult - 1.0f) * 3.0f * dt;
                rb.SetVelocity(vel * boost);
            }
            break;
        }
    }
}

} // namespace

// ============================
// Internal Quadtree Node
// ============================
class QuadtreeNode {
public:
    ColliderComponent::AABB bounds;
    std::vector<EntityID> colliders;
    std::unique_ptr<QuadtreeNode> children[4];
    bool isLeaf = true;
    
    // Limits
    static constexpr int MAX_OBJECTS = 4;
    static constexpr int MAX_LEVELS = 5;
    int level = 0;

    QuadtreeNode(int pLevel, ColliderComponent::AABB pBounds)
        : bounds(pBounds), level(pLevel) {}

    void Clear() {
        colliders.clear();
        for (int i = 0; i < 4; i++) {
            if (children[i]) {
                children[i]->Clear();
                children[i].reset();
            }
        }
        isLeaf = true;
    }

    void Split() {
        float subWidth = (bounds.maxX - bounds.minX) / 2.0f;
        float subHeight = (bounds.maxY - bounds.minY) / 2.0f;
        float x = bounds.minX;
        float y = bounds.minY;

        children[0] = std::make_unique<QuadtreeNode>(level + 1, ColliderComponent::AABB{x + subWidth, y, x + subWidth * 2, y + subHeight}); // Q1
        children[1] = std::make_unique<QuadtreeNode>(level + 1, ColliderComponent::AABB{x, y, x + subWidth, y + subHeight}); // Q2
        children[2] = std::make_unique<QuadtreeNode>(level + 1, ColliderComponent::AABB{x, y + subHeight, x + subWidth, y + subHeight * 2}); // Q3
        children[3] = std::make_unique<QuadtreeNode>(level + 1, ColliderComponent::AABB{x + subWidth, y + subHeight, x + subWidth * 2, y + subHeight * 2}); // Q4

        isLeaf = false;
    }

    int GetIndex(EntityID colliderEntity, EntityRegistryService* reg) {
        int index = -1;
        const auto& col = reg->GetComponent<ColliderComponent>(colliderEntity);
        const auto& trans = reg->GetComponent<TransformComponent>(colliderEntity);
        auto cbounds = col.GetBounds(trans);
        
        double verticalMidpoint = bounds.minX + (bounds.maxX - bounds.minX) / 2.0;
        double horizontalMidpoint = bounds.minY + (bounds.maxY - bounds.minY) / 2.0;

        bool topQuadrant = (cbounds.minY < horizontalMidpoint && cbounds.maxY < horizontalMidpoint);
        bool bottomQuadrant = (cbounds.minY > horizontalMidpoint);
        bool leftQuadrant = (cbounds.minX < verticalMidpoint && cbounds.maxX < verticalMidpoint);
        bool rightQuadrant = (cbounds.minX > verticalMidpoint);

        if (leftQuadrant) {
            if (topQuadrant) index = 1;      // Q2
            else if (bottomQuadrant) index = 2; // Q3
        } else if (rightQuadrant) {
            if (topQuadrant) index = 0;      // Q1
            else if (bottomQuadrant) index = 3; // Q4
        }
        return index;
    }

    void Insert(EntityID colliderEntity, EntityRegistryService* reg) {
        if (!isLeaf) {
            int index = GetIndex(colliderEntity, reg);
            if (index != -1) {
                children[index]->Insert(colliderEntity, reg);
                return;
            }
        }

        colliders.push_back(colliderEntity);

        if (colliders.size() > MAX_OBJECTS && level < MAX_LEVELS) {
            if (isLeaf) Split();
            
            auto it = colliders.begin();
            while (it != colliders.end()) {
                int index = GetIndex(*it, reg);
                if (index != -1) {
                    children[index]->Insert(*it, reg);
                    it = colliders.erase(it);
                } else {
                    ++it;
                }
            }
        }
    }

    std::vector<EntityID>& Retrieve(std::vector<EntityID>& returnObjects, EntityID colliderEntity, EntityRegistryService* reg) {
        int index = GetIndex(colliderEntity, reg);
        if (!isLeaf) {
            if (index != -1) {
                children[index]->Retrieve(returnObjects, colliderEntity, reg);
            } else {
                for (int i = 0; i < 4; ++i) {
                    if (children[i]) {
                        children[i]->Retrieve(returnObjects, colliderEntity, reg);
                    }
                }
            }
        }
        returnObjects.insert(returnObjects.end(), colliders.begin(), colliders.end());
        return returnObjects;
    }
};

// ============================
// Physics System
// ============================
PhysicsSystem::PhysicsSystem() {}
PhysicsSystem::~PhysicsSystem() {}

void PhysicsSystem::Init() {
    // Initializing quadtree with highly expansive bounds suitable for typical 2D
    m_Quadtree = std::make_unique<QuadtreeNode>(0, ColliderComponent::AABB{-25000.0f, -25000.0f, 25000.0f, 25000.0f});
    ENGINE_LOG("Quadtree initialized for spatial partitioning");
}

void PhysicsSystem::Update(float dt) {
    if (!m_Registry) return;

    // 1. Integration (Positional progression)
    const glm::vec2 GRAVITY(0.0f, -9.81f);
    
    // We iterate over entities that have RigidBody and Transform
    for (EntityID e : m_Registry->ViewPhysicsObjects()) {
        if (!m_Registry->HasComponent<RigidBodyComponent>(e)) continue;

        auto& rb = m_Registry->GetComponent<RigidBodyComponent>(e);
        auto& transform = m_Registry->GetComponent<TransformComponent>(e);
        
        if (rb.GetType() == BodyType::Static) continue;

        if (rb.GetUseGravity()) {
            rb.AddForce(GRAVITY * rb.GetGravityScale() * rb.GetMass()); 
        }
        glm::vec2 vel = rb.GetVelocity();
        vel += rb.GetAcceleration() * dt;
        vel *= (1.0f - rb.GetDrag() * dt);
        rb.SetVelocity(vel);
        
        transform.position += vel * dt;
        rb.ClearForces();
    }

    // 2. Overlap calculations
    CheckCollisions();
    DispatchEvents();

    // 2b. Data-driven Physics Effectors (predicted identically on client & server)
    for (const auto& ev : m_Collisions) {
        if (m_Registry->HasComponent<EffectorComponent>(ev.a)) {
            ApplyEffectorToBody(*m_Registry, ev.a, ev.b, dt);
        }
        if (m_Registry->HasComponent<EffectorComponent>(ev.b)) {
            ApplyEffectorToBody(*m_Registry, ev.b, ev.a, dt);
        }
    }

    // 3. Mathematical Displacement (Avoiding intersections continuously)
    for (const auto& ev : m_Collisions) {
        // Tilemap contacts are resolved iteratively in step 4 against every merged AABB
        if (!m_Registry->HasComponent<ColliderComponent>(ev.a) || !m_Registry->HasComponent<ColliderComponent>(ev.b)) continue;
        auto& colA = m_Registry->GetComponent<ColliderComponent>(ev.a);
        auto& colB = m_Registry->GetComponent<ColliderComponent>(ev.b);
        if (colA.IsTrigger() || colB.IsTrigger()) continue;

        bool isPlayerCollision = false;
        if (m_PreventPlayerPlayerPushing || m_PlayersTransparent) {
            Layer layerA = Layer::Foreground;
            Layer layerB = Layer::Foreground;
            if (m_Registry->HasComponent<SpriteComponent2D>(ev.a)) layerA = m_Registry->GetComponent<SpriteComponent2D>(ev.a).layer;
            if (m_Registry->HasComponent<SpriteComponent2D>(ev.b)) layerB = m_Registry->GetComponent<SpriteComponent2D>(ev.b).layer;
            if (layerA == Layer::Player && layerB == Layer::Player) {
                isPlayerCollision = true;
                if (m_PlayersTransparent) {
                    continue;
                }
            }
        }
        
        bool hasRbA = m_Registry->HasComponent<RigidBodyComponent>(ev.a);
        bool hasRbB = m_Registry->HasComponent<RigidBodyComponent>(ev.b);
        
        RigidBodyComponent* rbA = hasRbA ? &m_Registry->GetComponent<RigidBodyComponent>(ev.a) : nullptr;
        RigidBodyComponent* rbB = hasRbB ? &m_Registry->GetComponent<RigidBodyComponent>(ev.b) : nullptr;
        
        bool aDisplaceable = rbA && (rbA->GetType() == BodyType::Dynamic || rbA->GetType() == BodyType::Kinematic);
        bool bDisplaceable = rbB && (rbB->GetType() == BodyType::Dynamic || rbB->GetType() == BodyType::Kinematic);
        
        bool aMovable = rbA && rbA->GetType() == BodyType::Dynamic;
        bool bMovable = rbB && rbB->GetType() == BodyType::Dynamic;

        if (isPlayerCollision && m_PreventPlayerPlayerPushing) {
            glm::vec2 velA = rbA ? rbA->GetVelocity() : glm::vec2(0.0f);
            glm::vec2 velB = rbB ? rbB->GetVelocity() : glm::vec2(0.0f);

            float pushAtoB = -glm::dot(velA, ev.normal);
            float pushBtoA = glm::dot(velB, ev.normal);

            float threshold = 0.05f;
            if (pushAtoB > threshold && pushBtoA <= threshold) {
                bDisplaceable = false;
                bMovable = false;
            } else if (pushBtoA > threshold && pushAtoB <= threshold) {
                aDisplaceable = false;
                aMovable = false;
            } else {
                aMovable = false;
                bMovable = false;
            }
        }
        
        if (!aDisplaceable && !bDisplaceable) continue;
        
        auto& transA = m_Registry->GetComponent<TransformComponent>(ev.a);
        auto& transB = m_Registry->GetComponent<TransformComponent>(ev.b);

        // Positional Displacement
        if (aDisplaceable && !bDisplaceable) {
            transA.position += ev.normal * ev.depth;
        } else if (!aDisplaceable && bDisplaceable) { 
            // Note: normal explicitly points A outward, so we invert testing -normal for B!
            transB.position -= ev.normal * ev.depth;
        } else {
            // Both displaceable: divide depth natively avoiding clipping limits
            transA.position += ev.normal * (ev.depth * 0.5f);
            transB.position -= ev.normal * (ev.depth * 0.5f);
        }

        // Velocity Resolution (Elasticity)
        glm::vec2 velA = aMovable ? rbA->GetVelocity() : glm::vec2(0.0f);
        glm::vec2 velB = bMovable ? rbB->GetVelocity() : glm::vec2(0.0f);

        // Relative velocity (A relative to B)
        glm::vec2 rv = velA - velB;
        float vDot = glm::dot(rv, ev.normal);

        // If they are moving apart, do nothing
        if (vDot >= 0) continue;

        // Calculate combined elasticity (choose the highest bounce)
        float eA = rbA ? rbA->GetElasticity() : 0.0f;
        float eB = rbB ? rbB->GetElasticity() : 0.0f;
        float e = std::max(eA, eB);

        // Calculate inverse mass sum
        float invMassA = aMovable ? rbA->GetInverseMass() : 0.0f;
        float invMassB = bMovable ? rbB->GetInverseMass() : 0.0f;
        float invMassSum = invMassA + invMassB;

        if (invMassSum == 0.0f) continue; // Should not happen if aMovable or bMovable is true

        // Calculate impulse scalar
        float j = -(1.0f + e) * vDot / invMassSum;
        glm::vec2 impulse = j * ev.normal;

        if (aMovable) rbA->SetVelocity(velA + impulse * invMassA);
        if (bMovable) rbB->SetVelocity(velB - impulse * invMassB);
    }

    // 4. Resolve Dynamic/Kinematic bodies against Auto-Merged Tilemap Colliders
    for (EntityID e : m_Registry->ViewPhysicsObjects()) {
        ResolveBodyAgainstTilemaps(*m_Registry, e);
    }
}

void PhysicsSystem::UpdateMovers(uint32_t tick, bool carryDynamicBodies, EntityID onlyCarryEntity) {
    if (!m_Registry) return;
    const double timeSec = static_cast<double>(tick) / 60.0;

    m_Registry->ForEachAlive([&](EntityID e) {
        if (!m_Registry->HasComponent<MoverComponent>(e) || !m_Registry->HasComponent<TransformComponent>(e)) return;
        auto& mover = m_Registry->GetComponent<MoverComponent>(e);
        if (!mover.enabled) return;

        auto& trans = m_Registry->GetComponent<TransformComponent>(e);
        if (!mover.hasAnchor) {
            mover.anchor = trans.position;
            mover.baseRotation = trans.rotation;
            mover.hasAnchor = true;
        }

        const glm::vec2 prevPos = trans.position;
        const glm::vec2 nextPos = mover.EvaluatePosition(timeSec);
        const glm::vec2 delta = nextPos - prevPos;

        // Carry Dynamic bodies standing on top, AND sweep-push bodies beside the leading edge
        // so a horizontally moving platform never pops a falling player back up onto its roof.
        if (carryDynamicBodies && (delta.x * delta.x + delta.y * delta.y) > 1e-10f
            && m_Registry->HasComponent<ColliderComponent>(e)) {
            const auto& colP = m_Registry->GetComponent<ColliderComponent>(e);
            if (!colP.IsTrigger()) {
                const auto pBounds = colP.GetBounds(trans);
                const float nextMinX = pBounds.minX + delta.x;
                const float nextMaxX = pBounds.maxX + delta.x;
                const float nextMinY = pBounds.minY + delta.y;
                const float nextMaxY = pBounds.maxY + delta.y;

                auto handleBody = [&](EntityID bodyEnt) {
                    if (bodyEnt == e || !m_Registry->IsAlive(bodyEnt)) return;
                    if (!m_Registry->HasComponent<RigidBodyComponent>(bodyEnt) ||
                        !m_Registry->HasComponent<ColliderComponent>(bodyEnt) ||
                        !m_Registry->HasComponent<TransformComponent>(bodyEnt)) return;
                    const auto& rb = m_Registry->GetComponent<RigidBodyComponent>(bodyEnt);
                    if (rb.GetType() != BodyType::Dynamic) return;
                    const auto& colB = m_Registry->GetComponent<ColliderComponent>(bodyEnt);
                    if (colB.IsTrigger()) return;
                    if ((colP.GetLayerMask() & (1u << colB.GetLayer())) == 0 ||
                        (colB.GetLayerMask() & (1u << colP.GetLayer())) == 0) return;

                    auto& bTrans = m_Registry->GetComponent<TransformComponent>(bodyEnt);
                    const auto bBounds = colB.GetBounds(bTrans);
                    const bool horizOverlap = bBounds.maxX > pBounds.minX + 0.01f && bBounds.minX < pBounds.maxX - 0.01f;
                    // Strictly on top (within 0.025u below top edge so already-falling bodies aren't snapped back!)
                    const bool standingOnTop = bBounds.minY >= pBounds.maxY - 0.025f && bBounds.minY <= pBounds.maxY + 0.12f;

                    if (mover.carryBodies && horizOverlap && standingOnTop && rb.GetVelocity().y <= 0.5f) {
                        bTrans.position += delta;
                        return;
                    }

                    // Leading-edge horizontal sweep push: if the body's feet are already below the top
                    // surface and the moving platform sweeps sideways into it, push it cleanly sideways
                    // instead of letting minimum-penetration AABB resolution pop it back onto the roof.
                    const bool vertBeside = bBounds.minY < nextMaxY - 0.02f && bBounds.maxY > nextMinY + 0.02f;
                    if (vertBeside && std::abs(delta.x) > 1e-5f) {
                        if (delta.x > 0.0f && bBounds.minX >= pBounds.maxX - 0.06f && bBounds.minX < nextMaxX) {
                            bTrans.position.x += (nextMaxX - bBounds.minX) + 0.002f;
                        } else if (delta.x < 0.0f && bBounds.maxX <= pBounds.minX + 0.06f && bBounds.maxX > nextMinX) {
                            bTrans.position.x -= (bBounds.maxX - nextMinX) + 0.002f;
                        }
                    }
                };

                if (onlyCarryEntity != 0) {
                    handleBody(onlyCarryEntity);
                } else {
                    for (EntityID bodyEnt : m_Registry->ViewPhysicsObjects()) {
                        handleBody(bodyEnt);
                    }
                }
            }
        }

        trans.position = nextPos;
        if (mover.spinSpeed != 0.0f) {
            trans.rotation = mover.EvaluateRotation(timeSec);
        }
    });
}

void PhysicsSystem::StepBody(EntityID entity, float dt) {
    if (!m_Registry || !m_Registry->IsAlive(entity)) return;
    if (!m_Registry->HasComponent<RigidBodyComponent>(entity) || !m_Registry->HasComponent<TransformComponent>(entity)) return;

    auto& rb = m_Registry->GetComponent<RigidBodyComponent>(entity);
    auto& transform = m_Registry->GetComponent<TransformComponent>(entity);
    if (rb.GetType() == BodyType::Static) return;

    const glm::vec2 GRAVITY(0.0f, -9.81f);
    if (rb.GetUseGravity()) {
        rb.AddForce(GRAVITY * rb.GetGravityScale() * rb.GetMass());
    }
    glm::vec2 vel = rb.GetVelocity();
    vel += rb.GetAcceleration() * dt;
    vel *= (1.0f - rb.GetDrag() * dt);
    rb.SetVelocity(vel);
    transform.position += vel * dt;
    rb.ClearForces();

    if (!m_Registry->HasComponent<ColliderComponent>(entity)) return;
    const auto& colA = m_Registry->GetComponent<ColliderComponent>(entity);
    if (colA.IsTrigger()) return;

    Layer layerA = Layer::Foreground;
    if (m_Registry->HasComponent<SpriteComponent2D>(entity)) {
        layerA = m_Registry->GetComponent<SpriteComponent2D>(entity).layer;
    }

    for (EntityID other : m_Registry->ViewPhysicsObjects()) {
        if (other == entity || !m_Registry->IsAlive(other)) continue;
        if (!m_Registry->HasComponent<ColliderComponent>(other) || !m_Registry->HasComponent<TransformComponent>(other)) continue;

        const auto& colB = m_Registry->GetComponent<ColliderComponent>(other);
        if ((colA.GetLayerMask() & (1u << colB.GetLayer())) == 0 ||
            (colB.GetLayerMask() & (1u << colA.GetLayer())) == 0) continue;

        glm::vec2 normal(0.0f);
        float depth = 0.0f;
        if (!CalculateManifold(entity, other, normal, depth)) continue;

        // Apply any overlapping Physics Effector during client-side prediction replay too
        if (m_Registry->HasComponent<EffectorComponent>(other)) {
            ApplyEffectorToBody(*m_Registry, other, entity, dt);
        }

        if (colB.IsTrigger()) continue;

        if (m_PlayersTransparent && layerA == Layer::Player) {
            Layer layerB = Layer::Foreground;
            if (m_Registry->HasComponent<SpriteComponent2D>(other)) {
                layerB = m_Registry->GetComponent<SpriteComponent2D>(other).layer;
            }
            if (layerB == Layer::Player) continue;
        }

        transform.position += normal * depth;

        if (rb.GetType() == BodyType::Dynamic) {
            glm::vec2 vA = rb.GetVelocity();
            glm::vec2 vB(0.0f);
            float eB = 0.0f;
            if (m_Registry->HasComponent<RigidBodyComponent>(other)) {
                const auto& rbB = m_Registry->GetComponent<RigidBodyComponent>(other);
                if (rbB.GetType() != BodyType::Static) vB = rbB.GetVelocity();
                eB = rbB.GetElasticity();
            }
            const float vDot = glm::dot(vA - vB, normal);
            if (vDot < 0.0f) {
                const float e = std::max(rb.GetElasticity(), eB);
                rb.SetVelocity(vA - (1.0f + e) * vDot * normal);
            }
        }
    }

    // Resolve against Auto-Merged Tilemap Colliders (0ms client-side prediction parity!)
    ResolveBodyAgainstTilemaps(*m_Registry, entity);
}

void PhysicsSystem::Shutdown() {
    if (m_Quadtree) m_Quadtree->Clear();
    m_Collisions.clear();
    m_PreviousCollisions.clear();
    m_Begun.clear();
    m_Ended.clear();
}

bool PhysicsSystem::CalculateManifold(EntityID a, EntityID b, glm::vec2& outNormal, float& outDepth) {
    if (!m_Registry) return false;
    const auto& colA = m_Registry->GetComponent<ColliderComponent>(a);
    const auto& transA = m_Registry->GetComponent<TransformComponent>(a);
    const auto& colB = m_Registry->GetComponent<ColliderComponent>(b);
    const auto& transB = m_Registry->GetComponent<TransformComponent>(b);

    auto boundsA = colA.GetBounds(transA);
    auto boundsB = colB.GetBounds(transB);

    float overlapX = std::min(boundsA.maxX - boundsB.minX, boundsB.maxX - boundsA.minX);
    if (overlapX <= 0) return false;
    
    float overlapY = std::min(boundsA.maxY - boundsB.minY, boundsB.maxY - boundsA.minY);
    if (overlapY <= 0) return false;
    
    if (overlapX < overlapY) {
        outDepth = overlapX;
        // Pushes A safely outside logically
        outNormal = (boundsA.minX < boundsB.minX) ? glm::vec2(-1.0f, 0.0f) : glm::vec2(1.0f, 0.0f);
    } else {
        outDepth = overlapY;
        outNormal = (boundsA.minY < boundsB.minY) ? glm::vec2(0.0f, -1.0f) : glm::vec2(0.0f, 1.0f);
    }

    return true;
}

void PhysicsSystem::CheckCollisions() {
    m_PreviousCollisions = m_Collisions;
    m_Collisions.clear();
    m_Begun.clear();
    m_Ended.clear();
    if (!m_Registry) return;

    std::vector<EntityID> colliders = m_Registry->ViewPhysicsObjects();

    if (m_Quadtree) {
        m_Quadtree->Clear();

        // 1. Re-build tree dynamically
        for (auto e : colliders) {
            m_Quadtree->Insert(e, m_Registry);
        }
    }

    std::vector<EntityID> potentialCollisions;
    
    // 2. Query against populated tree
    for (size_t i = 0; i < colliders.size(); ++i) {
        
        potentialCollisions.clear();
        m_Quadtree->Retrieve(potentialCollisions, colliders[i], m_Registry);

        for (size_t j = 0; j < potentialCollisions.size(); ++j) {
            // ID ordering technique solves 'duplicate/self' pair handling intrinsically
            if (colliders[i] < potentialCollisions[j]) {
                glm::vec2 normal;
                float depth;
                if (CalculateManifold(colliders[i], potentialCollisions[j], normal, depth)) {
                    
                    const auto& colA = m_Registry->GetComponent<ColliderComponent>(colliders[i]);
                    const auto& colB = m_Registry->GetComponent<ColliderComponent>(potentialCollisions[j]);

                    uint32_t layerBitA = 1u << (colA.GetLayer() & 31);
                    uint32_t layerBitB = 1u << (colB.GetLayer() & 31);

                    if ((colA.GetLayerMask() & layerBitB) != 0 && (colB.GetLayerMask() & layerBitA) != 0) {
                        m_Collisions.push_back({colliders[i], potentialCollisions[j], normal, depth});
                    }
                }
            }
        }
    }

    // 3. Detect contacts between physics bodies and Auto-Merged Tilemap Colliders (for OnCollisionEnter/Exit)
    m_Registry->ForEachAlive([&](EntityID tmEnt) {
        if (!m_Registry->HasComponent<TilemapComponent>(tmEnt) || !m_Registry->HasComponent<TransformComponent>(tmEnt)) return;
        const auto& tm = m_Registry->GetComponent<TilemapComponent>(tmEnt);
        if (!tm.enabled || !tm.generateColliders) return;
        tm.RebuildMergedColliders();
        if (tm.mergedColliders.empty()) return;

        const glm::vec2 origin = m_Registry->GetComponent<TransformComponent>(tmEnt).GetWorldPosition();
        const uint32_t tmLayerBit = 1u << (tm.physicsLayer & 31);

        for (EntityID bodyEnt : colliders) {
            if (bodyEnt == tmEnt) continue;
            const auto& colA = m_Registry->GetComponent<ColliderComponent>(bodyEnt);
            const uint32_t layerBitA = 1u << (colA.GetLayer() & 31);
            if ((colA.GetLayerMask() & tmLayerBit) == 0 || (tm.layerMask & layerBitA) == 0) continue;

            const auto boundsA = colA.GetBounds(m_Registry->GetComponent<TransformComponent>(bodyEnt));
            for (const auto& rect : tm.mergedColliders) {
                glm::vec2 normal;
                float depth;
                if (IntersectAABBManifold(boundsA, TilemapComponent::RectToWorldAABB(rect, origin), normal, depth)) {
                    const EntityID first = std::min(bodyEnt, tmEnt);
                    const EntityID second = std::max(bodyEnt, tmEnt);
                    m_Collisions.push_back({ first, second, (first == bodyEnt) ? normal : -normal, depth });
                    break; // One contact event per (body, tilemap) pair
                }
            }
        }
    });
}

bool PhysicsSystem::HasCollision(EntityID obj) const {
    for (const auto& ev : m_Collisions) {
        if (ev.a == obj || ev.b == obj) return true;
    }
    return false;
}

bool PhysicsSystem::IsColliding(EntityID a, EntityID b) const {
    for (const auto& ev : m_Collisions) {
        if ((ev.a == a && ev.b == b) || (ev.a == b && ev.b == a)) return true;
    }
    return false;
}

void PhysicsSystem::DispatchEvents() {
    if (!m_Registry) return;

    // Execute OnTriggerEnter by checking strictly for totally new overlap instances
    for (const auto& ev : m_Collisions) {
        auto it = std::find(m_PreviousCollisions.begin(), m_PreviousCollisions.end(), ev);
        if (it == m_PreviousCollisions.end()) {
            m_Begun.push_back(ev);
            if (m_Registry->HasComponent<ColliderComponent>(ev.a)) {
                auto& colA = m_Registry->GetComponent<ColliderComponent>(ev.a);
                if (colA.IsTrigger()) {
                    auto& cb = colA.GetOnTriggerEnter();
                    if (cb) cb(ev.a, ev.b);
                }
            }
            if (m_Registry->HasComponent<ColliderComponent>(ev.b)) {
                auto& colB = m_Registry->GetComponent<ColliderComponent>(ev.b);
                if (colB.IsTrigger()) {
                    auto& cb = colB.GetOnTriggerEnter();
                    if (cb) cb(ev.b, ev.a);
                }
            }
        }
    }

    // Execute OnTriggerExit checking for expired overlaps missing from current frame
    for (const auto& ev : m_PreviousCollisions) {
        auto it = std::find(m_Collisions.begin(), m_Collisions.end(), ev);
        if (it == m_Collisions.end()) {
            m_Ended.push_back(ev);
            if (m_Registry->HasComponent<ColliderComponent>(ev.a)) {
                auto& colA = m_Registry->GetComponent<ColliderComponent>(ev.a);
                if (colA.IsTrigger()) {
                    auto& cb = colA.GetOnTriggerExit();
                    if (cb) cb(ev.a, ev.b);
                }
            }
            if (m_Registry->HasComponent<ColliderComponent>(ev.b)) {
                auto& colB = m_Registry->GetComponent<ColliderComponent>(ev.b);
                if (colB.IsTrigger()) {
                    auto& cb = colB.GetOnTriggerExit();
                    if (cb) cb(ev.b, ev.a);
                }
            }
        }
    }
}

bool PhysicsSystem::HasSolidCollision(EntityID obj) const {
    if (!m_Registry) return false;
    const auto& objCol = m_Registry->GetComponent<ColliderComponent>(obj);
    if (objCol.IsTrigger()) return false;

    for (const auto& ev : m_Collisions) {
        if (ev.a == obj && !m_Registry->GetComponent<ColliderComponent>(ev.b).IsTrigger()) return true;
        if (ev.b == obj && !m_Registry->GetComponent<ColliderComponent>(ev.a).IsTrigger()) return true;
    }
    return false;
}

std::vector<EntityID> PhysicsSystem::GetOverlappingTriggers(EntityID obj) const {
    std::vector<EntityID> triggers;
    if (!m_Registry) return triggers;
    for (const auto& ev : m_Collisions) {
        if (ev.a == obj && m_Registry->GetComponent<ColliderComponent>(ev.b).IsTrigger()) triggers.push_back(ev.b);
        if (ev.b == obj && m_Registry->GetComponent<ColliderComponent>(ev.a).IsTrigger()) triggers.push_back(ev.a);
    }
    return triggers;
}

const std::vector<CollisionEvent>& PhysicsSystem::GetCollisions() const {
    return m_Collisions;
}

// -------------------------------------------------------------
// Core Raycasting Algorithm (Slab Method natively parsing intersections seamlessly)
// -------------------------------------------------------------
static bool RayIntersectAABB(glm::vec2 start, glm::vec2 dir, float length, const ColliderComponent::AABB& aabb, float& out_t, glm::vec2& out_normal) {
    float tmin = 0.0f;
    float tmax = length;
    glm::vec2 normal(0.0f);
    
    // X Axis computation
    if (std::abs(dir.x) < 1e-6f) {
        if (start.x < aabb.minX || start.x > aabb.maxX) return false;
    } else {
        float invD = 1.0f / dir.x;
        float t1 = (aabb.minX - start.x) * invD;
        float t2 = (aabb.maxX - start.x) * invD;
        float sign = invD < 0.0f ? -1.0f : 1.0f;
        if (t1 > t2) std::swap(t1, t2);
        
        if (t1 > tmin) { tmin = t1; normal = glm::vec2(-sign, 0.0f); }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return false;
    }
    
    // Y Axis computation
    if (std::abs(dir.y) < 1e-6f) {
        if (start.y < aabb.minY || start.y > aabb.maxY) return false;
    } else {
        float invD = 1.0f / dir.y;
        float t1 = (aabb.minY - start.y) * invD;
        float t2 = (aabb.maxY - start.y) * invD;
        float sign = invD < 0.0f ? -1.0f : 1.0f;
        if (t1 > t2) std::swap(t1, t2);
        
        if (t1 > tmin) { tmin = t1; normal = glm::vec2(0.0f, -sign); }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return false;
    }
    
    out_t = tmin;
    out_normal = normal;
    return true;
}

bool PhysicsSystem::Raycast(const glm::vec2& start, const glm::vec2& dir, float length, RaycastHit& outHit, uint32_t layerMask, EntityID ignoreEntity, bool hitTriggers, const std::vector<std::string>* allowedCategories) const {
    outHit.hit = false;
    outHit.distance = length;

    if (!m_Registry) return false;

    // Normalizing trajectory implicitly ensuring accurate metrics distances
    glm::vec2 ndir = glm::normalize(dir);

    // Simplistic loop over all actively tracked objects 
    // Quadtree optimization could be hooked here specifically later!
    for (EntityID e : m_Registry->ViewPhysicsObjects()) {
        
        if (e == ignoreEntity) continue;
        
        const auto& col = m_Registry->GetComponent<ColliderComponent>(e);
        const auto& trans = m_Registry->GetComponent<TransformComponent>(e);

        if (!hitTriggers && col.IsTrigger()) continue;

        if (allowedCategories && !allowedCategories->empty()) {
            const std::string& catName = m_Registry->GetCategoryName(e);
            if (std::find(allowedCategories->begin(), allowedCategories->end(), catName) == allowedCategories->end()) {
                continue;
            }
        }

        uint32_t colLayerBit = 1u << (col.GetLayer() & 31);
        if ((layerMask & colLayerBit) == 0) continue;

        float t;
        glm::vec2 nRaw;
        
        if (RayIntersectAABB(start, ndir, length, col.GetBounds(trans), t, nRaw)) {
            if (t < outHit.distance) {
                outHit.hit = true;
                outHit.distance = t;
                outHit.point = start + ndir * t;
                outHit.normal = nRaw;
                outHit.entity = e;
            }
        }
    }

    // Raycast against Auto-Merged Tilemap Colliders
    m_Registry->ForEachAlive([&](EntityID e) {
        if (e == ignoreEntity) return;
        if (!m_Registry->HasComponent<TilemapComponent>(e) || !m_Registry->HasComponent<TransformComponent>(e)) return;
        const auto& tm = m_Registry->GetComponent<TilemapComponent>(e);
        if (!tm.enabled || !tm.generateColliders) return;

        if (allowedCategories && !allowedCategories->empty()) {
            const std::string& catName = m_Registry->GetCategoryName(e);
            if (std::find(allowedCategories->begin(), allowedCategories->end(), catName) == allowedCategories->end()) {
                return;
            }
        }
        const uint32_t tmLayerBit = 1u << (tm.physicsLayer & 31);
        if ((layerMask & tmLayerBit) == 0) return;

        tm.RebuildMergedColliders();
        const glm::vec2 origin = m_Registry->GetComponent<TransformComponent>(e).GetWorldPosition();
        for (const auto& rect : tm.mergedColliders) {
            float t;
            glm::vec2 nRaw;
            if (RayIntersectAABB(start, ndir, length, TilemapComponent::RectToWorldAABB(rect, origin), t, nRaw)) {
                if (t < outHit.distance) {
                    outHit.hit = true;
                    outHit.distance = t;
                    outHit.point = start + ndir * t;
                    outHit.normal = nRaw;
                    outHit.entity = e;
                }
            }
        }
    });

    return outHit.hit;
}

bool PhysicsSystem::BoxCast(const glm::vec2& start, const glm::vec2& end, const glm::vec2& size, RaycastHit& outHit, uint32_t layerMask, EntityID ignoreEntity, bool hitTriggers) const {
    outHit.hit = false;
    glm::vec2 diff = end - start;
    float length = glm::length(diff);
    if (length < 1e-6f) return false;
    if (!m_Registry) return false;
    
    glm::vec2 ndir = diff / length;
    outHit.distance = length;

    for (EntityID e : m_Registry->ViewPhysicsObjects()) {
        if (e == ignoreEntity) continue;
        
        const auto& col = m_Registry->GetComponent<ColliderComponent>(e);
        const auto& trans = m_Registry->GetComponent<TransformComponent>(e);

        if (!hitTriggers && col.IsTrigger()) continue;

        uint32_t colLayerBit = 1u << (col.GetLayer() & 31);
        if ((layerMask & colLayerBit) == 0) continue;

        // Expand bounds by box half extents (Minkowski Sum)
        ColliderComponent::AABB bounds = col.GetBounds(trans);
        bounds.minX -= size.x * 0.5f;
        bounds.maxX += size.x * 0.5f;
        bounds.minY -= size.y * 0.5f;
        bounds.maxY += size.y * 0.5f;

        // Check if start is inside expanded bounds
        if (start.x >= bounds.minX && start.x <= bounds.maxX &&
            start.y >= bounds.minY && start.y <= bounds.maxY) {
            outHit.hit = true;
            outHit.distance = 0.0f;
            outHit.point = start;
            outHit.normal = glm::vec2(0.0f, 1.0f);
            outHit.entity = e;
            continue;
        }

        float t;
        glm::vec2 nRaw;
        if (RayIntersectAABB(start, ndir, length, bounds, t, nRaw)) {
            if (t < outHit.distance) {
                outHit.hit = true;
                outHit.distance = t;
                // Calculate actual surface contact point rather than the center of the box
                glm::vec2 boxCenter = start + ndir * t;
                outHit.point = boxCenter - glm::vec2(nRaw.x * size.x * 0.5f, nRaw.y * size.y * 0.5f);
                outHit.normal = nRaw;
                outHit.entity = e;
            }
        }
    }

    // BoxCast against Auto-Merged Tilemap Colliders
    m_Registry->ForEachAlive([&](EntityID e) {
        if (e == ignoreEntity) return;
        if (!m_Registry->HasComponent<TilemapComponent>(e) || !m_Registry->HasComponent<TransformComponent>(e)) return;
        const auto& tm = m_Registry->GetComponent<TilemapComponent>(e);
        if (!tm.enabled || !tm.generateColliders) return;
        const uint32_t tmLayerBit = 1u << (tm.physicsLayer & 31);
        if ((layerMask & tmLayerBit) == 0) return;

        tm.RebuildMergedColliders();
        const glm::vec2 origin = m_Registry->GetComponent<TransformComponent>(e).GetWorldPosition();
        for (const auto& rect : tm.mergedColliders) {
            ColliderComponent::AABB bounds = TilemapComponent::RectToWorldAABB(rect, origin);
            bounds.minX -= size.x * 0.5f;
            bounds.maxX += size.x * 0.5f;
            bounds.minY -= size.y * 0.5f;
            bounds.maxY += size.y * 0.5f;
            if (start.x >= bounds.minX && start.x <= bounds.maxX &&
                start.y >= bounds.minY && start.y <= bounds.maxY) {
                outHit.hit = true;
                outHit.distance = 0.0f;
                outHit.point = start;
                outHit.normal = glm::vec2(0.0f, 1.0f);
                outHit.entity = e;
                continue;
            }
            float t;
            glm::vec2 nRaw;
            if (RayIntersectAABB(start, ndir, length, bounds, t, nRaw) && t < outHit.distance) {
                outHit.hit = true;
                outHit.distance = t;
                glm::vec2 boxCenter = start + ndir * t;
                outHit.point = boxCenter - glm::vec2(nRaw.x * size.x * 0.5f, nRaw.y * size.y * 0.5f);
                outHit.normal = nRaw;
                outHit.entity = e;
            }
        }
    });
    return outHit.hit;
}

bool PhysicsSystem::CircleCast(const glm::vec2& start, const glm::vec2& end, float radius, RaycastHit& outHit, uint32_t layerMask, EntityID ignoreEntity, bool hitTriggers) const {
    outHit.hit = false;
    glm::vec2 diff = end - start;
    float length = glm::length(diff);
    if (length < 1e-6f) return false;
    if (!m_Registry) return false;
    
    glm::vec2 ndir = diff / length;
    outHit.distance = length;

    for (EntityID e : m_Registry->ViewPhysicsObjects()) {
        if (e == ignoreEntity) continue;
        
        const auto& col = m_Registry->GetComponent<ColliderComponent>(e);
        const auto& trans = m_Registry->GetComponent<TransformComponent>(e);

        if (!hitTriggers && col.IsTrigger()) continue;

        uint32_t colLayerBit = 1u << (col.GetLayer() & 31);
        if ((layerMask & colLayerBit) == 0) continue;

        ColliderComponent::AABB b = col.GetBounds(trans);
        
        // Distance from start to AABB
        float dx = std::max(0.0f, std::max(b.minX - start.x, start.x - b.maxX));
        float dy = std::max(0.0f, std::max(b.minY - start.y, start.y - b.maxY));
        if (dx*dx + dy*dy <= radius*radius) {
            outHit.hit = true;
            outHit.distance = 0.0f;
            outHit.point = start;
            outHit.normal = glm::vec2(0.0f, 1.0f);
            outHit.entity = e;
            continue;
        }

        float closestT = outHit.distance;
        bool gotHit = false;
        glm::vec2 hitNormal(0.0f);

        auto checkT = [&](float t, glm::vec2 n) {
            if (t >= 0.0f && t < closestT) {
                closestT = t;
                hitNormal = n;
                gotHit = true;
            }
        };

        // 4 Edges (shifted outward by radius)
        float tEdge;
        if (ndir.y < 0.0f) {
            tEdge = (b.maxY + radius - start.y) / ndir.y;
            if (tEdge >= 0.0f) {
                float px = start.x + ndir.x * tEdge;
                if (px >= b.minX && px <= b.maxX) checkT(tEdge, glm::vec2(0.0f, 1.0f));
            }
        }
        if (ndir.y > 0.0f) {
            tEdge = (b.minY - radius - start.y) / ndir.y;
            if (tEdge >= 0.0f) {
                float px = start.x + ndir.x * tEdge;
                if (px >= b.minX && px <= b.maxX) checkT(tEdge, glm::vec2(0.0f, -1.0f));
            }
        }
        if (ndir.x > 0.0f) {
            tEdge = (b.minX - radius - start.x) / ndir.x;
            if (tEdge >= 0.0f) {
                float py = start.y + ndir.y * tEdge;
                if (py >= b.minY && py <= b.maxY) checkT(tEdge, glm::vec2(-1.0f, 0.0f));
            }
        }
        if (ndir.x < 0.0f) {
            tEdge = (b.maxX + radius - start.x) / ndir.x;
            if (tEdge >= 0.0f) {
                float py = start.y + ndir.y * tEdge;
                if (py >= b.minY && py <= b.maxY) checkT(tEdge, glm::vec2(1.0f, 0.0f));
            }
        }

        // 4 Corner Circles
        glm::vec2 corners[4] = {
            glm::vec2(b.minX, b.minY),
            glm::vec2(b.maxX, b.minY),
            glm::vec2(b.minX, b.maxY),
            glm::vec2(b.maxX, b.maxY)
        };
        
        for (int i = 0; i < 4; ++i) {
            glm::vec2 m = start - corners[i];
            float B = glm::dot(m, ndir);
            float C = glm::dot(m, m) - radius * radius;
            if (C > 0.0f && B > 0.0f) continue;
            float discr = B * B - C;
            if (discr >= 0.0f) {
                float tCirc = -B - std::sqrt(discr);
                if (tCirc >= 0.0f) {
                    glm::vec2 nCirc = glm::normalize(start + ndir * tCirc - corners[i]);
                    checkT(tCirc, nCirc);
                }
            }
        }

        if (gotHit) {
            outHit.hit = true;
            outHit.distance = closestT;
            // Return exact surface contact point instead of circle center
            glm::vec2 circleCenter = start + ndir * closestT;
            outHit.point = circleCenter - hitNormal * radius;
            outHit.normal = hitNormal;
            outHit.entity = e;
        }
    }

    // CircleCast against Auto-Merged Tilemap Colliders
    m_Registry->ForEachAlive([&](EntityID e) {
        if (e == ignoreEntity) return;
        if (!m_Registry->HasComponent<TilemapComponent>(e) || !m_Registry->HasComponent<TransformComponent>(e)) return;
        const auto& tm = m_Registry->GetComponent<TilemapComponent>(e);
        if (!tm.enabled || !tm.generateColliders) return;
        const uint32_t tmLayerBit = 1u << (tm.physicsLayer & 31);
        if ((layerMask & tmLayerBit) == 0) return;

        tm.RebuildMergedColliders();
        const glm::vec2 origin = m_Registry->GetComponent<TransformComponent>(e).GetWorldPosition();
        for (const auto& rect : tm.mergedColliders) {
            const ColliderComponent::AABB b = TilemapComponent::RectToWorldAABB(rect, origin);
            const float cx = std::clamp(start.x, b.minX, b.maxX);
            const float cy = std::clamp(start.y, b.minY, b.maxY);
            if (glm::length(start - glm::vec2(cx, cy)) <= radius) {
                outHit.hit = true;
                outHit.distance = 0.0f;
                outHit.point = glm::vec2(cx, cy);
                outHit.normal = glm::vec2(0.0f, 1.0f);
                outHit.entity = e;
                return;
            }
            ColliderComponent::AABB exp = { b.minX - radius, b.minY - radius, b.maxX + radius, b.maxY + radius };
            float t;
            glm::vec2 nRaw;
            if (RayIntersectAABB(start, ndir, length, exp, t, nRaw) && t < outHit.distance) {
                outHit.hit = true;
                outHit.distance = t;
                glm::vec2 circleCenter = start + ndir * t;
                outHit.point = circleCenter - nRaw * radius;
                outHit.normal = nRaw;
                outHit.entity = e;
            }
        }
    });
    return outHit.hit;
}
