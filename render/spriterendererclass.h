#pragma once

#include <glm/glm.hpp>
#include <vector>
#include "../assets/assetdatastruct.h"
#include "../services/particlesystem.h"


class SpriteRendererClass
{
public:
    bool Initialize();
    void Shutdown();

    void DrawSprite(const TextureGPU& texture,
                    const SpriteFrame& frame,
                    const glm::mat4& mvp);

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
