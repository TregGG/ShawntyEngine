#pragma once

#include <glm/glm.hpp>

struct ParallaxComponent {
    bool enabled = true;
    glm::vec2 factor{0.5f, 0.25f};     // 0 = pinned to camera/sky, 1 = normal world speed
    bool repeatX = false;              // Infinite seamless horizontal tiling across viewport
    bool repeatY = false;              // Infinite seamless vertical tiling across viewport
    glm::vec2 autoScroll{0.0f, 0.0f};  // Continuous world-units/sec drift (clouds, starfields)
    int sortOrder = -10;               // Depth tie-breaker within layer (negative = further back)
};
