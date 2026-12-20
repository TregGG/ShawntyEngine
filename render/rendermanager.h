#pragma once

#include <vector>
#include <glm/glm.hpp>

class Scene;
class Camera;
class ParticleSystem;
#include "spriterendererclass.h"

#include "../core/entityid.h"
#include "../assets/assetmanager.h"

class RenderManager
{
public:
    bool Initialize();
    void Shutdown();

    // called only by Game::SetScene
    void BindScene(Scene* scene);
    void SetParticleSystem(ParticleSystem* particles) { m_Particles = particles; }

    // frame lifecycle
    void BeginFrame();
    void Render();
    void EndFrame();

    // window resize hook
    void OnScreenChange(int width, int height);

private:
    void CollectRenderables();
    void CollectLights();
    void CollectDebugRenderables();
    void SubmitRenderables();
    void SubmitLightGlows();
    void SubmitParticles();
    void SubmitDebugRenderables();
    void RenderUI();

private:
    Scene*  m_Scene  = nullptr;   // non-owning
    Camera* m_Camera = nullptr;   // non-owning
    ParticleSystem* m_Particles = nullptr; // non-owning

    SpriteRendererClass m_SpriteRenderer;
    std::vector<ParticleVertex> m_ParticleAlpha;
    std::vector<ParticleVertex> m_ParticleAdditive;
    std::vector<ParticleVertex> m_LightGlowVerts;
    std::vector<Light2DGPU> m_ActiveLights;

    struct RenderEntry
    {
        glm::mat4 model;
        const SpriteSheetAsset* sheet;
        int frameIndex;
        Layer layer;
        int sortOrder;
    };
    
    struct DebugRenderEntry
    {
        glm::mat4 mvp;
        glm::vec3 color;
    };

    std::vector<RenderEntry> m_RenderQueue;
    std::vector<DebugRenderEntry> m_DebugQueue;
    std::vector<DebugRenderEntry> m_DebugLineQueue;

    int m_ViewportWidth  = 1;
    int m_ViewportHeight = 1;
};
