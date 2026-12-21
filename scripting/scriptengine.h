#pragma once

#include <string>
#include <unordered_map>
#include "../core/entityid.h"

// Forward declarations — avoid pybind11 in header via PIMPL
struct ScriptEngineImpl;
struct ScriptComponent;
class EntityRegistryService;
class Input;

class ScriptEngine {
public:
    ScriptEngine();
    ~ScriptEngine();

    // Lifecycle
    void Init();
    void Shutdown();

    // Configuration
    void BindRegistry(EntityRegistryService* registry) { m_Registry = registry; }
    void SetInput(const Input* input) { m_Input = input; }

    // Script management
    static bool CheckScript(const std::string& path, const std::string& className, std::string& error);
    void AttachScript(EntityID entity, const ScriptComponent& scriptComp);
    void DetachScript(EntityID entity);
    void DetachAll();

    // Attaches scripts of entities that don't have theirs yet
    void AttachNew();
    // Detaches scripts of destroyed entities
    void RemoveDead();

    // Frame callbacks — called by DataDrivenScene
    void StartPendingScripts();
    void UpdateAll(float deltaTime);

    // Trigger callbacks — called by physics trigger dispatch
    void CallOnTriggerEnter(EntityID self, EntityID other);
    void CallOnTriggerExit(EntityID self, EntityID other);
    void CallContact(const char* event, EntityID self, EntityID other);
    void CallPlayerEvent(const char* event, EntityID player);
    void CallUIAction(EntityID player, const std::string& target);
    void RunTimers(float deltaTime);

    // Query
    bool HasScript(EntityID entity) const;
    bool IsInitialized() const { return m_Initialized; }
    ScriptEngineImpl* GetImpl() { return m_Impl; }

private:
    ScriptEngineImpl* m_Impl = nullptr;
    EntityRegistryService* m_Registry = nullptr;
    const Input* m_Input = nullptr;
    bool m_Initialized = false;
};
