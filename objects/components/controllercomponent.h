#pragma once

#include <cstdint>

// How a player moves. Clients predict movement from these settings, so they stay responsive.
struct ControllerComponent
{
    enum class Type : uint8_t
    {
        Platformer, // A/D and Space
        TopDown,    // W/A/S/D
        None        // scripts on the server move the player; not predicted
    };
    Type type = Type::Platformer;
    float speed = 5.0f;
    float jump = 18.0f;
    bool freeze = false; // F turns the player into a platform
};
