#pragma once

#include <glm/glm.hpp>

struct Light2DComponent {
    bool enabled = true;
    glm::vec3 color{1.0f, 0.85f, 0.55f}; // Linear/sRGB 0..1 light tint
    float intensity = 1.4f;              // 0..5 brightness multiplier
    float radius = 6.0f;                 // World-unit light reach
    float falloff = 1.6f;                // Attenuation curve exponent (0.5..4.0)
    float innerAngleDeg = 360.0f;        // 360 = point light; <360 = spotlight inner cone
    float outerAngleDeg = 360.0f;        // 360 = point light; <360 = spotlight outer cone
    float flicker = 0.0f;                // 0..0.6 subtle animated torch/neon flicker
    float glow = 0.22f;                  // 0..1 volumetric additive halo strength
    glm::vec2 localOffset{0.0f, 0.0f};   // Offset relative to entity Transform center
};
