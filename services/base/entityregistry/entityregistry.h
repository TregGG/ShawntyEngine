#pragma once

#include <vector>
#include <cstdint>
#include <string>
#include <string_view>
#include <unordered_map>
#include "../../../core/entityid.h"
#include "../../service.h"
#include <vector>
#include <deque>
#include "../../../objects/components/components.h"
#include "../../../objects/components/collidercomponent.h"
#include "../../../objects/components/rigidbodycomponent.h"
#include "../../../objects/components/animator.h"
#include "../../../objects/components/scriptcomponent.h"
#include "../../../objects/components/controllercomponent.h"
#include "../../../objects/components/raycastcomponent.h"
#include "../../../objects/components/effectorcomponent.h"
#include "../../../objects/components/movercomponent.h"
#include "../../../objects/components/audiosourcecomponent.h"
#include "../../../objects/components/particlecomponent.h"
#include "../../../objects/components/parallaxcomponent.h"
#include "../../../objects/components/light2dcomponent.h"
#include "../../../objects/components/tilemapcomponent.h"
#include "../../../objects/ui/uiobject.h"

template<typename T>
class ComponentPool {
private:
    std::deque<T> m_Data;
    std::vector<bool> m_Active;
    
public:
    T& Add(EntityID e, const T& comp) {
        uint32_t idx = EntityIndex(e);
        if (idx >= m_Data.size()) {
            m_Data.resize(idx + 1);
            m_Active.resize(idx + 1, false);
        }
        m_Data[idx] = comp;
        m_Active[idx] = true;
        return m_Data[idx];
    }
    
    T& Get(EntityID e) { return m_Data[EntityIndex(e)]; }
    const T& Get(EntityID e) const { return m_Data[EntityIndex(e)]; }
    
    bool Has(EntityID e) const { 
        uint32_t idx = EntityIndex(e);
        return idx < m_Active.size() && m_Active[idx]; 
    }
    
    void Remove(EntityID e) { 
        uint32_t idx = EntityIndex(e);
        if (idx < m_Active.size()) m_Active[idx] = false; 
    }
    
    void clear() {
        m_Data.clear();
        m_Active.clear();
    }
    
    const std::vector<bool>& GetActiveList() const { return m_Active; }
};

class EntityRegistryService : public Service
{
public:
    EntityRegistryService() = default;
    ~EntityRegistryService() override = default;

    void Init() override ;
    void Update(float dt) override;
    void Shutdown() override;

    void AddUIElement(std::unique_ptr<UIObject> element);
    const std::vector<std::unique_ptr<UIObject>>& GetUIElements() const;
    void ClearUIElements() { m_UIElements.clear(); }

    template<typename T>
    T* FindUIElement(const std::string& name) const {
        for (const auto& el : m_UIElements) {
            if (GetName(el->GetID()) == name) return dynamic_cast<T*>(el.get());
            // Need a recursive search if elements have children, but UIObject doesn't expose children nicely
            // We'll implement a recursive search in cpp
        }
        return nullptr;
    }
    
    // Recursive search by name
    UIObject* FindUIElementRecursive(const std::string& name) const;

    using UIActionCallback = std::function<void(const std::string&, const std::string&)>;
    void SetUIActionCallback(UIActionCallback cb) { m_UIActionCallback = cb; }
    void TriggerUIAction(const std::string& action, const std::string& target) {
        if (m_UIActionCallback) m_UIActionCallback(action, target);
    }

    // Create entity with category
    EntityID Create(EntityCategory category, std::string_view name, std::string_view registeredBy);

    void Destroy(EntityID entity);
    void DestroyRecursive(EntityID entity);
    bool IsAlive(EntityID entity) const;
    // Grows with every entity created
    uint64_t GetCreatedCount() const { return m_CreatedCount; }
    size_t CountAlive() const { size_t n = 0; for (const Slot& s : m_Slots) n += s.alive; return n; }

    // Category queries
    EntityCategory GetCategory(EntityID entity) const;
    void SetCategoryName(EntityID entity, const std::string& categoryName);
    const std::string& GetCategoryName(EntityID entity) const;

    std::string_view GetName(EntityID entity) const {
        std::uint32_t index = EntityIndex(entity);
        if (index >= m_Slots.size()) return "Unknown";
        return m_Slots[index].name;
    }

    const std::vector<std::uint32_t>& GetEntities(EntityCategory category) const;

    // --- Component Adders ---
    template<typename T> T& AddComponent(EntityID e, const T& comp = T{}) {
        MarkViewsDirty();
        if constexpr (std::is_same_v<T, TransformComponent>) { return m_Transforms.Add(e, comp); }
        else if constexpr (std::is_same_v<T, SpriteComponent2D>) { return m_Sprites.Add(e, comp); }
        else if constexpr (std::is_same_v<T, RelationshipComponent>) { return m_Relationships.Add(e, comp); }
        else if constexpr (std::is_same_v<T, ColliderComponent>) { return m_Colliders.Add(e, comp); }
        else if constexpr (std::is_same_v<T, RigidBodyComponent>) { return m_RigidBodies.Add(e, comp); }
        else if constexpr (std::is_same_v<T, AnimatorComponent>) { return m_Animators.Add(e, comp); }
        else if constexpr (std::is_same_v<T, ScriptComponent>) { return m_Scripts.Add(e, comp); }
        else if constexpr (std::is_same_v<T, ControllerComponent>) { return m_Controllers.Add(e, comp); }
        else if constexpr (std::is_same_v<T, RaycastComponent>) { return m_Raycasts.Add(e, comp); }
        else if constexpr (std::is_same_v<T, EffectorComponent>) { return m_Effectors.Add(e, comp); }
        else if constexpr (std::is_same_v<T, MoverComponent>) { return m_Movers.Add(e, comp); }
        else if constexpr (std::is_same_v<T, AudioSourceComponent>) { return m_AudioSources.Add(e, comp); }
        else if constexpr (std::is_same_v<T, ParticleComponent>) { return m_Particles.Add(e, comp); }
        else if constexpr (std::is_same_v<T, ParallaxComponent>) { return m_Parallax.Add(e, comp); }
        else if constexpr (std::is_same_v<T, Light2DComponent>) { return m_Lights.Add(e, comp); }
        else if constexpr (std::is_same_v<T, TilemapComponent>) { return m_Tilemaps.Add(e, comp); }
        else { static_assert(sizeof(T) == 0, "Unsupported component type"); }
    }

    template<typename T> T& GetComponent(EntityID e) {
        if constexpr (std::is_same_v<T, TransformComponent>) { return m_Transforms.Get(e); }
        else if constexpr (std::is_same_v<T, SpriteComponent2D>) { return m_Sprites.Get(e); }
        else if constexpr (std::is_same_v<T, RelationshipComponent>) { return m_Relationships.Get(e); }
        else if constexpr (std::is_same_v<T, ColliderComponent>) { return m_Colliders.Get(e); }
        else if constexpr (std::is_same_v<T, RigidBodyComponent>) { return m_RigidBodies.Get(e); }
        else if constexpr (std::is_same_v<T, AnimatorComponent>) { return m_Animators.Get(e); }
        else if constexpr (std::is_same_v<T, ScriptComponent>) { return m_Scripts.Get(e); }
        else if constexpr (std::is_same_v<T, ControllerComponent>) { return m_Controllers.Get(e); }
        else if constexpr (std::is_same_v<T, RaycastComponent>) { return m_Raycasts.Get(e); }
        else if constexpr (std::is_same_v<T, EffectorComponent>) { return m_Effectors.Get(e); }
        else if constexpr (std::is_same_v<T, MoverComponent>) { return m_Movers.Get(e); }
        else if constexpr (std::is_same_v<T, AudioSourceComponent>) { return m_AudioSources.Get(e); }
        else if constexpr (std::is_same_v<T, ParticleComponent>) { return m_Particles.Get(e); }
        else if constexpr (std::is_same_v<T, ParallaxComponent>) { return m_Parallax.Get(e); }
        else if constexpr (std::is_same_v<T, Light2DComponent>) { return m_Lights.Get(e); }
        else if constexpr (std::is_same_v<T, TilemapComponent>) { return m_Tilemaps.Get(e); }
        else { static_assert(sizeof(T) == 0, "Unsupported component type"); }
    }

    template<typename T> const T& GetComponent(EntityID e) const {
        if constexpr (std::is_same_v<T, TransformComponent>) { return m_Transforms.Get(e); }
        else if constexpr (std::is_same_v<T, SpriteComponent2D>) { return m_Sprites.Get(e); }
        else if constexpr (std::is_same_v<T, RelationshipComponent>) { return m_Relationships.Get(e); }
        else if constexpr (std::is_same_v<T, ColliderComponent>) { return m_Colliders.Get(e); }
        else if constexpr (std::is_same_v<T, RigidBodyComponent>) { return m_RigidBodies.Get(e); }
        else if constexpr (std::is_same_v<T, AnimatorComponent>) { return m_Animators.Get(e); }
        else if constexpr (std::is_same_v<T, ScriptComponent>) { return m_Scripts.Get(e); }
        else if constexpr (std::is_same_v<T, ControllerComponent>) { return m_Controllers.Get(e); }
        else if constexpr (std::is_same_v<T, RaycastComponent>) { return m_Raycasts.Get(e); }
        else if constexpr (std::is_same_v<T, EffectorComponent>) { return m_Effectors.Get(e); }
        else if constexpr (std::is_same_v<T, MoverComponent>) { return m_Movers.Get(e); }
        else if constexpr (std::is_same_v<T, AudioSourceComponent>) { return m_AudioSources.Get(e); }
        else if constexpr (std::is_same_v<T, ParticleComponent>) { return m_Particles.Get(e); }
        else if constexpr (std::is_same_v<T, ParallaxComponent>) { return m_Parallax.Get(e); }
        else if constexpr (std::is_same_v<T, Light2DComponent>) { return m_Lights.Get(e); }
        else if constexpr (std::is_same_v<T, TilemapComponent>) { return m_Tilemaps.Get(e); }
        else { static_assert(sizeof(T) == 0, "Unsupported component type"); }
    }

    template<typename T> bool HasComponent(EntityID e) const {
        if constexpr (std::is_same_v<T, TransformComponent>) { return m_Transforms.Has(e); }
        else if constexpr (std::is_same_v<T, SpriteComponent2D>) { return m_Sprites.Has(e); }
        else if constexpr (std::is_same_v<T, RelationshipComponent>) { return m_Relationships.Has(e); }
        else if constexpr (std::is_same_v<T, ColliderComponent>) { return m_Colliders.Has(e); }
        else if constexpr (std::is_same_v<T, RigidBodyComponent>) { return m_RigidBodies.Has(e); }
        else if constexpr (std::is_same_v<T, AnimatorComponent>) { return m_Animators.Has(e); }
        else if constexpr (std::is_same_v<T, ScriptComponent>) { return m_Scripts.Has(e); }
        else if constexpr (std::is_same_v<T, ControllerComponent>) { return m_Controllers.Has(e); }
        else if constexpr (std::is_same_v<T, RaycastComponent>) { return m_Raycasts.Has(e); }
        else if constexpr (std::is_same_v<T, EffectorComponent>) { return m_Effectors.Has(e); }
        else if constexpr (std::is_same_v<T, MoverComponent>) { return m_Movers.Has(e); }
        else if constexpr (std::is_same_v<T, AudioSourceComponent>) { return m_AudioSources.Has(e); }
        else if constexpr (std::is_same_v<T, ParticleComponent>) { return m_Particles.Has(e); }
        else if constexpr (std::is_same_v<T, ParallaxComponent>) { return m_Parallax.Has(e); }
        else if constexpr (std::is_same_v<T, Light2DComponent>) { return m_Lights.Has(e); }
        else if constexpr (std::is_same_v<T, TilemapComponent>) { return m_Tilemaps.Has(e); }
        else { static_assert(sizeof(T) == 0, "Unsupported component type"); return false;}
    }

    template<typename T> void RemoveComponent(EntityID e) {
        MarkViewsDirty();
        if constexpr (std::is_same_v<T, TransformComponent>) { m_Transforms.Remove(e); }
        else if constexpr (std::is_same_v<T, SpriteComponent2D>) { m_Sprites.Remove(e); }
        else if constexpr (std::is_same_v<T, RelationshipComponent>) { m_Relationships.Remove(e); }
        else if constexpr (std::is_same_v<T, ColliderComponent>) { m_Colliders.Remove(e); }
        else if constexpr (std::is_same_v<T, RigidBodyComponent>) { m_RigidBodies.Remove(e); }
        else if constexpr (std::is_same_v<T, AnimatorComponent>) { m_Animators.Remove(e); }
        else if constexpr (std::is_same_v<T, ScriptComponent>) { m_Scripts.Remove(e); }
        else if constexpr (std::is_same_v<T, ControllerComponent>) { m_Controllers.Remove(e); }
        else if constexpr (std::is_same_v<T, RaycastComponent>) { m_Raycasts.Remove(e); }
        else if constexpr (std::is_same_v<T, EffectorComponent>) { m_Effectors.Remove(e); }
        else if constexpr (std::is_same_v<T, MoverComponent>) { m_Movers.Remove(e); }
        else if constexpr (std::is_same_v<T, AudioSourceComponent>) { m_AudioSources.Remove(e); }
        else if constexpr (std::is_same_v<T, ParticleComponent>) { m_Particles.Remove(e); }
        else if constexpr (std::is_same_v<T, ParallaxComponent>) { m_Parallax.Remove(e); }
        else if constexpr (std::is_same_v<T, Light2DComponent>) { m_Lights.Remove(e); }
        else if constexpr (std::is_same_v<T, TilemapComponent>) { m_Tilemaps.Remove(e); }
        else { static_assert(sizeof(T) == 0, "Unsupported component type"); }
    }

    template<typename F> void ForEachAlive(F&& f) const {
        for (size_t i = 0; i < m_Slots.size(); ++i)
            if (m_Slots[i].alive) f(MakeEntityID(static_cast<uint32_t>(i), m_Slots[i].generation));
    }

    // Specific views for our engine
    const std::vector<EntityID>& ViewTransformAndSprite() const;
    const std::vector<EntityID>& ViewPhysicsObjects() const;
    const std::vector<EntityID>& ViewAnimators() const;
    const std::vector<EntityID>& ViewRelationships() const;

    void MarkViewsDirty() {
        m_ViewsDirty = true;
    }

    // --- Editor ID System ---
    void SetEditorId(EntityID entity, const std::string& editorId);
    const std::string& GetEditorId(EntityID entity) const;
    EntityID FindByEditorId(const std::string& editorId) const;

private:
    UIActionCallback m_UIActionCallback;
    void RebuildViews() const;
    ComponentPool<TransformComponent> m_Transforms;
    ComponentPool<SpriteComponent2D> m_Sprites;
    ComponentPool<RelationshipComponent> m_Relationships;
    ComponentPool<ColliderComponent> m_Colliders;
    ComponentPool<RigidBodyComponent> m_RigidBodies;
    ComponentPool<AnimatorComponent> m_Animators;
    ComponentPool<ScriptComponent> m_Scripts;
    ComponentPool<ControllerComponent> m_Controllers;
    ComponentPool<RaycastComponent> m_Raycasts;
    ComponentPool<EffectorComponent> m_Effectors;
    ComponentPool<MoverComponent> m_Movers;
    ComponentPool<AudioSourceComponent> m_AudioSources;
    ComponentPool<ParticleComponent> m_Particles;
    ComponentPool<ParallaxComponent> m_Parallax;
    ComponentPool<Light2DComponent> m_Lights;
    ComponentPool<TilemapComponent> m_Tilemaps;
    uint64_t m_CreatedCount = 0;

    mutable bool m_ViewsDirty = true;
    mutable std::vector<EntityID> m_CachedTransformSprite;
    mutable std::vector<EntityID> m_CachedPhysics;
    mutable std::vector<EntityID> m_CachedAnimators;
    mutable std::vector<EntityID> m_CachedRelationships;

private:

    struct Slot
    {
        std::uint32_t generation = 0;
        bool alive = false;
        EntityCategory category = EntityCategory::Environment;
        std::string categoryName;
        std::string name;
        std::string registeredBy;
        std::string editorId;   // Stable ID for editor/scene file round-tripping
    };

    std::vector<Slot> m_Slots;
    std::vector<std::unique_ptr<UIObject>> m_UIElements;

    // Reuse destroyed slots
    std::vector<std::uint32_t> m_FreeList;

    // Deferred destruction
    std::vector<std::uint32_t> m_PendingDestroy;

    // Fast category access
    std::vector<std::vector<std::uint32_t>> m_CategoryBuckets;

    // Editor ID reverse lookup: editorId -> EntityID
    std::unordered_map<std::string, EntityID> m_EditorIdMap;
};