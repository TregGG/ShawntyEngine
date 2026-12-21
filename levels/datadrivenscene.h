#pragma once
#include "scene.h"
#include <functional>
#include <string>
#include <unordered_map>
#include "../services/base/physics/physicssystem.h"
#ifndef SHAWNTY_CLIENT_ONLY
#include "../scripting/scriptengine.h"
#endif
#include "../services/replication.h"

class AssetManager;

class FontEngine;
class EventService;

class DataDrivenScene : public Scene
{
public:
    DataDrivenScene(AssetManager* assets, const std::string& sceneFilePath, FontEngine* fontEngine = nullptr, EventService* eventService = nullptr);
    ~DataDrivenScene() override = default;

    void OnEnter() override;
    void OnExit() override;
    void Update(float deltatime) override;

    void BuildDebugRenderables(std::vector<DebugRect>& outDebugRects) const override;
    void BuildDebugLines(std::vector<DebugLine>& outDebugLines) const override;

    // Reload the scene from disk (for hot reload later)
    void Reload();

    // Editor ID → Runtime EntityID lookup
    EntityID GetEntityByEditorId(const std::string& editorId) const;

    // Entities from the scene file, in file order, and their state before any script ran
    const std::vector<EntityID>& GetSceneEntities() const { return m_SceneEntities; }
    const std::vector<NetState>& GetSceneBaseline() const { return m_SceneBaseline; }

    AssetManager* GetAssets() const { return m_Assets; }
    double GetTime() const { return m_Time; }

    // Told to scripts on the next update
    void NotifyPlayer(EntityID player, bool joined);
    void NotifyUIAction(EntityID player, const std::string& target);

    // Access physics system for external configuration
    PhysicsSystem& GetPhysics() { return m_Physics; }
    const PhysicsSystem& GetPhysics() const { return m_Physics; }
    // Lockstep physics stepping (driven 1-to-1 with NetworkControl ticks when online)
    void SetExternalPhysicsStepping(bool external) { m_ExternalPhysics = external; }
    bool IsExternalPhysicsStepping() const { return m_ExternalPhysics; }
    void StepFixedTick(float dt);

#ifndef SHAWNTY_CLIENT_ONLY
    // Access scripting system
    ScriptEngine& GetScriptEngine() { return m_ScriptEngine; }
    const ScriptEngine& GetScriptEngine() const { return m_ScriptEngine; }
#endif

    // Get the scene file path
    const std::string& GetSceneFilePath() const { return m_SceneFilePath; }

    // UDP Listener controls
    static void SetUdpPort(int port) { s_UdpPort = port; }
    // Clients never run a project's scripts: they come from other people.
    void SetScriptsEnabled(bool enabled) { m_ScriptsEnabled = enabled; }
    // Called before a requested hot reload; returning false keeps the running scene.
    std::function<bool()> OnBeforeReload;
    // Called when a non-"reload" localhost UDP control command arrives (e.g. kick/ban/unban JSON).
    std::function<void(const std::string&)> OnUdpCommand;
    void SetUdpListenerEnabled(bool enabled);
    std::function<void()> OnSceneReloadedCallback;

private:
    void InitUdpListener();
    void ShutdownUdpListener();
    void PollUdpReload();

    std::string m_SceneFilePath;
    PhysicsSystem m_Physics;
#ifndef SHAWNTY_CLIENT_ONLY
    ScriptEngine m_ScriptEngine;
#endif
    std::vector<EntityID> m_SceneEntities;
    std::vector<NetState> m_SceneBaseline;
    void DispatchContacts();
    void RunScripts(float deltatime);
    std::vector<std::pair<EntityID, bool>> m_PlayerEvents;
    std::vector<std::pair<EntityID, std::string>> m_UIActionEvents;
    uint64_t m_SeenCreated = 0;
    double m_Time = 0.0;
    float m_TimeAccumulator = 0.0f;

    std::unordered_map<std::string, EntityID> m_EditorIdMap;

    FontEngine* m_FontEngine = nullptr;
    EventService* m_EventService = nullptr;

    // UDP Live Sync Socket
    inline static int s_UdpPort = 9090;
    bool m_ScriptsEnabled = true;
    bool m_ExternalPhysics = false;
    int m_UdpSocket = -1;
    bool m_UdpListenerEnabled = false;
};
