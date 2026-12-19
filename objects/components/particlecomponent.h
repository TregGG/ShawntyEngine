#pragma once

#include <cstdint>
#include <string>
#include <glm/vec2.hpp>
#include <glm/vec4.hpp>

// Client-simulated 0ms 2D particle emitter component.
// Attach to any entity for fire, smoke, thruster exhaust, sparkles, or trigger bursts from Python.
struct ParticleComponent {
    enum class Shape : uint8_t {
        Circle = 0, // Soft glowing disc
        Square = 1, // Crisp retro pixel quad
        Spark  = 2, // Sharp diamond star / spark
    };

    bool enabled = true;
    bool emitting = true;       // Continuous emission when true; burst-only when false
    float emitRate = 22.0f;     // Particles per second
    int burstCount = 16;        // Default count for burst() or burstOnStart
    bool burstOnStart = false;

    float lifetimeMin = 0.25f;
    float lifetimeMax = 0.65f;
    float speedMin = 1.5f;
    float speedMax = 4.5f;
    float angleDeg = 90.0f;     // Emission center angle in degrees (90 = up, 0 = right)
    float spreadDeg = 60.0f;    // Cone spread in degrees (360 = full radial burst)
    float gravity = -6.0f;      // Vertical acceleration in world units/s^2
    float drag = 1.2f;          // Velocity damping per second

    float sizeStart = 0.24f;
    float sizeEnd = 0.04f;
    glm::vec4 colorStart = {1.0f, 0.85f, 0.3f, 1.0f};
    glm::vec4 colorEnd   = {1.0f, 0.32f, 0.2f, 0.0f};

    Shape shape = Shape::Circle;
    bool additive = true;       // Additive glow blending vs standard alpha blending
    glm::vec2 localOffset = {0.0f, 0.0f};
    float spawnRadius = 0.12f;

    // Runtime client-only accumulator (never serialized)
    float emitAccumulator = 0.0f;
    bool started = false;

    static const char* ShapeToString(Shape s) {
        switch (s) {
            case Shape::Square: return "square";
            case Shape::Spark:  return "spark";
            case Shape::Circle:
            default:            return "circle";
        }
    }

    static Shape ShapeFromString(const std::string& s) {
        if (s == "square") return Shape::Square;
        if (s == "spark")  return Shape::Spark;
        return Shape::Circle;
    }
};
