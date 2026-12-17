#pragma once

#include <cstdint>
#include <glm/vec2.hpp>
#include <GLFW/glfw3.h>

// The keys clients send to the server, one bit each. The order is part of the network protocol.
namespace PlayerKeys
{
    struct Key { int code; bool mouse; };
    inline constexpr Key kKeys[] = {
        {GLFW_KEY_SPACE, false}, {GLFW_KEY_W, false}, {GLFW_KEY_A, false}, {GLFW_KEY_D, false}, {GLFW_KEY_F, false},
        {GLFW_KEY_S, false}, {GLFW_KEY_Q, false}, {GLFW_KEY_E, false}, {GLFW_KEY_R, false},
        {GLFW_KEY_LEFT_SHIFT, false}, {GLFW_KEY_LEFT_CONTROL, false}, {GLFW_KEY_LEFT_ALT, false},
        {GLFW_KEY_ENTER, false}, {GLFW_KEY_TAB, false},
        {GLFW_KEY_UP, false}, {GLFW_KEY_DOWN, false}, {GLFW_KEY_LEFT, false}, {GLFW_KEY_RIGHT, false},
        {GLFW_KEY_1, false}, {GLFW_KEY_2, false}, {GLFW_KEY_3, false}, {GLFW_KEY_4, false}, {GLFW_KEY_5, false},
        {GLFW_MOUSE_BUTTON_LEFT, true}, {GLFW_MOUSE_BUTTON_RIGHT, true}, {GLFW_MOUSE_BUTTON_MIDDLE, true},
    };
    static_assert(sizeof(kKeys) / sizeof(kKeys[0]) <= 32);

    inline constexpr uint32_t kSpace = 1, kW = 2, kA = 4, kD = 8, kF = 16, kS = 32;

    // 0 if clients don't send this key
    inline uint32_t Bit(int code, bool mouse)
    {
        for (size_t i = 0; i < sizeof(kKeys) / sizeof(kKeys[0]); ++i)
            if (kKeys[i].code == code && kKeys[i].mouse == mouse) return 1u << i;
        return 0;
    }
}

// A player's input on the server
struct PlayerInput
{
    uint32_t down = 0;
    uint32_t pressed = 0;  // since scripts last ran
    uint32_t released = 0;
    glm::vec2 aim{0.0f};   // mouse position in the world

    void Apply(uint32_t buttons)
    {
        pressed |= buttons & ~down;
        released |= down & ~buttons;
        down = buttons;
    }
};
