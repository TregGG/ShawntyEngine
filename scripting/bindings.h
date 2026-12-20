#pragma once
#include "../core/entityid.h"
#include <glm/vec2.hpp>

class EntityRegistryService;
class Input;

// Lightweight proxy objects that hold registry + entityId references.
// Scripts interact with these instead of raw C++ component pointers.
// Each proxy checks entity liveness before access, preventing crashes
// if an entity is destroyed while a script still references it.

struct EntityHandle {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct TransformProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct RigidBodyProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct ColliderProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct AnimatorProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct SpriteProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct ControllerProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct RaycastProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
    size_t index = 0;
};

struct EffectorProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct MoverProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct AudioSourceProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct ParticleProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct ParallaxProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct Light2DProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct TilemapProxy {
    EntityRegistryService* registry = nullptr;
    EntityID entityId = 0;
};

struct InputProxy {
    const Input* input = nullptr; // local input, when there is no server
    EntityID player = 0;          // otherwise the input this player sent
};

#include <functional>
#include <string>

class NetworkService;
class NetworkControl;

void SetNetworkBindings(NetworkService* ns, NetworkControl* nc);

// The scene that spawn, find, raycast and so on work on
class DataDrivenScene;
void SetScriptScene(DataDrivenScene* scene);
DataDrivenScene* GetScriptScene();
// Forgets which keys were just pressed, once scripts have seen them
void EndScriptInputFrame();

extern std::function<void(const std::string&)> g_ChangeSceneCallback;
