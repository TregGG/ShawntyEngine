#pragma once

#include <string>

// Data-driven audio source attached to a scene entity or prefab.
// On clients, playOnStart sources begin automatically when the scene enters.
struct AudioSourceComponent {
    std::string clip;            // Audio asset name (e.g. "bgm_sky", "coin", or "coin.wav")
    std::string bus = "sfx";     // "sfx" or "music"
    float volume = 0.8f;         // 0.0 .. 1.0
    float pitch = 1.0f;          // 0.25 .. 4.0
    bool loop = false;
    bool playOnStart = true;
    bool spatial = false;        // Attenuate volume based on distance to listener/camera
    float maxDistance = 24.0f;   // World units where spatial audio reaches silence
};
