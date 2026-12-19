#pragma once

#include <cstdint>
#include <string>
#include <vector>

// How a player moves. Clients predict movement from these settings, so they stay responsive.
struct ControllerComponent
{
    enum class Type : uint8_t
    {
        Platformer = 0, // A/D and Space
        TopDown = 1,    // W/A/S/D
        None = 2,       // scripts on the server move the player; not predicted
        Car = 3,        // W/S throttle & reverse, A/D steer, lateral grip/drift
        Spaceship = 4   // W/S thrust & brake, A/D rotate, inertial drift
    };
    Type type = Type::Platformer;

    // Core movement
    float speed = 5.0f;            // max speed / move speed (units/s)
    float acceleration = 0.0f;     // acceleration (units/s^2); in Platformer/TopDown 0 = instant
    float damping = 0.0f;          // deceleration/damping when releasing movement (Platformer/TopDown: 0 = instant stop; Car: rolling resistance; Spaceship: inertial damping)

    // Platformer jump & vertical physics
    float jump = 18.0f;            // platformer jump impulse
    float fallGravity = 1.0f;      // extra gravity multiplier while falling (vel.y < 0)
    float maxFallSpeed = 0.0f;     // terminal fall speed cap (0 = unlimited)
    float airControl = 1.0f;       // horizontal control multiplier while airborne (0..1+)
    float coyoteTime = 0.07f;      // seconds after leaving ground where jump is still allowed (~4 ticks at 60Hz)
    float groundCheckDist = 0.15f; // raycast distance below feet / above head
    // Empty = any solid collider counts as ground; non-empty = only entities with one of these category names
    std::vector<std::string> groundCategories;

    // Car & Spaceship steering, braking, reverse, grip
    float turnSpeed = 3.2f;        // radians/sec steering or rotation speed
    float grip = 6.0f;             // car lateral tire grip (lower = driftier)
    float brakeForce = 1.4f;       // car braking multiplier relative to acceleration
    float reverseFactor = 0.5f;    // car max reverse speed ratio & spaceship reverse thrust ratio
    float minSteerSpeed = 1.2f;    // car speed threshold for full steering (0 = turn in place)

    // Abilities
    bool freeze = false;           // F turns the player into a static platform
};
