#include "rendermanager.h"
#include "spriterendererclass.h"
#include "../objects/ui/uiobject.h"
#include<glad/glad.h>
#include "../levels/scene.h"
#define ENGINE_CLASS "RenderManager"
#include "../core/enginedebug.h"

#include <glm/gtc/matrix_transform.hpp>
#include <algorithm>



bool RenderManager::Initialize()
{
    return m_SpriteRenderer.Initialize();
}

void RenderManager::Shutdown()
{
    m_SpriteRenderer.Shutdown();
}

void RenderManager::BindScene(Scene* scene)
{
    m_Scene = scene;
    m_Camera = scene ? &scene->GetCamera() : nullptr;
    if (m_Camera && m_ViewportWidth > 0 && m_ViewportHeight > 0)
    {
        OnScreenChange(m_ViewportWidth, m_ViewportHeight);
    }
}

void RenderManager::OnScreenChange(int width, int height)
{
    if (!m_Camera || height == 0)
        return;

    m_ViewportWidth = width;
    m_ViewportHeight = height;
    
    if (m_Scene) m_Scene->SetViewportSize(width, height);

    float aspect = static_cast<float>(width) / static_cast<float>(height);

    float baseWorldHeight = 10.0f; // engine-defined world height
    float zoom = m_Camera->GetScale(); // camera-controlled
    if (zoom <= 0.0f) zoom = 1.0f;

    float viewHeight = baseWorldHeight * zoom;
    float viewWidth  = viewHeight * aspect;

    m_Camera->SetViewSize(viewWidth, viewHeight);
    ENGINE_LOG("OnScreenChange %dx%d -> view %.2fx%.2f", width, height, viewWidth, viewHeight);
}

void RenderManager::BeginFrame()
{
    glClearColor(0.1f, 0.1f, 0.1f, 1.f);
    glClear(GL_COLOR_BUFFER_BIT);

    m_RenderQueue.clear();
    m_DebugQueue.clear();
    m_DebugLineQueue.clear();
}

void RenderManager::Render()
{
    if (!m_Scene || !m_Camera)
        return;

    CollectRenderables();
    CollectLights();
    CollectDebugRenderables();

    SubmitRenderables();
    SubmitLightGlows();
    SubmitParticles();
    SubmitDebugRenderables();
    
    RenderUI();
}

void RenderManager::CollectRenderables()
{
    std::vector<EntityID> renderables = m_Scene->registry.ViewTransformAndSprite();   
    const glm::vec2 camPos = m_Camera->GetRenderPosition();
    const glm::vec2 viewSize = m_Camera->GetViewSize();
    const float sceneTime = static_cast<float>(m_Scene->GetTime());

    auto pushSprite = [&](const glm::vec2& pos, float rotation, const glm::vec2& size,
                          const SpriteSheetAsset* sheet, int frameIndex, Layer layer, int sortOrder) {
        glm::mat4 model = glm::translate(glm::mat4(1.0f), glm::vec3(pos, 0.0f));
        if (rotation != 0.0f) {
            model = glm::rotate(model, rotation, glm::vec3(0, 0, 1));
        }
        model = glm::scale(model, glm::vec3(size, 1.0f));
        m_RenderQueue.push_back({ model, sheet, frameIndex, layer, sortOrder });
    };

    for (EntityID e : renderables)
    {
        const auto& transform = m_Scene->registry.GetComponent<TransformComponent>(e);
        const auto& sprite = m_Scene->registry.GetComponent<SpriteComponent2D>(e);

        if (!sprite.spriteSheet || !sprite.spriteSheet->texture)
            continue;

        int frameIndex = sprite.frameIndex;

        // Animator overrides static frame if present
        if (m_Scene->registry.HasComponent<AnimatorComponent>(e)) {
            const auto& animator = m_Scene->registry.GetComponent<AnimatorComponent>(e);
            frameIndex = animator.GetFrameIndex();
        }

        if (frameIndex < 0 ||
            frameIndex >= static_cast<int>(sprite.spriteSheet->frames.size()))
            continue;

        const glm::vec2 basePos = transform.GetWorldPosition();

        if (m_Scene->registry.HasComponent<ParallaxComponent>(e)) {
            const auto& px = m_Scene->registry.GetComponent<ParallaxComponent>(e);
            if (px.enabled) {
                glm::vec2 drawPos = basePos + camPos * (glm::vec2(1.0f) - px.factor) + px.autoScroll * sceneTime;
                const float tileW = std::max(0.25f, std::abs(transform.size.x));
                const float tileH = std::max(0.25f, std::abs(transform.size.y));

                int xMin = 0, xMax = 0;
                if (px.repeatX) {
                    const float offsetX = std::fmod(drawPos.x - camPos.x, tileW);
                    drawPos.x = camPos.x + offsetX;
                    const int halfTiles = std::min(8, static_cast<int>(std::ceil((viewSize.x * 0.5f) / tileW)) + 1);
                    xMin = -halfTiles;
                    xMax = halfTiles;
                }
                int yMin = 0, yMax = 0;
                if (px.repeatY) {
                    const float offsetY = std::fmod(drawPos.y - camPos.y, tileH);
                    drawPos.y = camPos.y + offsetY;
                    const int halfTiles = std::min(8, static_cast<int>(std::ceil((viewSize.y * 0.5f) / tileH)) + 1);
                    yMin = -halfTiles;
                    yMax = halfTiles;
                }
                for (int ty = yMin; ty <= yMax; ++ty) {
                    for (int tx = xMin; tx <= xMax; ++tx) {
                        pushSprite(drawPos + glm::vec2(tx * tileW, ty * tileH),
                                   transform.rotation, transform.size,
                                   sprite.spriteSheet, frameIndex, sprite.layer, px.sortOrder);
                    }
                }
                continue;
            }
        }

        pushSprite(basePos, transform.rotation, transform.size,
                   sprite.spriteSheet, frameIndex, sprite.layer, 0);
    }

    // Frustum-culled 2D Tilemap rendering (inherits full Phase 4 GPU 2D lighting!)
    const float viewMinX = camPos.x - viewSize.x * 0.5f;
    const float viewMaxX = camPos.x + viewSize.x * 0.5f;
    const float viewMinY = camPos.y - viewSize.y * 0.5f;
    const float viewMaxY = camPos.y + viewSize.y * 0.5f;

    m_Scene->registry.ForEachAlive([&](EntityID e) {
        if (!m_Scene->registry.HasComponent<TilemapComponent>(e) ||
            !m_Scene->registry.HasComponent<TransformComponent>(e)) return;
        const auto& tm = m_Scene->registry.GetComponent<TilemapComponent>(e);
        if (!tm.enabled || !tm.spriteSheet || !tm.spriteSheet->texture || tm.spriteSheet->frames.empty()) return;
        if (tm.width <= 0 || tm.height <= 0 || tm.tiles.empty()) return;

        const glm::vec2 origin = m_Scene->registry.GetComponent<TransformComponent>(e).GetWorldPosition();
        const float ts = std::clamp(tm.tileSize, 0.25f, 8.0f);
        const int numFrames = static_cast<int>(tm.spriteSheet->frames.size());

        const int c0 = std::max(0, static_cast<int>(std::floor((viewMinX - origin.x) / ts)) - 1);
        const int c1 = std::min(tm.width - 1, static_cast<int>(std::ceil((viewMaxX - origin.x) / ts)) + 1);
        const int r0 = std::max(0, static_cast<int>(std::floor((viewMinY - origin.y) / ts)) - 1);
        const int r1 = std::min(tm.height - 1, static_cast<int>(std::ceil((viewMaxY - origin.y) / ts)) + 1);
        if (c0 > c1 || r0 > r1) return;

        const glm::vec2 cellSize(ts, ts);
        for (int r = r0; r <= r1; ++r) {
            for (int c = c0; c <= c1; ++c) {
                const int tid = tm.GetTile(c, r);
                if (tid < 0) continue;
                const int frameIdx = tid % numFrames;
                pushSprite(tm.CellToWorld(c, r, origin), 0.0f, cellSize,
                           tm.spriteSheet, frameIdx, tm.layer, tm.sortOrder);
            }
        }
    });
}

void RenderManager::CollectLights()
{
    m_ActiveLights.clear();
    m_LightGlowVerts.clear();

    const LightingConfig& lcfg = m_Scene->GetLightingConfig();
    const glm::vec2 camPos = m_Camera->GetRenderPosition();
    const float sceneTime = static_cast<float>(m_Scene->GetTime());
    constexpr float kDegToRad = 3.14159265358979323846f / 180.0f;

    struct LightDist {
        Light2DGPU gpu;
        float glow;
        float distSq;
    };
    std::vector<LightDist> gathered;

    m_Scene->registry.ForEachAlive([&](EntityID e) {
        if (!m_Scene->registry.HasComponent<Light2DComponent>(e) ||
            !m_Scene->registry.HasComponent<TransformComponent>(e)) return;
        const auto& l = m_Scene->registry.GetComponent<Light2DComponent>(e);
        if (!l.enabled || l.intensity <= 0.001f || l.radius <= 0.01f) return;

        const auto& tr = m_Scene->registry.GetComponent<TransformComponent>(e);
        const glm::vec2 worldPos = tr.GetWorldPosition() + l.localOffset;
        const float rot = tr.rotation;
        const glm::vec2 dir(std::cos(rot), std::sin(rot));

        float flickerMul = 1.0f;
        if (l.flicker > 0.001f) {
            const float phase = static_cast<float>(EntityIndex(e)) * 2.17f;
            const float wave = std::sin(sceneTime * 13.7f + phase) * 0.6f + std::cos(sceneTime * 7.3f + phase * 1.9f) * 0.4f;
            flickerMul = std::max(0.25f, 1.0f + l.flicker * wave);
        }

        Light2DGPU gpu;
        gpu.position = worldPos;
        gpu.radius = l.radius;
        gpu.falloff = l.falloff;
        gpu.color = l.color;
        gpu.intensity = l.intensity * flickerMul;
        gpu.direction = dir;
        if (l.outerAngleDeg < 359.0f) {
            gpu.cosInner = std::cos(std::min(l.innerAngleDeg, l.outerAngleDeg) * 0.5f * kDegToRad);
            gpu.cosOuter = std::cos(l.outerAngleDeg * 0.5f * kDegToRad);
        } else {
            gpu.cosInner = -1.0f;
            gpu.cosOuter = -1.0f;
        }
        const glm::vec2 diff = worldPos - camPos;
        gathered.push_back({ gpu, l.glow * flickerMul, diff.x * diff.x + diff.y * diff.y });
    });

    if (gathered.size() > static_cast<size_t>(SpriteRendererClass::kMaxLights2D)) {
        std::partial_sort(gathered.begin(), gathered.begin() + SpriteRendererClass::kMaxLights2D, gathered.end(),
                          [](const LightDist& a, const LightDist& b) { return a.distSq < b.distSq; });
        gathered.resize(SpriteRendererClass::kMaxLights2D);
    }

    for (const auto& item : gathered) {
        m_ActiveLights.push_back(item.gpu);
        if (item.glow > 0.005f) {
            const float half = item.gpu.radius * 0.48f;
            const float cx = item.gpu.position.x;
            const float cy = item.gpu.position.y;
            const float r = item.gpu.color.r;
            const float g = item.gpu.color.g;
            const float b = item.gpu.color.b;
            const float a = std::clamp(item.glow * 0.55f, 0.0f, 0.65f);
            m_LightGlowVerts.push_back({cx - half, cy - half, -1.0f, -1.0f, r, g, b, a, 0.0f});
            m_LightGlowVerts.push_back({cx + half, cy - half,  1.0f, -1.0f, r, g, b, a, 0.0f});
            m_LightGlowVerts.push_back({cx + half, cy + half,  1.0f,  1.0f, r, g, b, a, 0.0f});
            m_LightGlowVerts.push_back({cx - half, cy - half, -1.0f, -1.0f, r, g, b, a, 0.0f});
            m_LightGlowVerts.push_back({cx + half, cy + half,  1.0f,  1.0f, r, g, b, a, 0.0f});
            m_LightGlowVerts.push_back({cx - half, cy + half, -1.0f,  1.0f, r, g, b, a, 0.0f});
        }
    }

    m_SpriteRenderer.SetLightingState(lcfg.enabled, lcfg.ambientColor, lcfg.ambientIntensity, m_ActiveLights);
}

void RenderManager::SubmitRenderables()
{
    // Sort descending by layer (Background first, UI last), then ascending by sortOrder
    std::stable_sort(m_RenderQueue.begin(), m_RenderQueue.end(), [](const RenderEntry& a, const RenderEntry& b) {
        if (a.layer != b.layer) return static_cast<int>(a.layer) > static_cast<int>(b.layer);
        return a.sortOrder < b.sortOrder;
    });

    const glm::mat4& vp = m_Camera->GetViewProjection();
    for (const RenderEntry& entry : m_RenderQueue)
    {
        const SpriteFrame& frame =
            entry.sheet->frames[entry.frameIndex];

        m_SpriteRenderer.DrawSprite(
            *entry.sheet->texture,
            frame,
            entry.model,
            vp
        );
    }
}

void RenderManager::SubmitLightGlows()
{
    if (m_LightGlowVerts.empty() || !m_Camera) return;
    m_SpriteRenderer.DrawParticles(m_Camera->GetViewProjection(), m_LightGlowVerts, true);
}

void RenderManager::SubmitParticles()
{
    if (!m_Particles || !m_Camera) return;
    m_Particles->BuildBatches(m_ParticleAlpha, m_ParticleAdditive);
    const glm::mat4& vp = m_Camera->GetViewProjection();
    if (!m_ParticleAlpha.empty()) m_SpriteRenderer.DrawParticles(vp, m_ParticleAlpha, false);
    if (!m_ParticleAdditive.empty()) m_SpriteRenderer.DrawParticles(vp, m_ParticleAdditive, true);
}

void RenderManager::CollectDebugRenderables()
{
#ifdef ENGINE_DEBUG
    std::vector<DebugRect> debugRects;
    m_Scene->BuildDebugRenderables(debugRects);

    const glm::mat4& vp = m_Camera->GetViewProjection();

    for (const DebugRect& r : debugRects)
    {
        glm::mat4 model = glm::translate(glm::mat4(1.0f), r.position);
        model = glm::scale(model, glm::vec3(r.size, 1.0f));

        glm::mat4 mvp = vp * model;
        m_DebugQueue.push_back({mvp, r.color});
    }

    std::vector<DebugLine> debugLines;
    m_Scene->BuildDebugLines(debugLines);
    for (const DebugLine& l : debugLines)
    {
        glm::vec2 diff = l.end - l.start;
        float len = glm::length(diff);
        if (len < 0.0001f) continue;
        float angle = atan2(diff.y, diff.x);

        glm::mat4 model = glm::translate(glm::mat4(1.0f), glm::vec3(l.start, 0.0f));
        model = glm::rotate(model, angle, glm::vec3(0, 0, 1));
        model = glm::scale(model, glm::vec3(len, 1.0f, 1.0f));

        glm::mat4 mvp = vp * model;
        m_DebugLineQueue.push_back({mvp, l.color});
    }
#endif
}

void RenderManager::SubmitDebugRenderables()
{
#ifdef ENGINE_DEBUG
    for (const DebugRenderEntry& entry : m_DebugQueue)
    {
        m_SpriteRenderer.DrawDebugRect(entry.mvp, entry.color);
    }
    for (const DebugRenderEntry& entry : m_DebugLineQueue)
    {
        m_SpriteRenderer.DrawDebugLine(entry.mvp, entry.color);
    }
#endif
}

void RenderManager::RenderUI()
{
    if (!m_Scene || m_ViewportWidth == 0 || m_ViewportHeight == 0) return;
    
    float refWidth = 1280.0f;
    float refHeight = 720.0f;
    float scaleX = (float)m_ViewportWidth / refWidth;
    float scaleY = (float)m_ViewportHeight / refHeight;
    
    // Preserve aspect ratio
    float scale = std::min(scaleX, scaleY);
    // "only shrink down"
    if (scale > 1.0f) scale = 1.0f;
    
    float actualWidth = refWidth * scale;
    float actualHeight = refHeight * scale;
    float offsetX = ((float)m_ViewportWidth - actualWidth) / 2.0f;
    float offsetY = ((float)m_ViewportHeight - actualHeight) / 2.0f;

    // Base projection for the physical window
    glm::mat4 projection = glm::ortho(0.0f, (float)m_ViewportWidth, (float)m_ViewportHeight, 0.0f, -1.0f, 1.0f);
    
    // View matrix to scale and center the 1280x720 virtual canvas
    glm::mat4 view = glm::mat4(1.0f);
    view = glm::translate(view, glm::vec3(offsetX, offsetY, 0.0f));
    view = glm::scale(view, glm::vec3(scale, scale, 1.0f));
    
    glm::mat4 vp = projection * view;
    
    const auto& uiElements = m_Scene->registry.GetUIElements();
    for (const auto& ui : uiElements) {
        ui->Render(vp);
    }
}

void RenderManager::EndFrame()
{
    // future: debug draw, stats, batching flush
}


