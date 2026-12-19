#pragma once

#include <cstdint>
#include <string>
#include <glm/vec2.hpp>

// Data-driven physics zone / surface effector predicted identically on both server and client.
// Attach alongside a Collider (usually isTrigger: true) to create 0ms client-predicted
// trampolines, boost pads, wind tunnels, gravity wells, and slow/speed fields.
struct EffectorComponent {
    enum class Mode : uint8_t {
        Bounce = 0,  // Sets velocity along direction (trampoline / jump pad)
        Impulse = 1, // Rapid directional boost up to strength (boost strip / speed ring)
        Force = 2,   // Continuous directional acceleration while inside (wind / conveyor)
        Radial = 3,  // Radial push (>0 repulsor) or pull (<0 black hole / gravity well)
        Surface = 4, // Speed / drag modifier while inside (strength < 1 slows, > 1 speeds up)
    };

    bool enabled = true;
    Mode mode = Mode::Bounce;
    glm::vec2 direction = {0.0f, 1.0f};
    float strength = 21.0f;
    bool preservePerpendicular = true;
    uint32_t layerMask = 0xFFFFFFFF;

    static const char* ModeToString(Mode m) {
        switch (m) {
            case Mode::Impulse: return "impulse";
            case Mode::Force:   return "force";
            case Mode::Radial:  return "radial";
            case Mode::Surface: return "surface";
            case Mode::Bounce:
            default:            return "bounce";
        }
    }

    static Mode ModeFromString(const std::string& s) {
        if (s == "impulse") return Mode::Impulse;
        if (s == "force")   return Mode::Force;
        if (s == "radial")  return Mode::Radial;
        if (s == "surface") return Mode::Surface;
        return Mode::Bounce;
    }
};
