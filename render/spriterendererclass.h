#pragma once

#include <glm/glm.hpp>
#include <vector>
#include "../assets/assetdatastruct.h"
#include "../services/particlesystem.h"


struct Light2DGPU {
    glm::vec2 position{0.0f, 0.0f};
    float radius = 6.0f;
    float falloff = 1.6f;
    glm::vec3 color{1.0f, 0.85f, 0.55f};
    float intensity = 1.4f;
    glm::vec2 direction{0.0f, 1.0f};
    float cosInner = -1.0f;
    float cosOuter = -1.0f;
};

class SpriteRendererClass
{
public:
    static constexpr int kMaxLights2D = 32;

    bool Initialize();
    void Shutdown();

    void SetLightingState(bool enabled,
                          const glm::vec3& ambientColor,
                          float ambientIntensity,
                          const std::vector<Light2DGPU>& lights);

    void DrawSprite(const TextureGPU& texture,
                    const SpriteFrame& frame,
                    const glm::mat4& model,
                    const glm::mat4& vp);

    void DrawDebugRect(const glm::mat4& mvp, const glm::vec3& color);
    void DrawDebugLine(const glm::mat4& mvp, const glm::vec3& color);
    void DrawParticles(const glm::mat4& vp, const std::vector<ParticleVertex>& vertices, bool additive);

private:
    void SetupQuad();
    void SetupShader();
    void SetupDebugQuad();
    void SetupDebugLine();
    void SetupDebugShader();
    void SetupParticles();

private:
    unsigned int m_VAO = 0;
    unsigned int m_VBO = 0;
    unsigned int m_EBO = 0;
    unsigned int m_Shader = 0;

    int m_LocMVP = -1;
    int m_LocModel = -1;
    int m_LocTexture = -1;
    int m_LocLightingEnabled = -1;
    int m_LocAmbientColor = -1;
    int m_LocAmbientIntensity = -1;
    int m_LocLightCount = -1;
    int m_LocLightPosRadFall = -1;
    int m_LocLightColorInt = -1;
    int m_LocLightDirSpot = -1;

    unsigned int m_DebugVAO = 0;
    unsigned int m_DebugVBO = 0;
    unsigned int m_DebugShader = 0;

    unsigned int m_DebugLineVAO = 0;
    unsigned int m_DebugLineVBO = 0;

    unsigned int m_ParticleVAO = 0;
    unsigned int m_ParticleVBO = 0;
    unsigned int m_ParticleShader = 0;

    bool m_Initialized = false;

};
