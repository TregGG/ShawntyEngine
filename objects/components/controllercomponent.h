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
    float speed = 5.0f;         // max speed
    float jump = 18.0f;         // platformer jump impulse
    float acceleration = 14.0f; // car/spaceship thrust acceleration
    float turnSpeed = 3.2f;     // radians/sec steering or rotation speed
    float grip = 6.0f;          // car lateral tire grip (lower = driftier)
    bool freeze = false;        // F turns the player into a platform
    // Empty = any solid collider counts as ground; non-empty = only entities with one of these category names
    std::vector<std::string> groundCategories;
};
