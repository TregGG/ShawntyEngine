#include "particlesystem.h"
#include "../levels/scene.h"

#include <algorithm>
#include <cmath>

namespace {
constexpr float kDegToRad = 3.14159265358979323846f / 180.0f;
}

float ParticleSystem::Rand01() {
    uint32_t x = m_RngState;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    m_RngState = x ? x : 0xA3C59AC3u;
    return static_cast<float>(m_RngState & 0x00FFFFFFu) / static_cast<float>(0x01000000u);
}

float ParticleSystem::RandRange(float lo, float hi) {
    if (hi <= lo) return lo;
    return lo + (hi - lo) * Rand01();
}

void ParticleSystem::PushParticle(const Particle& p) {
    if (m_Particles.size() >= kMaxParticles) {
        // Overwrite oldest particle slot in O(1) via swap-pop
        m_Particles[0] = p;
        return;
    }
    m_Particles.push_back(p);
}

void ParticleSystem::Clear() {
    m_Particles.clear();
}

void ParticleSystem::SpawnBurst(const glm::vec2& worldPos, const ParticleComponent& cfg, int count) {
    const int n = std::clamp(count, 1, 256);
    const float ltMin = std::max(0.05f, cfg.lifetimeMin);
    const float ltMax = std::max(ltMin, cfg.lifetimeMax);
    const float spMin = std::max(0.0f, cfg.speedMin);
    const float spMax = std::max(spMin, cfg.speedMax);
    const float halfSpread = std::clamp(cfg.spreadDeg, 0.0f, 360.0f) * 0.5f;
    const float radius = std::max(0.0f, cfg.spawnRadius);

    for (int i = 0; i < n; ++i) {
        const float deg = cfg.angleDeg + RandRange(-halfSpread, halfSpread);
        const float rad = deg * kDegToRad;
        const float spd = RandRange(spMin, spMax);

        glm::vec2 jitter(0.0f);
        if (radius > 0.0001f) {
            const float a = RandRange(0.0f, 6.2831853f);
            const float r = std::sqrt(Rand01()) * radius;
            jitter = {std::cos(a) * r, std::sin(a) * r};
        }

        Particle p;
        p.pos = worldPos + jitter;
        p.vel = {std::cos(rad) * spd, std::sin(rad) * spd};
        p.age = 0.0f;
        p.lifetime = RandRange(ltMin, ltMax);
        p.gravity = cfg.gravity;
        p.drag = std::max(0.0f, cfg.drag);
        p.sizeStart = std::max(0.01f, cfg.sizeStart);
        p.sizeEnd = std::max(0.0f, cfg.sizeEnd);
        p.colorStart = cfg.colorStart;
        p.colorEnd = cfg.colorEnd;
        p.shape = static_cast<uint8_t>(cfg.shape);
        p.additive = cfg.additive;
        PushParticle(p);
    }
}

void ParticleSystem::SpawnQuickBurst(const glm::vec2& worldPos,
                                     int count,
                                     float speed,
                                     float angleDeg,
                                     float spreadDeg,
                                     float gravity,
                                     float sizeStart,
                                     float sizeEnd,
                                     float lifetime,
                                     const glm::vec4& colorStart,
                                     const glm::vec4& colorEnd,
                                     ParticleComponent::Shape shape,
                                     bool additive) {
    ParticleComponent cfg;
    cfg.speedMin = std::max(0.0f, speed * 0.45f);
    cfg.speedMax = std::max(cfg.speedMin, speed * 1.15f);
    cfg.angleDeg = angleDeg;
    cfg.spreadDeg = spreadDeg;
    cfg.gravity = gravity;
    cfg.drag = 1.4f;
    cfg.sizeStart = std::max(0.02f, sizeStart);
    cfg.sizeEnd = std::max(0.0f, sizeEnd);
    cfg.lifetimeMin = std::max(0.06f, lifetime * 0.65f);
    cfg.lifetimeMax = std::max(cfg.lifetimeMin, lifetime * 1.25f);
    cfg.colorStart = colorStart;
    cfg.colorEnd = colorEnd;
    cfg.shape = shape;
    cfg.additive = additive;
    cfg.spawnRadius = 0.1f;
    SpawnBurst(worldPos, cfg, count);
}

void ParticleSystem::Update(Scene* scene, float rawDt) {
    const float dt = std::clamp(rawDt, 0.0f, 0.05f);
    if (dt <= 0.0f) return;

    // 1. Step live particles
    for (size_t i = 0; i < m_Particles.size();) {
        Particle& p = m_Particles[i];
        p.age += dt;
        if (p.age >= p.lifetime) {
            p = m_Particles.back();
            m_Particles.pop_back();
            continue;
        }
        p.vel.y += p.gravity * dt;
        if (p.drag > 0.0f) {
            const float damp = std::max(0.0f, 1.0f - p.drag * dt);
            p.vel *= damp;
        }
        p.pos += p.vel * dt;
        ++i;
    }

    if (!scene) return;

    // 2. Tick scene ParticleComponent emitters
    scene->registry.ForEachAlive([&](EntityID eid) {
        if (!scene->registry.HasComponent<ParticleComponent>(eid)) return;
        auto& em = scene->registry.GetComponent<ParticleComponent>(eid);
        if (!em.enabled) return;

        glm::vec2 basePos(0.0f);
        float rot = 0.0f;
        if (scene->registry.HasComponent<TransformComponent>(eid)) {
            const auto& tr = scene->registry.GetComponent<TransformComponent>(eid);
            basePos = tr.GetWorldPosition();
            rot = tr.rotation;
        }
        const float c = std::cos(rot);
        const float s = std::sin(rot);
        const glm::vec2 worldOffset(em.localOffset.x * c - em.localOffset.y * s,
                                    em.localOffset.x * s + em.localOffset.y * c);
        const glm::vec2 origin = basePos + worldOffset;

        if (!em.started) {
            em.started = true;
            if (em.burstOnStart && em.burstCount > 0) {
                SpawnBurst(origin, em, em.burstCount);
            }
        }

        if (em.emitting && em.emitRate > 0.0f) {
            em.emitAccumulator += std::min(em.emitRate, 240.0f) * dt;
            const int toSpawn = static_cast<int>(em.emitAccumulator);
            if (toSpawn > 0) {
                em.emitAccumulator -= static_cast<float>(toSpawn);
                SpawnBurst(origin, em, std::min(toSpawn, 32));
            }
        }
    });
}

void ParticleSystem::BuildBatches(std::vector<ParticleVertex>& outAlpha,
                                  std::vector<ParticleVertex>& outAdditive) const {
    outAlpha.clear();
    outAdditive.clear();
    if (m_Particles.empty()) return;

    outAlpha.reserve(m_Particles.size() * 6);
    outAdditive.reserve(m_Particles.size() * 6);

    for (const Particle& p : m_Particles) {
        const float t = std::clamp(p.age / std::max(0.001f, p.lifetime), 0.0f, 1.0f);
        const float half = 0.5f * (p.sizeStart + (p.sizeEnd - p.sizeStart) * t);
        if (half <= 0.001f) continue;

        const glm::vec4 col = p.colorStart + (p.colorEnd - p.colorStart) * t;
        if (col.a <= 0.004f) continue;

        const float x0 = p.pos.x - half;
        const float x1 = p.pos.x + half;
        const float y0 = p.pos.y - half;
        const float y1 = p.pos.y + half;
        const float sh = static_cast<float>(p.shape);

        auto& dst = p.additive ? outAdditive : outAlpha;
        dst.push_back({x0, y0, -1.0f, -1.0f, col.r, col.g, col.b, col.a, sh});
        dst.push_back({x1, y0,  1.0f, -1.0f, col.r, col.g, col.b, col.a, sh});
        dst.push_back({x1, y1,  1.0f,  1.0f, col.r, col.g, col.b, col.a, sh});
        dst.push_back({x1, y1,  1.0f,  1.0f, col.r, col.g, col.b, col.a, sh});
        dst.push_back({x0, y1, -1.0f,  1.0f, col.r, col.g, col.b, col.a, sh});
        dst.push_back({x0, y0, -1.0f, -1.0f, col.r, col.g, col.b, col.a, sh});
    }
}
