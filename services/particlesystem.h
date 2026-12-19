#pragma once

#include <cstdint>
#include <vector>
#include <glm/vec2.hpp>
#include <glm/vec4.hpp>
#include "../objects/components/particlecomponent.h"

class Scene;

struct ParticleVertex {
    float x, y;         // World position
    float u, v;         // Local quad coord in [-1, 1]
    float r, g, b, a;   // RGBA color
    float shape;        // 0 = circle, 1 = square, 2 = spark
};

// Lightweight client-side 2D particle simulator & vertex batch builder (up to 4096 live particles).
class ParticleSystem {
public:
    static constexpr size_t kMaxParticles = 4096;

    void Update(Scene* scene, float dt);
    void Clear();

    // Emit from a full ParticleComponent config at world position
    void SpawnBurst(const glm::vec2& worldPos, const ParticleComponent& cfg, int count);

    // Emit from a network ParticleBurstPacket or quick one-liner
    void SpawnQuickBurst(const glm::vec2& worldPos,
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
                         bool additive);

    // Build GPU vertex buffers split into alpha-blended and additive batches
    void BuildBatches(std::vector<ParticleVertex>& outAlpha,
                      std::vector<ParticleVertex>& outAdditive) const;

    size_t ActiveCount() const { return m_Particles.size(); }

private:
    struct Particle {
        glm::vec2 pos{0.0f};
        glm::vec2 vel{0.0f};
        float age = 0.0f;
        float lifetime = 0.5f;
        float gravity = 0.0f;
        float drag = 0.0f;
        float sizeStart = 0.2f;
        float sizeEnd = 0.04f;
        glm::vec4 colorStart{1.0f};
        glm::vec4 colorEnd{1.0f, 1.0f, 1.0f, 0.0f};
        uint8_t shape = 0;
        bool additive = true;
    };

    float Rand01();
    float RandRange(float lo, float hi);
    void PushParticle(const Particle& p);

    std::vector<Particle> m_Particles;
    uint32_t m_RngState = 0x9E3779B9u;
};
