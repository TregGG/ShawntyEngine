#ifndef GAME_H
#define GAME_H

#pragma once

class Input;
class Scene;
struct GLFWwindow;

#include "../levels/scenemanager.h"
#include "../render/rendermanager.h"
#include "../assets/assetmanager.h"
#include "../render/fontengine.h"

class EventService;
class NetworkService;
class NetworkControl;

#ifndef SHAWNTY_CLIENT_ONLY
#include "../scripting/bindings.h"
#endif

class Game
{
public:
    virtual ~Game() = default;

    virtual bool OnInit()=0;
    virtual void OnInput(const Input& input) =0;
    virtual void OnUpdate(float deltaTime)=0;
    virtual void OnRender()=0;
    virtual void OnShutdown()=0;
    
    // Optional override for custom network logic
    virtual NetworkControl* CreateNetworkControl() { return nullptr; }


    void OnResize(int width, int height) {m_RenderManager.OnScreenChange(width, height);}
    void SetScene(Scene* scene) {m_SceneManager.SetActiveScene(scene);m_RenderManager.BindScene(scene);}
    void SetEventService(EventService* es) { m_EventService = es; }
    void SetWindow(GLFWwindow* win) { m_Window = win; }
    GLFWwindow* GetWindow() const { return m_Window; }

    void SetNetworkServices(NetworkService* ns, NetworkControl* nc) { 
        m_NetService = ns; 
        m_NetControl = nc; 
#ifndef SHAWNTY_CLIENT_ONLY
        SetNetworkBindings(ns, nc);
#endif
    }

protected:
    SceneManager m_SceneManager;
    RenderManager m_RenderManager;
    AssetManager m_AssetManager;
    FontEngine m_FontEngine;
    EventService* m_EventService = nullptr;
    NetworkService* m_NetService = nullptr;
    NetworkControl* m_NetControl = nullptr;
    GLFWwindow* m_Window = nullptr;
};


#endif // GAME_H
