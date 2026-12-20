#ifndef SCENE_H_INCLUDED
#define SCENE_H_INCLUDED

#include <iostream>
#include <vector>
#include <string>
#include "../render/camera.h"
#include "../assets/assetdatastruct.h"
#include "../objects/gameobject.h"
#include "../objects/components/spriterenderer2d.h"
#include "../objects/components/animator.h"

class AssetManager;
class Input;

#include "../services/base/entityregistry/entityregistry.h"

struct DebugRect
{
    glm::vec3 position;
    glm::vec2 size;
    glm::vec3 color;
};

struct DebugLine
{
    glm::vec2 start;
    glm::vec2 end;
    glm::vec3 color;
};

struct CameraConfig
{
    bool followPlayer = false;
    float smoothness = 8.0f;
    glm::vec2 followOffset{0.0f, 0.0f};
    glm::vec2 deadzone{0.0f, 0.0f};
    float lookAhead = 0.0f;
    bool useBounds = false;
    glm::vec2 boundsMin{-30.0f, -15.0f};
    glm::vec2 boundsMax{30.0f, 20.0f};
};

struct LightingConfig
{
    bool enabled = false;
    glm::vec3 ambientColor{0.28f, 0.32f, 0.44f};
    float ambientIntensity = 0.4f;
};

class Scene
{
public:
    virtual  ~Scene() = default;
    explicit Scene(AssetManager* assets)
        : m_Assets(assets)
    {}

    virtual void OnEnter() =0;
    virtual void OnExit()=0;
    virtual void Update(float deltatime)=0;

    EntityID CreateEntity(EntityCategory category = EntityCategory::Environment, const std::string& name = "Entity") {
        return registry.Create(category, name, "Scene");
    }

    virtual void BuildDebugRenderables(std::vector<DebugRect>& /*outDebugRects*/) const {}
    virtual void BuildDebugLines(std::vector<DebugLine>& /*outDebugLines*/) const {}
    
    void SetInput(const Input& input) {m_Input=&input;};
    const Input* GetInput() const { return m_Input; }

    Camera& GetCamera(){return m_Camera;};
    const Camera& GetCamera() const { return m_Camera; };

    EntityRegistryService registry; // The Database

    void SetViewportSize(int w, int h) { m_ViewportWidth = w; m_ViewportHeight = h; }
    int GetViewportWidth() const { return m_ViewportWidth; }
    int GetViewportHeight() const { return m_ViewportHeight; }

    // Per-scene player prefab override (empty = use project default)
    void SetPlayerPrefab(const std::string& prefab) { m_PlayerPrefabOverride = prefab; }
    const std::string& GetPlayerPrefab() const { return m_PlayerPrefabOverride; }

    // Per-scene player spawn position (defaults to origin)
    void SetSpawnPosition(const glm::vec2& pos) { m_SpawnPosition = pos; }
    const glm::vec2& GetSpawnPosition() const { return m_SpawnPosition; }

    void SetCameraFollow(bool follow, float smoothness = 8.0f) {
        m_CameraConfig.followPlayer = follow;
        m_CameraConfig.smoothness = smoothness;
    }
    bool GetCameraFollow() const { return m_CameraConfig.followPlayer; }
    float GetCameraSmoothness() const { return m_CameraConfig.smoothness; }

    void SetCameraConfig(const CameraConfig& cfg) { m_CameraConfig = cfg; }
    CameraConfig& GetCameraConfig() { return m_CameraConfig; }
    const CameraConfig& GetCameraConfig() const { return m_CameraConfig; }

    void SetLightingConfig(const LightingConfig& cfg) { m_LightingConfig = cfg; }
    LightingConfig& GetLightingConfig() { return m_LightingConfig; }
    const LightingConfig& GetLightingConfig() const { return m_LightingConfig; }

    virtual double GetTime() const { return 0.0; }

protected:
    AssetManager* m_Assets = nullptr;
    const Input* m_Input = nullptr;
    std::vector<std::unique_ptr<GameObject>> m_GameObjects;
    Camera m_Camera;

    int m_ViewportWidth = 1280;
    int m_ViewportHeight = 720;
    std::string m_PlayerPrefabOverride;
    glm::vec2 m_SpawnPosition = {0.0f, 0.0f};
    CameraConfig m_CameraConfig;
    LightingConfig m_LightingConfig;

};

#endif // SCENE_H_INCLUDED
