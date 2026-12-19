#pragma once

#include <glm/vec2.hpp>
#include <cstdint>
#include <string>
#include <vector>

struct RaycastEntry {
    std::string name = "ray_1";
    glm::vec2 offset = {0.0f, 0.0f};
    glm::vec2 direction = {1.0f, 0.0f};
    float length = 3.0f;
    bool rotateWithEntity = true;
    bool hitTriggers = false;
    bool enabled = true;
    uint32_t layerMask = 0xFFFFFFFF;
};

struct RaycastComponent {
    std::vector<RaycastEntry> raycasts;
};
