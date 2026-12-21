#include "sceneserializer.h"

#include <fstream>
#include <sstream>
#include <nlohmann/json.hpp>

#include "../levels/scene.h"
#include "../assets/assetmanager.h"
#include "../objects/components/components.h"
#include "../objects/components/collidercomponent.h"
#include "../objects/components/rigidbodycomponent.h"
#include "../objects/components/animator.h"
#include "../objects/components/scriptcomponent.h"
#include "../objects/components/effectorcomponent.h"
#include "../objects/components/movercomponent.h"
#include "../objects/components/audiosourcecomponent.h"
#include "../objects/components/particlecomponent.h"
#include "../objects/ui/uipanel.h"
#include "../objects/ui/uitext.h"
#include "../objects/ui/uibutton.h"
#include "../objects/ui/uiinputfield.h"

#define ENGINE_CLASS "SceneSerializer"
#include "../core/enginedebug.h"

using json = nlohmann::json;

// ============================================================
// Helper functions
// ============================================================
namespace {

EntityCategory ParseCategory(const std::string& str) {
    if (str == "Environment") return EntityCategory::Environment;
    if (str == "Enemy")       return EntityCategory::Enemy;
    if (str == "Projectile")  return EntityCategory::Projectile;
    if (str == "Player")      return EntityCategory::Player;
    if (str == "UI")          return EntityCategory::UI;
    return EntityCategory::Environment;
}

Layer ParseLayer(const std::string& str) {
    if (str == "UI")         return Layer::UI;
    if (str == "Player")     return Layer::Player;
    if (str == "Foreground") return Layer::Foreground;
    if (str == "Background") return Layer::Background;
    return Layer::Foreground;
}

BodyType ParseBodyType(const std::string& str) {
    if (str == "Static")    return BodyType::Static;
    if (str == "Kinematic") return BodyType::Kinematic;
    if (str == "Dynamic")   return BodyType::Dynamic;
    return BodyType::Static;
}

std::string CategoryToString(EntityCategory cat) {
    switch (cat) {
        case EntityCategory::Environment: return "Environment";
        case EntityCategory::Enemy:       return "Enemy";
        case EntityCategory::Projectile:  return "Projectile";
        case EntityCategory::Player:      return "Player";
        case EntityCategory::UI:          return "UI";
        default: return "Environment";
    }
}

std::string LayerToString(Layer layer) {
    switch (layer) {
        case Layer::UI:         return "UI";
        case Layer::Player:     return "Player";
        case Layer::Foreground: return "Foreground";
        case Layer::Background: return "Background";
        default: return "Foreground";
    }
}

std::string BodyTypeToString(BodyType type) {
    switch (type) {
        case BodyType::Static:    return "Static";
        case BodyType::Kinematic: return "Kinematic";
        case BodyType::Dynamic:   return "Dynamic";
        default: return "Static";
    }
}

// Read a vec2 from a JSON array [x, y]
glm::vec2 ReadVec2(const json& j, const std::string& key, const glm::vec2& defaultVal = {0.0f, 0.0f}) {
    if (j.contains(key) && j[key].is_array() && j[key].size() >= 2) {
        return glm::vec2(j[key][0].get<float>(), j[key][1].get<float>());
    }
    return defaultVal;
}

// Load components from a JSON "components" object onto an entity
void LoadComponents(const json& compJson, EntityID entityId,
                    EntityRegistryService& registry, AssetManager* assets) {

    // --- Transform ---
    if (compJson.contains("transform")) {
        const auto& t = compJson["transform"];
        TransformComponent tc;
        tc.position = ReadVec2(t, "position");
        tc.localPosition = ReadVec2(t, "localPosition", tc.position);
        tc.size = ReadVec2(t, "size", {1.0f, 1.0f});
        tc.rotation = t.value("rotation", 0.0f);
        registry.AddComponent<TransformComponent>(entityId, tc);
    }

    // --- Sprite ---
    if (compJson.contains("sprite")) {
        const auto& s = compJson["sprite"];
        SpriteComponent2D sc;
        sc.frameIndex = s.value("frameIndex", 0);
        sc.layer = ParseLayer(s.value("layer", "Foreground"));

        std::string objectId = s.value("objectId", "");
        if (!objectId.empty() && assets) {
            try {
                sc.spriteSheet = assets->GetSpriteSheet(objectId);
                sc.objectId = objectId;
            } catch (const std::exception& e) {
                ENGINE_WARN("Failed to resolve spriteSheet for objectId '%s': %s",
                            objectId.c_str(), e.what());
                sc.spriteSheet = nullptr;
            }
        } else {
            sc.spriteSheet = nullptr;
        }

        registry.AddComponent<SpriteComponent2D>(entityId, sc);
    }

    // --- Collider ---
    if (compJson.contains("collider") && compJson["collider"].is_object() && compJson["collider"].value("enabled", true)) {
        const auto& c = compJson["collider"];
        glm::vec2 localOffset = ReadVec2(c, "localOffset");
        glm::vec2 localSize = ReadVec2(c, "localSize", {1.0f, 1.0f});
        bool isTrigger = c.value("isTrigger", false);

        ColliderComponent cc(localOffset, localSize, isTrigger);
        cc.SetAutoBounds(c.value("autoBounds", false));
        cc.SetLayer(static_cast<uint8_t>(c.value("layer", 0)));
        cc.SetLayerMask(c.value("layerMask", (uint32_t)0xFFFFFFFF));

        registry.AddComponent<ColliderComponent>(entityId, cc);
    }

    // --- RigidBody ---
    if (compJson.contains("rigidbody")) {
        const auto& r = compJson["rigidbody"];
        RigidBodyComponent rb;
        rb.SetType(ParseBodyType(r.value("bodyType", "Static")));
        rb.SetMass(r.value("mass", 1.0f));
        rb.SetDrag(r.value("drag", 0.0f));
        rb.SetGravityScale(r.value("gravityScale", 1.0f));
        rb.SetUseGravity(r.value("useGravity", false));
        rb.SetElasticity(r.value("elasticity", 0.0f));

        registry.AddComponent<RigidBodyComponent>(entityId, rb);
    }

    // --- Animator ---
    if (compJson.contains("animator")) {
        const auto& a = compJson["animator"];
        AnimatorComponent ac;

        std::string objectId = a.value("objectId", "");
        if (!objectId.empty() && assets) {
            try {
                const SpriteSheetAsset* sheet = assets->GetSpriteSheet(objectId);
                const AnimationSetAsset* animSet = assets->GetAnimationSet(objectId);
                ac.BindAnimationSet(animSet, sheet);
                ac.objectId = objectId;
            } catch (const std::exception& e) {
                ENGINE_WARN("Failed to resolve animator assets for objectId '%s': %s",
                            objectId.c_str(), e.what());
            }
        }

        ac.SetSpeed(a.value("speed", 1.0f));

        std::string defaultClip = a.value("defaultClip", "");
        bool loop = a.value("loop", true);
        if (!defaultClip.empty()) {
            ac.Play(defaultClip, loop);
        }

        registry.AddComponent<AnimatorComponent>(entityId, ac);
    }

    // --- Controller ---
    if (compJson.contains("controller")) {
        const auto& c = compJson["controller"];
        ControllerComponent cc;
        const std::string type = c.value("type", "platformer");
        if (type == "topdown") cc.type = ControllerComponent::Type::TopDown;
        else if (type == "none") cc.type = ControllerComponent::Type::None;
        else if (type == "car") cc.type = ControllerComponent::Type::Car;
        else if (type == "spaceship") cc.type = ControllerComponent::Type::Spaceship;
        const bool isVehicle = (cc.type == ControllerComponent::Type::Car || cc.type == ControllerComponent::Type::Spaceship);
        cc.speed = c.value("speed", cc.speed);
        cc.acceleration = c.value("acceleration", isVehicle ? 14.0f : 0.0f);
        cc.damping = c.value("damping", cc.type == ControllerComponent::Type::Car ? 5.0f : 0.0f);
        cc.jump = c.value("jump", cc.jump);
        cc.fallGravity = c.value("fallGravity", cc.fallGravity);
        cc.maxFallSpeed = c.value("maxFallSpeed", cc.maxFallSpeed);
        cc.airControl = c.value("airControl", cc.airControl);
        cc.coyoteTime = c.value("coyoteTime", cc.coyoteTime);
        cc.groundCheckDist = c.value("groundCheckDist", cc.groundCheckDist);
        cc.turnSpeed = c.value("turnSpeed", cc.turnSpeed);
        cc.grip = c.value("grip", cc.grip);
        cc.brakeForce = c.value("brakeForce", cc.brakeForce);
        cc.reverseFactor = c.value("reverseFactor", cc.reverseFactor);
        cc.minSteerSpeed = c.value("minSteerSpeed", cc.minSteerSpeed);
        cc.freeze = c.value("freeze", false);
        if (c.contains("groundCategories") && c["groundCategories"].is_array()) {
            for (const auto& g : c["groundCategories"]) {
                if (g.is_string() && !g.get<std::string>().empty()) {
                    cc.groundCategories.push_back(g.get<std::string>());
                }
            }
        }
        registry.AddComponent<ControllerComponent>(entityId, cc);
    }

    // --- Script / Scripts (supports both legacy single "script" object and multi-script "scripts" array) ---
    auto parseScriptEntry = [](const json& sc) -> ScriptEntry {
        ScriptEntry entry;
        entry.scriptPath = sc.value("path", "");
        entry.className = sc.value("class", "");
        if (sc.contains("properties") && sc["properties"].is_object()) {
            for (auto& [key, val] : sc["properties"].items()) {
                entry.properties[key] = val.dump();
            }
        }
        return entry;
    };

    ScriptComponent scriptComp;
    if (compJson.contains("scripts") && compJson["scripts"].is_array()) {
        for (const auto& sc : compJson["scripts"]) {
            if (sc.is_object() && sc.value("enabled", true)) scriptComp.scripts.push_back(parseScriptEntry(sc));
        }
    }
    if (compJson.contains("script") && compJson["script"].is_object() && compJson["script"].value("enabled", true)) {
        scriptComp.scripts.push_back(parseScriptEntry(compJson["script"]));
    }
    if (!scriptComp.scripts.empty()) {
        registry.AddComponent<ScriptComponent>(entityId, scriptComp);
    }

    // --- Raycast / Raycasts ---
    auto parseRaycastEntry = [](const json& rc, size_t idx) -> RaycastEntry {
        RaycastEntry entry;
        entry.name = rc.value("name", "ray_" + std::to_string(idx + 1));
        entry.offset = ReadVec2(rc, "offset");
        entry.direction = ReadVec2(rc, "direction", {1.0f, 0.0f});
        entry.length = rc.value("length", 3.0f);
        entry.rotateWithEntity = rc.value("rotateWithEntity", true);
        entry.hitTriggers = rc.value("hitTriggers", false);
        entry.enabled = rc.value("enabled", true);
        entry.layerMask = rc.value("layerMask", (uint32_t)0xFFFFFFFF);
        return entry;
    };

    RaycastComponent rayComp;
    if (compJson.contains("raycasts") && compJson["raycasts"].is_array()) {
        for (const auto& rc : compJson["raycasts"]) {
            if (rc.is_object()) rayComp.raycasts.push_back(parseRaycastEntry(rc, rayComp.raycasts.size()));
        }
    }
    if (compJson.contains("raycast") && compJson["raycast"].is_object()) {
        rayComp.raycasts.push_back(parseRaycastEntry(compJson["raycast"], rayComp.raycasts.size()));
    }
    if (!rayComp.raycasts.empty()) {
        registry.AddComponent<RaycastComponent>(entityId, rayComp);
    }

    // Physics Effector (0ms client-predicted bounce pad / boost strip / wind / radial / surface)
    if (compJson.contains("effector") && compJson["effector"].is_object()) {
        const auto& ej = compJson["effector"];
        EffectorComponent eff;
        eff.enabled = ej.value("enabled", true);
        eff.mode = EffectorComponent::ModeFromString(ej.value("mode", std::string("bounce")));
        eff.direction = ReadVec2(ej, "direction", {0.0f, 1.0f});
        eff.strength = ej.value("strength", 21.0f);
        eff.preservePerpendicular = ej.value("preservePerpendicular", true);
        eff.layerMask = ej.value("layerMask", (uint32_t)0xFFFFFFFF);
        registry.AddComponent<EffectorComponent>(entityId, eff);
    }

    // Tick-deterministic Path Mover (0ms client-predicted moving platforms / orbiting hazards)
    if (compJson.contains("mover") && compJson["mover"].is_object()) {
        const auto& mj = compJson["mover"];
        MoverComponent mv;
        mv.enabled = mj.value("enabled", true);
        mv.mode = MoverComponent::ModeFromString(mj.value("mode", std::string("pingpong")));
        if (mj.contains("anchor") && mj["anchor"].is_array() && mj["anchor"].size() >= 2) {
            mv.anchor = ReadVec2(mj, "anchor");
            mv.hasAnchor = true;
        } else if (registry.HasComponent<TransformComponent>(entityId)) {
            const auto& tr = registry.GetComponent<TransformComponent>(entityId);
            mv.anchor = tr.position;
            mv.baseRotation = tr.rotation;
            mv.hasAnchor = true;
        }
        mv.offset = ReadVec2(mj, "offset", {4.0f, 0.0f});
        mv.speed = mj.value("speed", 1.0f);
        mv.phase = mj.value("phase", 0.0f);
        mv.spinSpeed = mj.value("spinSpeed", 0.0f);
        mv.carryBodies = mj.value("carryBodies", true);
        registry.AddComponent<MoverComponent>(entityId, mv);
    }

    // Audio Source (BGM / ambient / entity-attached SFX)
    if (compJson.contains("audioSource") && compJson["audioSource"].is_object()) {
        const auto& aj = compJson["audioSource"];
        AudioSourceComponent src;
        src.clip = aj.value("clip", std::string(""));
        src.bus = aj.value("bus", std::string("sfx"));
        if (src.bus != "music") src.bus = "sfx";
        src.volume = std::clamp(aj.value("volume", 0.8f), 0.0f, 2.0f);
        src.pitch = std::clamp(aj.value("pitch", 1.0f), 0.25f, 4.0f);
        src.loop = aj.value("loop", src.bus == "music");
        src.playOnStart = aj.value("playOnStart", true);
        src.spatial = aj.value("spatial", false);
        src.maxDistance = std::clamp(aj.value("maxDistance", 24.0f), 1.0f, 200.0f);
        registry.AddComponent<AudioSourceComponent>(entityId, src);
    }

    // 2D Particle Emitter (0ms client-side particles)
    if (compJson.contains("particles") && compJson["particles"].is_object()) {
        const auto& pj = compJson["particles"];
        auto readColor = [](const json& obj, const char* key, const glm::vec4& fallback) -> glm::vec4 {
            if (!obj.contains(key) || !obj[key].is_array() || obj[key].size() < 3) return fallback;
            const auto& arr = obj[key];
            float r = arr[0].is_number() ? arr[0].get<float>() : fallback.r;
            float g = arr[1].is_number() ? arr[1].get<float>() : fallback.g;
            float b = arr[2].is_number() ? arr[2].get<float>() : fallback.b;
            float a = (arr.size() >= 4 && arr[3].is_number()) ? arr[3].get<float>() : fallback.a;
            return {std::clamp(r, 0.0f, 1.0f), std::clamp(g, 0.0f, 1.0f), std::clamp(b, 0.0f, 1.0f), std::clamp(a, 0.0f, 1.0f)};
        };
        ParticleComponent pc;
        pc.enabled = pj.value("enabled", true);
        pc.emitting = pj.value("emitting", true);
        pc.emitRate = std::clamp(pj.value("emitRate", 22.0f), 0.0f, 240.0f);
        pc.burstCount = std::clamp(pj.value("burstCount", 16), 0, 256);
        pc.burstOnStart = pj.value("burstOnStart", false);
        pc.lifetimeMin = std::clamp(pj.value("lifetimeMin", 0.25f), 0.05f, 10.0f);
        pc.lifetimeMax = std::clamp(pj.value("lifetimeMax", 0.65f), pc.lifetimeMin, 10.0f);
        pc.speedMin = std::clamp(pj.value("speedMin", 1.5f), 0.0f, 80.0f);
        pc.speedMax = std::clamp(pj.value("speedMax", 4.5f), pc.speedMin, 80.0f);
        pc.angleDeg = pj.value("angleDeg", 90.0f);
        pc.spreadDeg = std::clamp(pj.value("spreadDeg", 60.0f), 0.0f, 360.0f);
        pc.gravity = std::clamp(pj.value("gravity", -6.0f), -60.0f, 60.0f);
        pc.drag = std::clamp(pj.value("drag", 1.2f), 0.0f, 20.0f);
        pc.sizeStart = std::clamp(pj.value("sizeStart", 0.24f), 0.01f, 8.0f);
        pc.sizeEnd = std::clamp(pj.value("sizeEnd", 0.04f), 0.0f, 8.0f);
        pc.colorStart = readColor(pj, "colorStart", {1.0f, 0.85f, 0.3f, 1.0f});
        pc.colorEnd = readColor(pj, "colorEnd", {1.0f, 0.32f, 0.2f, 0.0f});
        pc.shape = ParticleComponent::ShapeFromString(pj.value("shape", std::string("circle")));
        pc.additive = pj.value("additive", true);
        pc.localOffset = ReadVec2(pj, "localOffset", {0.0f, 0.0f});
        pc.spawnRadius = std::clamp(pj.value("spawnRadius", 0.12f), 0.0f, 10.0f);
        registry.AddComponent<ParticleComponent>(entityId, pc);
    }

    // Parallax Background
    if (compJson.contains("parallax") && compJson["parallax"].is_object()) {
        const auto& px = compJson["parallax"];
        ParallaxComponent p;
        p.enabled = px.value("enabled", true);
        p.factor = ReadVec2(px, "factor", {0.5f, 0.25f});
        p.factor.x = std::clamp(p.factor.x, -4.0f, 4.0f);
        p.factor.y = std::clamp(p.factor.y, -4.0f, 4.0f);
        p.repeatX = px.value("repeatX", false);
        p.repeatY = px.value("repeatY", false);
        p.autoScroll = ReadVec2(px, "autoScroll", {0.0f, 0.0f});
        p.sortOrder = std::clamp(px.value("sortOrder", -10), -1000, 1000);
        registry.AddComponent<ParallaxComponent>(entityId, p);
    }

    // 2D Point / Spot Light
    if (compJson.contains("light2d") && compJson["light2d"].is_object()) {
        const auto& lj = compJson["light2d"];
        Light2DComponent l;
        l.enabled = lj.value("enabled", true);
        if (lj.contains("color") && lj["color"].is_array() && lj["color"].size() >= 3) {
            const auto& col = lj["color"];
            l.color.r = std::clamp(col[0].is_number() ? col[0].get<float>() : 1.0f, 0.0f, 1.0f);
            l.color.g = std::clamp(col[1].is_number() ? col[1].get<float>() : 0.85f, 0.0f, 1.0f);
            l.color.b = std::clamp(col[2].is_number() ? col[2].get<float>() : 0.55f, 0.0f, 1.0f);
        }
        l.intensity = std::clamp(lj.value("intensity", 1.4f), 0.0f, 5.0f);
        l.radius = std::clamp(lj.value("radius", 6.0f), 0.5f, 50.0f);
        l.falloff = std::clamp(lj.value("falloff", 1.6f), 0.25f, 6.0f);
        l.innerAngleDeg = std::clamp(lj.value("innerAngleDeg", 360.0f), 1.0f, 360.0f);
        l.outerAngleDeg = std::clamp(lj.value("outerAngleDeg", 360.0f), l.innerAngleDeg, 360.0f);
        l.flicker = std::clamp(lj.value("flicker", 0.0f), 0.0f, 0.6f);
        l.glow = std::clamp(lj.value("glow", 0.22f), 0.0f, 1.0f);
        l.localOffset = ReadVec2(lj, "localOffset", {0.0f, 0.0f});
        registry.AddComponent<Light2DComponent>(entityId, l);
    }

    // 2D Tilemap with Auto-Merged Colliders
    if (compJson.contains("tilemap") && compJson["tilemap"].is_object()) {
        const auto& tj = compJson["tilemap"];
        TilemapComponent tm;
        tm.enabled = tj.value("enabled", true);
        tm.objectId = tj.value("objectId", std::string(""));
        tm.layer = ParseLayer(tj.value("layer", std::string("Background")));
        tm.tileSize = std::clamp(tj.value("tileSize", 1.0f), 0.25f, 8.0f);
        tm.width = std::clamp(tj.value("width", 24), 1, 256);
        tm.height = std::clamp(tj.value("height", 12), 1, 256);
        tm.generateColliders = tj.value("generateColliders", true);
        tm.physicsLayer = static_cast<uint8_t>(std::clamp(tj.value("physicsLayer", 1), 0, 31));
        tm.layerMask = tj.value("layerMask", 0xFFFFFFFFu);
        tm.sortOrder = std::clamp(tj.value("sortOrder", -5), -1000, 1000);
        tm.EnsureStorage();
        if (tj.contains("tiles") && tj["tiles"].is_array()) {
            const auto& arr = tj["tiles"];
            const size_t n = std::min(arr.size(), tm.tiles.size());
            for (size_t i = 0; i < n; ++i) {
                tm.tiles[i] = arr[i].is_number_integer() ? std::max(-1, arr[i].get<int>()) : -1;
            }
        }
        if (assets && !tm.objectId.empty()) {
            try {
                tm.spriteSheet = assets->GetSpriteSheet(tm.objectId);
            } catch (const std::out_of_range&) {
                ENGINE_WARN("Tilemap references unknown sprite '%s'", tm.objectId.c_str());
            }
        }
        tm.collidersDirty = true;
        tm.RebuildMergedColliders();
        registry.AddComponent<TilemapComponent>(entityId, tm);
    }
}

// Load a single entity from JSON, return its EntityID
EntityID LoadEntity(const json& entityJson, Scene* scene, AssetManager* assets,
                    std::unordered_map<std::string, EntityID>& editorIdMap) {

    std::string name = entityJson.value("name", "Entity");
    std::string categoryStr = entityJson.value("category", "Environment");
    EntityCategory category = ParseCategory(categoryStr);

    EntityID entityId = scene->CreateEntity(category, name);
    scene->registry.SetCategoryName(entityId, categoryStr);

    // Store editor ID mapping
    if (entityJson.contains("editorId")) {
        std::string editorId = entityJson["editorId"].get<std::string>();
        editorIdMap[editorId] = entityId;
        scene->registry.SetEditorId(entityId, editorId);
    }

    // Load components
    if (entityJson.contains("components")) {
        LoadComponents(entityJson["components"], entityId, scene->registry, assets);
    }

    return entityId;
}

std::unique_ptr<UIObject> LoadUIElement(const json& uiJson, Scene* scene, FontEngine* fontEngine, EventService* eventService) {
    std::string type = uiJson.value("type", "Panel");
    std::string name = uiJson.value("name", "UIElement");
    
    std::unique_ptr<UIObject> el;
    
    auto parseHAlign = [](const std::string& s) {
        if (s == "Left") return TextAlignment::Left;
        if (s == "Right") return TextAlignment::Right;
        return TextAlignment::Center;
    };
    auto parseVAlign = [](const std::string& s) {
        if (s == "Top") return VerticalAlignment::Top;
        if (s == "Bottom") return VerticalAlignment::Bottom;
        return VerticalAlignment::Middle;
    };

    if (type == "Panel") {
        el = std::make_unique<UIPanel>(scene, name);
    } else if (type == "Text") {
        auto t = std::make_unique<UIText>(scene, name, fontEngine);
        t->Text = uiJson.value("text", "Text");
        auto colorVec = uiJson.value("textColor", std::vector<float>{1.0f, 1.0f, 1.0f});
        if (colorVec.size() >= 3) t->TextColor = glm::vec3(colorVec[0], colorVec[1], colorVec[2]);
        t->Scale = uiJson.value("scale", 1.0f);
        t->HorizontalAlign = parseHAlign(uiJson.value("horizontalAlign", "Center"));
        t->VerticalAlign = parseVAlign(uiJson.value("verticalAlign", "Middle"));
        el = std::move(t);
    } else if (type == "Button") {
        auto b = std::make_unique<UIButton>(scene, name, eventService);
        b->ActionType = uiJson.value("action", "");
        b->ActionTarget = uiJson.value("actionTarget", "");
        if (uiJson.contains("text")) {
            auto t = std::make_unique<UIText>(scene, name + "_text", fontEngine);
            t->Text = uiJson.value("text", "Button");
            auto colorVec = uiJson.value("textColor", std::vector<float>{1.0f, 1.0f, 1.0f});
            if (colorVec.size() >= 3) t->TextColor = glm::vec3(colorVec[0], colorVec[1], colorVec[2]);
            t->Scale = uiJson.value("scale", 1.0f);
            t->HorizontalAlign = parseHAlign(uiJson.value("horizontalAlign", "Center"));
            t->VerticalAlign = parseVAlign(uiJson.value("verticalAlign", "Middle"));
            b->AddChild(std::move(t));
        }
        el = std::move(b);
    } else if (type == "Input") {
        auto i = std::make_unique<UIInputField>(scene, name, eventService, fontEngine);
        if (i->GetTextElement()) {
            i->GetTextElement()->Text = uiJson.value("text", "");
            auto colorVec = uiJson.value("textColor", std::vector<float>{1.0f, 1.0f, 1.0f});
            if (colorVec.size() >= 3) i->GetTextElement()->TextColor = glm::vec3(colorVec[0], colorVec[1], colorVec[2]);
            i->GetTextElement()->Scale = uiJson.value("scale", 1.0f);
        }
        el = std::move(i);
    } else {
        el = std::make_unique<UIPanel>(scene, name);
    }

    el->Position = ReadVec2(uiJson, "position");
    el->Size = ReadVec2(uiJson, "size", {100.0f, 40.0f});
    el->Active = uiJson.value("active", true);

    std::string editorId = uiJson.value("editorId", "");
    if (!editorId.empty()) {
        scene->registry.SetEditorId(el->GetID(), editorId);
    }
    
    if (uiJson.contains("backgroundColor") && uiJson["backgroundColor"].is_array() && uiJson["backgroundColor"].size() >= 4) {
        el->BackgroundColor = glm::vec4(
            uiJson["backgroundColor"][0].get<float>(),
            uiJson["backgroundColor"][1].get<float>(),
            uiJson["backgroundColor"][2].get<float>(),
            uiJson["backgroundColor"][3].get<float>()
        );
        if (auto* btn = dynamic_cast<UIButton*>(el.get())) {
            const glm::vec4 c = el->BackgroundColor;
            btn->NormalColor = c;
            btn->HoverColor = glm::vec4(std::min(1.0f, c.r + 0.12f), std::min(1.0f, c.g + 0.12f), std::min(1.0f, c.b + 0.12f), c.a);
            btn->PressedColor = glm::vec4(std::max(0.0f, c.r - 0.12f), std::max(0.0f, c.g - 0.12f), std::max(0.0f, c.b - 0.12f), c.a);
        }
    }

    if (uiJson.contains("children") && uiJson["children"].is_array()) {
        for (const auto& childJson : uiJson["children"]) {
            if (auto childEl = LoadUIElement(childJson, scene, fontEngine, eventService)) {
                el->AddChild(std::move(childEl));
            }
        }
    }

    return el;
}

} // anonymous namespace

// ============================================================
// LoadScene
// ============================================================
SceneSerializer::SceneLoadResult SceneSerializer::LoadScene(
    const std::string& filepath, Scene* scene, AssetManager* assets,
    FontEngine* fontEngine, EventService* eventService) {

    SceneLoadResult result;

    // Read file
    std::ifstream file(filepath);
    if (!file.is_open()) {
        result.errorMessage = "Failed to open scene file: " + filepath;
        ENGINE_ERROR("%s", result.errorMessage.c_str());
        return result;
    }

    // Parse JSON
    json sceneJson;
    try {
        sceneJson = json::parse(file);
    } catch (const json::parse_error& e) {
        result.errorMessage = "JSON parse error in " + filepath + ": " + e.what();
        ENGINE_ERROR("%s", result.errorMessage.c_str());
        return result;
    }

    if (!sceneJson.contains("scene")) {
        result.errorMessage = "Missing 'scene' root object in " + filepath;
        ENGINE_ERROR("%s", result.errorMessage.c_str());
        return result;
    }

    const auto& sceneData = sceneJson["scene"];

    // Camera settings
    if (sceneData.contains("camera") && sceneData["camera"].is_object()) {
        const auto& cam = sceneData["camera"];
        glm::vec2 camPos = ReadVec2(cam, "position");
        float camScale = cam.value("scale", 1.0f);
        scene->GetCamera().SetCameraPosition(camPos.x, camPos.y);
        scene->GetCamera().SetScale(camScale);

        CameraConfig cfg;
        cfg.followPlayer = cam.value("followPlayer", false);
        cfg.smoothness = std::clamp(cam.value("smoothness", 8.0f), 0.0f, 60.0f);
        if (cam.contains("followOffset")) cfg.followOffset = ReadVec2(cam, "followOffset");
        if (cam.contains("deadzone")) {
            glm::vec2 dz = ReadVec2(cam, "deadzone");
            cfg.deadzone = {std::max(0.0f, dz.x), std::max(0.0f, dz.y)};
        }
        cfg.lookAhead = std::clamp(cam.value("lookAhead", 0.0f), 0.0f, 2.0f);
        cfg.useBounds = cam.value("useBounds", false);
        if (cam.contains("boundsMin")) cfg.boundsMin = ReadVec2(cam, "boundsMin");
        if (cam.contains("boundsMax")) cfg.boundsMax = ReadVec2(cam, "boundsMax");
        if (cfg.boundsMin.x > cfg.boundsMax.x) std::swap(cfg.boundsMin.x, cfg.boundsMax.x);
        if (cfg.boundsMin.y > cfg.boundsMax.y) std::swap(cfg.boundsMin.y, cfg.boundsMax.y);
        scene->SetCameraConfig(cfg);
    }

    // Scene 2D Lighting settings
    if (sceneData.contains("lighting") && sceneData["lighting"].is_object()) {
        const auto& lg = sceneData["lighting"];
        LightingConfig lcfg;
        lcfg.enabled = lg.value("enabled", false);
        if (lg.contains("ambientColor") && lg["ambientColor"].is_array() && lg["ambientColor"].size() >= 3) {
            lcfg.ambientColor.r = std::clamp(lg["ambientColor"][0].is_number() ? lg["ambientColor"][0].get<float>() : 0.28f, 0.0f, 1.0f);
            lcfg.ambientColor.g = std::clamp(lg["ambientColor"][1].is_number() ? lg["ambientColor"][1].get<float>() : 0.32f, 0.0f, 1.0f);
            lcfg.ambientColor.b = std::clamp(lg["ambientColor"][2].is_number() ? lg["ambientColor"][2].get<float>() : 0.44f, 0.0f, 1.0f);
        }
        lcfg.ambientIntensity = std::clamp(lg.value("ambientIntensity", 0.4f), 0.0f, 1.0f);
        scene->SetLightingConfig(lcfg);
    }

    // Scene settings (per-scene overrides)
    if (sceneData.contains("settings") && sceneData["settings"].is_object()) {
        const auto& settings = sceneData["settings"];
        if (settings.contains("playerPrefab") && settings["playerPrefab"].is_string()) {
            scene->SetPlayerPrefab(settings["playerPrefab"].get<std::string>());
        }
        if (settings.contains("spawnPosition")) {
            scene->SetSpawnPosition(ReadVec2(settings, "spawnPosition"));
        }
    }

    // Load entities
    if (sceneData.contains("entities") && sceneData["entities"].is_array()) {
        for (const auto& entityJson : sceneData["entities"]) {
            result.entities.push_back(LoadEntity(entityJson, scene, assets, result.editorIdMap));
        }
    }

    // Wire relationships
    if (sceneData.contains("relationships") && sceneData["relationships"].is_array()) {
        for (const auto& rel : sceneData["relationships"]) {
            std::string parentEditorId = rel.value("parent", "");
            auto parentIt = result.editorIdMap.find(parentEditorId);
            if (parentIt == result.editorIdMap.end()) {
                ENGINE_WARN("Relationship references unknown parent editorId: '%s'", parentEditorId.c_str());
                continue;
            }
            EntityID parentId = parentIt->second;

            RelationshipComponent parentRel;

            if (rel.contains("children") && rel["children"].is_array()) {
                for (const auto& childIdJson : rel["children"]) {
                    std::string childEditorId = childIdJson.get<std::string>();
                    auto childIt = result.editorIdMap.find(childEditorId);
                    if (childIt == result.editorIdMap.end()) {
                        ENGINE_WARN("Relationship references unknown child editorId: '%s'", childEditorId.c_str());
                        continue;
                    }
                    EntityID childId = childIt->second;
                    parentRel.children.push_back(childId);

                    // Child relationship
                    RelationshipComponent childRel;
                    childRel.parent = parentId;
                    scene->registry.AddComponent<RelationshipComponent>(childId, childRel);

                    // Wire parent transform pointer
                    if (scene->registry.HasComponent<TransformComponent>(childId) &&
                        scene->registry.HasComponent<TransformComponent>(parentId)) {
                        scene->registry.GetComponent<TransformComponent>(childId).parentTransform =
                            &scene->registry.GetComponent<TransformComponent>(parentId);
                    }
                }
            }

            scene->registry.AddComponent<RelationshipComponent>(parentId, parentRel);
        }
    }

    // Load UI (skip in headless/server mode where fontEngine is not available)
    if (fontEngine && sceneData.contains("ui") && sceneData["ui"].is_array()) {
        for (const auto& uiJson : sceneData["ui"]) {
            if (auto el = LoadUIElement(uiJson, scene, fontEngine, eventService)) {
                scene->registry.AddUIElement(std::move(el));
            }
        }
    }

    int entityCount = 0;
    if (sceneData.contains("entities") && sceneData["entities"].is_array()) {
        entityCount = static_cast<int>(sceneData["entities"].size());
    }
    ENGINE_LOG("Scene loaded from '%s': %d entities", filepath.c_str(), entityCount);

    result.success = true;
    return result;
}

// ============================================================
// SaveScene
// ============================================================
bool SceneSerializer::SaveScene(const std::string& filepath, const Scene* scene) {
    json sceneJson;
    sceneJson["version"] = 1;

    json sceneData;
    sceneData["name"] = "SavedScene";

    // Camera
    json cam;
    auto camPos = scene->GetCamera().GetCameraPosition();
    const auto& camCfg = scene->GetCameraConfig();
    cam["position"] = {camPos.x, camPos.y};
    cam["scale"] = scene->GetCamera().GetScale();
    cam["followPlayer"] = camCfg.followPlayer;
    cam["smoothness"] = camCfg.smoothness;
    cam["followOffset"] = {camCfg.followOffset.x, camCfg.followOffset.y};
    cam["deadzone"] = {camCfg.deadzone.x, camCfg.deadzone.y};
    cam["lookAhead"] = camCfg.lookAhead;
    cam["useBounds"] = camCfg.useBounds;
    cam["boundsMin"] = {camCfg.boundsMin.x, camCfg.boundsMin.y};
    cam["boundsMax"] = {camCfg.boundsMax.x, camCfg.boundsMax.y};
    sceneData["camera"] = cam;

    // 2D Lighting
    const auto& lcfg = scene->GetLightingConfig();
    json lg;
    lg["enabled"] = lcfg.enabled;
    lg["ambientColor"] = {lcfg.ambientColor.r, lcfg.ambientColor.g, lcfg.ambientColor.b};
    lg["ambientIntensity"] = lcfg.ambientIntensity;
    sceneData["lighting"] = lg;

    // Entities
    json entitiesArray = json::array();

    // Iterate through all category buckets to find alive entities
    for (int c = 0; c < static_cast<int>(EntityCategory::Count); ++c) {
        EntityCategory cat = static_cast<EntityCategory>(c);
        const auto& bucket = scene->registry.GetEntities(cat);

        for (std::uint32_t index : bucket) {
            // Since we're iterating buckets, the entity should be alive
            // We need the real EntityID — reconstruct using slot data
            // For now, just use index with generation 0 for the lookup
            // The actual EntityID doesn't matter for serialization, we just need data

            // Build a temporary EntityID — we iterate alive entities from buckets
            // so we know the index is valid. Generation doesn't matter for Get/Has.
            EntityID eid = MakeEntityID(index, 0);

            json entityJson;
            entityJson["name"] = std::string(scene->registry.GetName(eid));
            entityJson["category"] = CategoryToString(cat);

            const auto& editorId = scene->registry.GetEditorId(eid);
            if (!editorId.empty()) {
                entityJson["editorId"] = editorId;
            }

            json comps;

            // Transform
            if (scene->registry.HasComponent<TransformComponent>(eid)) {
                const auto& t = scene->registry.GetComponent<TransformComponent>(eid);
                json tj;
                tj["position"] = {t.position.x, t.position.y};
                tj["localPosition"] = {t.localPosition.x, t.localPosition.y};
                tj["size"] = {t.size.x, t.size.y};
                tj["rotation"] = t.rotation;
                comps["transform"] = tj;
            }

            // Sprite
            if (scene->registry.HasComponent<SpriteComponent2D>(eid)) {
                const auto& s = scene->registry.GetComponent<SpriteComponent2D>(eid);
                json sj;
                sj["frameIndex"] = s.frameIndex;
                sj["layer"] = LayerToString(s.layer);
                // Note: we can't reverse-resolve objectId from spriteSheet pointer
                // The editor will need to maintain this mapping
                comps["sprite"] = sj;
            }

            // Collider
            if (scene->registry.HasComponent<ColliderComponent>(eid)) {
                const auto& c = scene->registry.GetComponent<ColliderComponent>(eid);
                json cj;
                cj["isTrigger"] = c.IsTrigger();
                cj["autoBounds"] = c.GetAutoBounds();
                cj["layer"] = c.GetLayer();
                cj["layerMask"] = c.GetLayerMask();
                comps["collider"] = cj;
            }

            // RigidBody
            if (scene->registry.HasComponent<RigidBodyComponent>(eid)) {
                const auto& r = scene->registry.GetComponent<RigidBodyComponent>(eid);
                json rj;
                rj["bodyType"] = BodyTypeToString(r.GetType());
                rj["mass"] = r.GetMass();
                rj["drag"] = r.GetDrag();
                rj["gravityScale"] = r.GetGravityScale();
                rj["useGravity"] = r.GetUseGravity();
                rj["elasticity"] = r.GetElasticity();
                comps["rigidbody"] = rj;
            }

            // Animator
            if (scene->registry.HasComponent<AnimatorComponent>(eid)) {
                json aj;
                aj["speed"] = 1.0f; // Can't read speed back from AnimatorComponent currently
                comps["animator"] = aj;
            }

            // Controller
            if (scene->registry.HasComponent<ControllerComponent>(eid)) {
                const auto& cc = scene->registry.GetComponent<ControllerComponent>(eid);
                json cj;
                switch (cc.type) {
                    case ControllerComponent::Type::TopDown: cj["type"] = "topdown"; break;
                    case ControllerComponent::Type::None: cj["type"] = "none"; break;
                    case ControllerComponent::Type::Car: cj["type"] = "car"; break;
                    case ControllerComponent::Type::Spaceship: cj["type"] = "spaceship"; break;
                    default: cj["type"] = "platformer"; break;
                }
                cj["speed"] = cc.speed;
                cj["acceleration"] = cc.acceleration;
                cj["damping"] = cc.damping;
                cj["jump"] = cc.jump;
                cj["fallGravity"] = cc.fallGravity;
                cj["maxFallSpeed"] = cc.maxFallSpeed;
                cj["airControl"] = cc.airControl;
                cj["coyoteTime"] = cc.coyoteTime;
                cj["groundCheckDist"] = cc.groundCheckDist;
                cj["turnSpeed"] = cc.turnSpeed;
                cj["grip"] = cc.grip;
                cj["brakeForce"] = cc.brakeForce;
                cj["reverseFactor"] = cc.reverseFactor;
                cj["minSteerSpeed"] = cc.minSteerSpeed;
                cj["freeze"] = cc.freeze;
                if (!cc.groundCategories.empty()) cj["groundCategories"] = cc.groundCategories;
                comps["controller"] = cj;
            }

            // Scripts
            if (scene->registry.HasComponent<ScriptComponent>(eid)) {
                const auto& sc = scene->registry.GetComponent<ScriptComponent>(eid);
                if (!sc.scripts.empty()) {
                    json arr = json::array();
                    for (const auto& entry : sc.scripts) {
                        json scj;
                        scj["path"] = entry.scriptPath;
                        scj["class"] = entry.className;
                        json props = json::object();
                        for (const auto& [k, v] : entry.properties) props[k] = v;
                        scj["properties"] = props;
                        arr.push_back(scj);
                    }
                    comps["scripts"] = arr;
                }
            }

            // Raycasts
            if (scene->registry.HasComponent<RaycastComponent>(eid)) {
                const auto& rc = scene->registry.GetComponent<RaycastComponent>(eid);
                if (!rc.raycasts.empty()) {
                    json arr = json::array();
                    for (const auto& entry : rc.raycasts) {
                        json rj;
                        rj["name"] = entry.name;
                        rj["offset"] = {entry.offset.x, entry.offset.y};
                        rj["direction"] = {entry.direction.x, entry.direction.y};
                        rj["length"] = entry.length;
                        rj["rotateWithEntity"] = entry.rotateWithEntity;
                        rj["hitTriggers"] = entry.hitTriggers;
                        rj["enabled"] = entry.enabled;
                        rj["layerMask"] = entry.layerMask;
                        arr.push_back(rj);
                    }
                    comps["raycasts"] = arr;
                }
            }

            // Physics Effector
            if (scene->registry.HasComponent<EffectorComponent>(eid)) {
                const auto& eff = scene->registry.GetComponent<EffectorComponent>(eid);
                json ej;
                ej["enabled"] = eff.enabled;
                ej["mode"] = EffectorComponent::ModeToString(eff.mode);
                ej["direction"] = {eff.direction.x, eff.direction.y};
                ej["strength"] = eff.strength;
                ej["preservePerpendicular"] = eff.preservePerpendicular;
                ej["layerMask"] = eff.layerMask;
                comps["effector"] = ej;
            }

            // Path Mover
            if (scene->registry.HasComponent<MoverComponent>(eid)) {
                const auto& mv = scene->registry.GetComponent<MoverComponent>(eid);
                json mj;
                mj["enabled"] = mv.enabled;
                mj["mode"] = MoverComponent::ModeToString(mv.mode);
                if (mv.hasAnchor) mj["anchor"] = {mv.anchor.x, mv.anchor.y};
                mj["offset"] = {mv.offset.x, mv.offset.y};
                mj["speed"] = mv.speed;
                mj["phase"] = mv.phase;
                mj["spinSpeed"] = mv.spinSpeed;
                mj["carryBodies"] = mv.carryBodies;
                comps["mover"] = mj;
            }

            // Audio Source
            if (scene->registry.HasComponent<AudioSourceComponent>(eid)) {
                const auto& src = scene->registry.GetComponent<AudioSourceComponent>(eid);
                json aj;
                aj["clip"] = src.clip;
                aj["bus"] = src.bus;
                aj["volume"] = src.volume;
                aj["pitch"] = src.pitch;
                aj["loop"] = src.loop;
                aj["playOnStart"] = src.playOnStart;
                aj["spatial"] = src.spatial;
                aj["maxDistance"] = src.maxDistance;
                comps["audioSource"] = aj;
            }

            // 2D Particle Emitter
            if (scene->registry.HasComponent<ParticleComponent>(eid)) {
                const auto& pc = scene->registry.GetComponent<ParticleComponent>(eid);
                json pj;
                pj["enabled"] = pc.enabled;
                pj["emitting"] = pc.emitting;
                pj["emitRate"] = pc.emitRate;
                pj["burstCount"] = pc.burstCount;
                pj["burstOnStart"] = pc.burstOnStart;
                pj["lifetimeMin"] = pc.lifetimeMin;
                pj["lifetimeMax"] = pc.lifetimeMax;
                pj["speedMin"] = pc.speedMin;
                pj["speedMax"] = pc.speedMax;
                pj["angleDeg"] = pc.angleDeg;
                pj["spreadDeg"] = pc.spreadDeg;
                pj["gravity"] = pc.gravity;
                pj["drag"] = pc.drag;
                pj["sizeStart"] = pc.sizeStart;
                pj["sizeEnd"] = pc.sizeEnd;
                pj["colorStart"] = {pc.colorStart.r, pc.colorStart.g, pc.colorStart.b, pc.colorStart.a};
                pj["colorEnd"] = {pc.colorEnd.r, pc.colorEnd.g, pc.colorEnd.b, pc.colorEnd.a};
                pj["shape"] = ParticleComponent::ShapeToString(pc.shape);
                pj["additive"] = pc.additive;
                pj["localOffset"] = {pc.localOffset.x, pc.localOffset.y};
                pj["spawnRadius"] = pc.spawnRadius;
                comps["particles"] = pj;
            }

            // Parallax Background
            if (scene->registry.HasComponent<ParallaxComponent>(eid)) {
                const auto& px = scene->registry.GetComponent<ParallaxComponent>(eid);
                json jpx;
                jpx["enabled"] = px.enabled;
                jpx["factor"] = {px.factor.x, px.factor.y};
                jpx["repeatX"] = px.repeatX;
                jpx["repeatY"] = px.repeatY;
                jpx["autoScroll"] = {px.autoScroll.x, px.autoScroll.y};
                jpx["sortOrder"] = px.sortOrder;
                comps["parallax"] = jpx;
            }

            // 2D Point / Spot Light
            if (scene->registry.HasComponent<Light2DComponent>(eid)) {
                const auto& l = scene->registry.GetComponent<Light2DComponent>(eid);
                json jl;
                jl["enabled"] = l.enabled;
                jl["color"] = {l.color.r, l.color.g, l.color.b};
                jl["intensity"] = l.intensity;
                jl["radius"] = l.radius;
                jl["falloff"] = l.falloff;
                jl["innerAngleDeg"] = l.innerAngleDeg;
                jl["outerAngleDeg"] = l.outerAngleDeg;
                jl["flicker"] = l.flicker;
                jl["glow"] = l.glow;
                jl["localOffset"] = {l.localOffset.x, l.localOffset.y};
                comps["light2d"] = jl;
            }

            // 2D Tilemap
            if (scene->registry.HasComponent<TilemapComponent>(eid)) {
                const auto& tm = scene->registry.GetComponent<TilemapComponent>(eid);
                json jtm;
                jtm["enabled"] = tm.enabled;
                jtm["objectId"] = tm.objectId;
                jtm["layer"] = LayerToString(tm.layer);
                jtm["tileSize"] = tm.tileSize;
                jtm["width"] = tm.width;
                jtm["height"] = tm.height;
                jtm["tiles"] = tm.tiles;
                jtm["generateColliders"] = tm.generateColliders;
                jtm["physicsLayer"] = tm.physicsLayer;
                jtm["layerMask"] = tm.layerMask;
                jtm["sortOrder"] = tm.sortOrder;
                comps["tilemap"] = jtm;
            }

            entityJson["components"] = comps;
            entitiesArray.push_back(entityJson);
        }
    }

    sceneData["entities"] = entitiesArray;

    // Relationships
    json relsArray = json::array();
    for (EntityID eid : scene->registry.ViewRelationships()) {
        const auto& rel = scene->registry.GetComponent<RelationshipComponent>(eid);
        if (rel.children.empty()) continue; // Only save parent entries

        const auto& parentEditorId = scene->registry.GetEditorId(eid);
        if (parentEditorId.empty()) continue;

        json relJson;
        relJson["parent"] = parentEditorId;
        json childrenArr = json::array();
        for (EntityID child : rel.children) {
            const auto& childEditorId = scene->registry.GetEditorId(child);
            if (!childEditorId.empty()) {
                childrenArr.push_back(childEditorId);
            }
        }
        relJson["children"] = childrenArr;
        relsArray.push_back(relJson);
    }
    sceneData["relationships"] = relsArray;

    // Serialize UI
    auto saveUIElement = [&scene](const UIObject* el, auto& saveUIElementRef) -> json {
        json uiJson;
        uiJson["name"] = std::string(scene->registry.GetName(el->GetID()));
        uiJson["editorId"] = std::string(scene->registry.GetEditorId(el->GetID()));
        uiJson["position"] = {el->Position.x, el->Position.y};
        uiJson["size"] = {el->Size.x, el->Size.y};
        uiJson["active"] = el->Active;
        uiJson["backgroundColor"] = {el->BackgroundColor.r, el->BackgroundColor.g, el->BackgroundColor.b, el->BackgroundColor.a};

        if (dynamic_cast<const UIPanel*>(el)) uiJson["type"] = "Panel";
        if (auto t = dynamic_cast<const UIText*>(el)) {
            uiJson["type"] = "Text";
            uiJson["text"] = t->Text;
            uiJson["textColor"] = {t->TextColor.r, t->TextColor.g, t->TextColor.b};
        } else if (auto b = dynamic_cast<const UIButton*>(el)) {
            uiJson["type"] = "Button";
            uiJson["action"] = b->ActionType;
            uiJson["actionTarget"] = b->ActionTarget;
            // The text is a child but for simplicity in editor, we handle it
        } else if (auto i = dynamic_cast<const UIInputField*>(el)) {
            uiJson["type"] = "Input";
            if (i->GetTextElement()) uiJson["text"] = i->GetTextElement()->Text;
        }

        json childrenArr = json::array();
        for (const auto& child : el->GetChildren()) {
            childrenArr.push_back(saveUIElementRef(child.get(), saveUIElementRef));
        }
        if (!childrenArr.empty()) uiJson["children"] = childrenArr;

        return uiJson;
    };

    json uiArray = json::array();
    for (const auto& el : scene->registry.GetUIElements()) {
        uiArray.push_back(saveUIElement(el.get(), saveUIElement));
    }
    sceneData["ui"] = uiArray;

    sceneJson["scene"] = sceneData;

    // Write to file
    std::ofstream out(filepath);
    if (!out.is_open()) {
        ENGINE_ERROR("Failed to open file for saving: %s", filepath.c_str());
        return false;
    }

    out << sceneJson.dump(4);
    out.close();

    ENGINE_LOG("Scene saved to '%s'", filepath.c_str());
    return true;
}

// ============================================================
// InstantiatePrefab
// ============================================================
EntityID SceneSerializer::InstantiatePrefab(
    const std::string& filepath, Scene* scene, AssetManager* assets,
    const glm::vec2& position, std::unordered_map<std::string, EntityID>* outEditorIdMap,
    EntityID existingRootId) {

    // Read file
    std::ifstream file(filepath);
    if (!file.is_open()) {
        ENGINE_ERROR("Failed to open prefab file: %s", filepath.c_str());
        return 0;
    }

    json prefabJson;
    try {
        prefabJson = json::parse(file);
    } catch (const json::parse_error& e) {
        ENGINE_ERROR("JSON parse error in prefab %s: %s", filepath.c_str(), e.what());
        return 0;
    }

    if (!prefabJson.contains("prefab")) {
        ENGINE_ERROR("Missing 'prefab' root object in %s", filepath.c_str());
        return 0;
    }

    const auto& prefabData = prefabJson["prefab"];
    std::unordered_map<std::string, EntityID> localEditorIdMap;

    std::string name = prefabData.value("name", "PrefabEntity");

    // Create or reuse root entity
    EntityID rootId;
    std::string rootCatStr = prefabData.value("category", "Environment");
    if (existingRootId != 0) {
        rootId = existingRootId;
    } else {
        EntityCategory category = ParseCategory(rootCatStr);
        rootId = scene->CreateEntity(category, name);
    }
    scene->registry.SetCategoryName(rootId, rootCatStr);

    // Load components
    if (prefabData.contains("components")) {
        LoadComponents(prefabData["components"], rootId, scene->registry, assets);
    }

    // Override position if transform was loaded
    if (scene->registry.HasComponent<TransformComponent>(rootId)) {
        scene->registry.GetComponent<TransformComponent>(rootId).position = position;
    }

    // Store editor ID for root
    if (prefabData.contains("editorId")) {
        std::string editorId = prefabData["editorId"].get<std::string>();
        localEditorIdMap[editorId] = rootId;
        scene->registry.SetEditorId(rootId, editorId);
    }

    // Process children recursively
    auto loadChildren = [&](const json& nodeJson, EntityID parentId, auto& selfRef) -> void {
        if (!nodeJson.contains("children") || !nodeJson["children"].is_array()) return;
        RelationshipComponent parentRel = scene->registry.HasComponent<RelationshipComponent>(parentId)
            ? scene->registry.GetComponent<RelationshipComponent>(parentId)
            : RelationshipComponent{};

        for (const auto& childJson : nodeJson["children"]) {
            std::string childName = childJson.value("name", "Child");
            std::string childCatStr = childJson.value("category", "Environment");
            EntityCategory childCat = ParseCategory(childCatStr);

            EntityID childId = scene->CreateEntity(childCat, childName);
            scene->registry.SetCategoryName(childId, childCatStr);

            if (childJson.contains("components")) {
                LoadComponents(childJson["components"], childId, scene->registry, assets);
            }

            if (childJson.contains("editorId")) {
                std::string childEditorId = childJson["editorId"].get<std::string>();
                localEditorIdMap[childEditorId] = childId;
                scene->registry.SetEditorId(childId, childEditorId);
            }

            parentRel.children.push_back(childId);

            RelationshipComponent childRel;
            childRel.parent = parentId;
            scene->registry.AddComponent<RelationshipComponent>(childId, childRel);

            if (scene->registry.HasComponent<TransformComponent>(childId) &&
                scene->registry.HasComponent<TransformComponent>(parentId)) {
                scene->registry.GetComponent<TransformComponent>(childId).parentTransform =
                    &scene->registry.GetComponent<TransformComponent>(parentId);
            }

            selfRef(childJson, childId, selfRef);
        }

        scene->registry.AddComponent<RelationshipComponent>(parentId, parentRel);
    };
    loadChildren(prefabData, rootId, loadChildren);

    // Copy editor ID map to output if requested
    if (outEditorIdMap) {
        for (const auto& [k, v] : localEditorIdMap) {
            (*outEditorIdMap)[k] = v;
        }
    }

    ENGINE_LOG("Prefab '%s' instantiated from '%s'", name.c_str(), filepath.c_str());
    return rootId;
}
