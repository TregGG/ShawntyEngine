#pragma once

#include <cmath>
#include <cstdint>
#include <string>
#include <glm/vec2.hpp>

// Tick-deterministic moving platform / oscillating obstacle component.
// Evaluated identically from the network tick (tick / 60.0) on both server and client
// for 0ms prediction on moving platforms, doors, orbiting hazards, and spinning blades,
// with optional automatic horizontal/vertical carrying of Dynamic bodies standing on top.
struct MoverComponent {
    enum class Mode : uint8_t {
        PingPong = 0, // Smooth sine oscillation: anchor + offset * sin(t * speed + phase)
        Linear = 1,   // Constant-speed triangle back-and-forth between anchor - offset and anchor + offset
        Orbit = 2,    // Elliptical / circular orbit: anchor + (offset.x * cos, offset.y * sin)
    };

    bool enabled = true;
    Mode mode = Mode::PingPong;
    glm::vec2 anchor = {0.0f, 0.0f};
    bool hasAnchor = false;
    glm::vec2 offset = {4.0f, 0.0f};
    float speed = 1.0f;
    float phase = 0.0f;
    float spinSpeed = 0.0f;
    float baseRotation = 0.0f;
    bool carryBodies = true;

    glm::vec2 EvaluatePosition(double timeSec) const {
        const double angle = timeSec * static_cast<double>(speed) + static_cast<double>(phase);
        if (mode == Mode::Orbit) {
            return {
                anchor.x + offset.x * static_cast<float>(std::cos(angle)),
                anchor.y + offset.y * static_cast<float>(std::sin(angle)),
            };
        }
        if (mode == Mode::Linear) {
            constexpr double kTwoOverPi = 0.63661977236758134308;
            const float tri = static_cast<float>(kTwoOverPi * std::asin(std::sin(angle)));
            return anchor + offset * tri;
        }
        return anchor + offset * static_cast<float>(std::sin(angle));
    }

    float EvaluateRotation(double timeSec) const {
        return baseRotation + static_cast<float>(timeSec * static_cast<double>(spinSpeed));
    }

    static const char* ModeToString(Mode m) {
        switch (m) {
            case Mode::Linear:   return "linear";
            case Mode::Orbit:    return "orbit";
            case Mode::PingPong:
            default:             return "pingpong";
        }
    }

    static Mode ModeFromString(const std::string& s) {
        if (s == "linear") return Mode::Linear;
        if (s == "orbit")  return Mode::Orbit;
        return Mode::PingPong;
    }
};
