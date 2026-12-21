#include "bindings.h"

#include <pybind11/pybind11.h>
#include <pybind11/embed.h>
#include <pybind11/stl.h>
#include <pybind11/operators.h>

#include "../services/base/entityregistry/entityregistry.h"
#include "../objects/components/components.h"
#include "../objects/components/rigidbodycomponent.h"
#include "../objects/components/collidercomponent.h"
#include "../objects/components/raycastcomponent.h"
#include "../objects/components/effectorcomponent.h"
#include "../objects/components/movercomponent.h"
#include "../objects/components/audiosourcecomponent.h"
#include "../objects/components/particlecomponent.h"
#include "../objects/components/animator.h"
#include "../core/input.h"
#include "../services/networkservice.h"
#include "../services/networkcontrol.h"
#include "../assets/assetmanager.h"
#include "../core/playerinput.h"
#include "../core/projectpaths.h"
#include "../levels/datadrivenscene.h"
#include "../serialization/sceneserializer.h"
#include "../services/base/raycast.h"
#include "scriptengine_py.h"

#include <GLFW/glfw3.h>
#include <string>
#include <cmath>
#include <filesystem>
#include <stdexcept>

namespace py = pybind11;

static NetworkService* s_NetService = nullptr;
static NetworkControl* s_NetControl = nullptr;

std::function<void(const std::string&)> g_ChangeSceneCallback;

void SetNetworkBindings(NetworkService* ns, NetworkControl* nc) {
    s_NetService = ns;
    s_NetControl = nc;
}

static DataDrivenScene* s_Scene = nullptr;
void SetScriptScene(DataDrivenScene* scene) { s_Scene = scene; }
DataDrivenScene* GetScriptScene() { return s_Scene; }

void EndScriptInputFrame()
{
    if (s_NetControl) s_NetControl->EndScriptFrame();
}

namespace
{
    constexpr size_t kMaxEntities = 5000;

    DataDrivenScene& CurrentScene()
    {
        if (!s_Scene) throw std::runtime_error("no scene is running");
        return *s_Scene;
    }

    // NaN or infinity would spread through physics and the network
    float Finite(float v)
    {
        if (!std::isfinite(v)) throw py::value_error("the value must be a finite number");
        return v;
    }
    glm::vec2 Finite(const glm::vec2& v) { return {Finite(v.x), Finite(v.y)}; }

    EntityHandle Handle(EntityID id) { return EntityHandle{&CurrentScene().registry, id}; }

    void CheckRoomForEntity()
    {
        if (CurrentScene().registry.CountAlive() >= kMaxEntities)
            throw std::runtime_error("too many entities (" + std::to_string(kMaxEntities) + ")");
    }

    EntityCategory CategoryFrom(const std::string& name)
    {
        if (name.empty() || name.size() > 60) throw py::value_error("category name must be 1 to 60 characters");
        if (name == "Player" || name == "UI") throw py::value_error("category cannot be Player or UI");
        if (name == "Enemy") return EntityCategory::Enemy;
        if (name == "Projectile") return EntityCategory::Projectile;
        return EntityCategory::Environment;
    }

    Layer LayerFrom(const std::string& name)
    {
        if (name == "Player") return Layer::Player;
        if (name == "Foreground") return Layer::Foreground;
        if (name == "Background") return Layer::Background;
        throw py::value_error("layer must be Player, Foreground or Background");
    }

    std::string LayerName(Layer layer)
    {
        return layer == Layer::Player ? "Player" : layer == Layer::Background ? "Background" : layer == Layer::UI ? "UI" : "Foreground";
    }

    void SetSprite(EntityID entity, const std::string& objectId)
    {
        DataDrivenScene& scene = CurrentScene();
        auto& sprite = scene.registry.GetComponent<SpriteComponent2D>(entity);
        try {
            sprite.spriteSheet = scene.GetAssets()->GetSpriteSheet(objectId);
        } catch (const std::out_of_range&) {
            throw py::value_error("there is no object called '" + objectId + "'");
        }
        sprite.objectId = objectId;
    }

    // A file inside the project, named without folders
    std::string ProjectFile(const std::string& folder, std::string name, const std::string& extension)
    {
        if (name.size() < extension.size() || name.compare(name.size() - extension.size(), extension.size(), extension) != 0) name += extension;
        if (name.find_first_of("/\\") != std::string::npos || name.find("..") != std::string::npos)
            throw py::value_error("'" + name + "' must be a plain name");
        const std::string path = ProjectPaths::Resolve(ProjectPaths::kDefaultRoot + "/" + folder + "/" + name);
        std::error_code ec;
        if (!std::filesystem::is_regular_file(path, ec)) throw py::value_error("there is no " + folder + "/" + name);
        return path;
    }

    const PlayerInput* InputOf(const InputProxy& p)
    {
        return s_NetControl && p.player ? s_NetControl->FindPlayerInput(p.player) : nullptr;
    }

    py::object HitOrNone(const RaycastHit& hit)
    {
        return hit.hit ? py::cast(hit) : py::object(py::none());
    }

    EntityID IdOrZero(const py::object& entity)
    {
        return entity.is_none() ? 0 : entity.cast<EntityHandle>().entityId;
    }

    RaycastEntry* GetRaycastEntry(const RaycastProxy& p)
    {
        if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<RaycastComponent>(p.entityId))
            return nullptr;
        auto& comp = p.registry->GetComponent<RaycastComponent>(p.entityId);
        if (p.index >= comp.raycasts.size()) return nullptr;
        return &comp.raycasts[p.index];
    }

    glm::vec2 Rotate2D(const glm::vec2& v, float angle)
    {
        const float c = std::cos(angle);
        const float s = std::sin(angle);
        return {v.x * c - v.y * s, v.x * s + v.y * c};
    }

    void ComputeRaycastWorld(const RaycastProxy& p, const RaycastEntry& entry, glm::vec2& outOrigin, glm::vec2& outDir)
    {
        glm::vec2 pos(0.0f);
        float rot = 0.0f;
        if (p.registry && p.registry->HasComponent<TransformComponent>(p.entityId)) {
            const auto& t = p.registry->GetComponent<TransformComponent>(p.entityId);
            pos = t.GetWorldPosition();
            rot = t.rotation;
        }
        glm::vec2 offset = entry.rotateWithEntity ? Rotate2D(entry.offset, rot) : entry.offset;
        glm::vec2 dir = entry.rotateWithEntity ? Rotate2D(entry.direction, rot) : entry.direction;
        const float len = glm::length(dir);
        dir = len > 1e-6f ? (dir / len) : glm::vec2(1.0f, 0.0f);
        outOrigin = pos + offset;
        outDir = dir;
    }

    RaycastHit CastProxy(const RaycastProxy& p)
    {
        RaycastHit hit;
        const RaycastEntry* entry = GetRaycastEntry(p);
        if (!entry || !entry->enabled || entry->length <= 0.0f) return hit;
        glm::vec2 origin, dir;
        ComputeRaycastWorld(p, *entry, origin, dir);
        CurrentScene().GetPhysics().Raycast(origin, dir, entry->length, hit, entry->layerMask, p.entityId, entry->hitTriggers);
        return hit;
    }
}

// ============================================================
// The "shawnty" embedded Python module
// This is automatically available to any Python script running
// inside the engine's embedded interpreter.
// ============================================================
PYBIND11_EMBEDDED_MODULE(shawnty, m) {
    m.doc() = "ShawntyEngine Python scripting API";

    // ========================================
    // Vec2 — wraps glm::vec2
    // ========================================
    py::class_<glm::vec2>(m, "Vec2")
        .def(py::init<>())
        .def(py::init<float, float>())
        .def_readwrite("x", &glm::vec2::x)
        .def_readwrite("y", &glm::vec2::y)
        .def("__repr__", [](const glm::vec2& v) {
            return "Vec2(" + std::to_string(v.x) + ", " + std::to_string(v.y) + ")";
        })
        .def("__add__", [](const glm::vec2& a, const glm::vec2& b) { return a + b; })
        .def("__sub__", [](const glm::vec2& a, const glm::vec2& b) { return a - b; })
        .def("__mul__", [](const glm::vec2& a, float s) { return a * s; })
        .def("__rmul__", [](const glm::vec2& a, float s) { return s * a; })
        .def("__neg__", [](const glm::vec2& a) { return -a; })
        .def("length", [](const glm::vec2& v) { return glm::length(v); })
        .def("normalized", [](const glm::vec2& v) {
            float len = glm::length(v);
            if (len < 0.0001f) return glm::vec2(0.0f);
            return v / len;
        })
        .def_static("distance", [](const glm::vec2& a, const glm::vec2& b) {
            return glm::distance(a, b);
        })
        .def_static("dot", [](const glm::vec2& a, const glm::vec2& b) {
            return glm::dot(a, b);
        })
        .def_static("zero", []() { return glm::vec2(0.0f); })
        .def_static("one", []() { return glm::vec2(1.0f); })
        .def_static("up", []() { return glm::vec2(0.0f, 1.0f); })
        .def_static("right", []() { return glm::vec2(1.0f, 0.0f); });

    // ========================================
    // Transform — proxy for TransformComponent
    // ========================================
    py::class_<TransformProxy>(m, "Transform")
        .def_property("position",
            [](const TransformProxy& t) -> glm::vec2 {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return glm::vec2(0.0f);
                return t.registry->GetComponent<TransformComponent>(t.entityId).position;
            },
            [](TransformProxy& t, const glm::vec2& pos) {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return;
                t.registry->GetComponent<TransformComponent>(t.entityId).position = Finite(pos);
            })
        .def_property("local_position",
            [](const TransformProxy& t) -> glm::vec2 {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return glm::vec2(0.0f);
                return t.registry->GetComponent<TransformComponent>(t.entityId).localPosition;
            },
            [](TransformProxy& t, const glm::vec2& pos) {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return;
                t.registry->GetComponent<TransformComponent>(t.entityId).localPosition = Finite(pos);
            })
        .def_property("size",
            [](const TransformProxy& t) -> glm::vec2 {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return glm::vec2(1.0f);
                return t.registry->GetComponent<TransformComponent>(t.entityId).size;
            },
            [](TransformProxy& t, const glm::vec2& s) {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return;
                t.registry->GetComponent<TransformComponent>(t.entityId).size = Finite(s);
            })
        .def_property("rotation",
            [](const TransformProxy& t) -> float {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return 0.0f;
                return t.registry->GetComponent<TransformComponent>(t.entityId).rotation;
            },
            [](TransformProxy& t, float r) {
                if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return;
                t.registry->GetComponent<TransformComponent>(t.entityId).rotation = Finite(r);
            })
        .def("get_world_position", [](const TransformProxy& t) -> glm::vec2 {
            if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return glm::vec2(0.0f);
            return t.registry->GetComponent<TransformComponent>(t.entityId).GetWorldPosition();
        })
        .def("__repr__", [](const TransformProxy& t) {
            if (!t.registry->HasComponent<TransformComponent>(t.entityId)) return std::string("Transform(invalid)");
            auto& tc = t.registry->GetComponent<TransformComponent>(t.entityId);
            return "Transform(pos=" + std::to_string(tc.position.x) + "," + std::to_string(tc.position.y) +
                   " size=" + std::to_string(tc.size.x) + "," + std::to_string(tc.size.y) + ")";
        });

    // ========================================
    // RigidBody — proxy for RigidBodyComponent
    // ========================================
    py::class_<RigidBodyProxy>(m, "RigidBody")
        .def_property("velocity",
            [](const RigidBodyProxy& r) -> glm::vec2 {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return glm::vec2(0.0f);
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetVelocity();
            },
            [](RigidBodyProxy& r, const glm::vec2& v) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetVelocity(Finite(v));
            })
        .def("add_force", [](RigidBodyProxy& r, const glm::vec2& force) {
            if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
            r.registry->GetComponent<RigidBodyComponent>(r.entityId).AddForce(Finite(force));
        })
        .def("apply_impulse", [](RigidBodyProxy& r, const glm::vec2& impulse) {
            if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
            r.registry->GetComponent<RigidBodyComponent>(r.entityId).ApplyLinearImpulse(Finite(impulse));
        })
        .def_property("drag",
            [](const RigidBodyProxy& r) -> float {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return 0.0f;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetDrag();
            },
            [](RigidBodyProxy& r, float d) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetDrag(Finite(d));
            })
        .def_property("damping",
            [](const RigidBodyProxy& r) -> float {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return 0.0f;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetDrag();
            },
            [](RigidBodyProxy& r, float d) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetDrag(Finite(d));
            })
        .def_property("gravity_scale",
            [](const RigidBodyProxy& r) -> float {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return 1.0f;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetGravityScale();
            },
            [](RigidBodyProxy& r, float s) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetGravityScale(Finite(s));
            })
        .def_property("use_gravity",
            [](const RigidBodyProxy& r) -> bool {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return false;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetUseGravity();
            },
            [](RigidBodyProxy& r, bool use) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetUseGravity(use);
            })
        .def_property("elasticity",
            [](const RigidBodyProxy& r) -> float {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return 0.0f;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetElasticity();
            },
            [](RigidBodyProxy& r, float e) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetElasticity(Finite(e));
            })
        .def_property("mass",
            [](const RigidBodyProxy& r) -> float {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return 1.0f;
                return r.registry->GetComponent<RigidBodyComponent>(r.entityId).GetMass();
            },
            [](RigidBodyProxy& r, float mass) {
                if (!r.registry->HasComponent<RigidBodyComponent>(r.entityId)) return;
                r.registry->GetComponent<RigidBodyComponent>(r.entityId).SetMass(Finite(mass));
            });

    // ========================================
    // Collider — proxy for ColliderComponent
    // ========================================
    py::class_<ColliderProxy>(m, "Collider")
        .def_property("is_trigger",
            [](const ColliderProxy& c) -> bool {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return false;
                return c.registry->GetComponent<ColliderComponent>(c.entityId).IsTrigger();
            },
            [](ColliderProxy& c, bool trigger) {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return;
                c.registry->GetComponent<ColliderComponent>(c.entityId).SetTrigger(trigger);
            })
        .def_property("layer",
            [](const ColliderProxy& c) -> int {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return 0;
                return static_cast<int>(c.registry->GetComponent<ColliderComponent>(c.entityId).GetLayer());
            },
            [](ColliderProxy& c, int layer) {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return;
                if (layer < 0) layer = 0;
                if (layer > 31) layer = 31;
                c.registry->GetComponent<ColliderComponent>(c.entityId).SetLayer(static_cast<uint8_t>(layer));
            })
        .def_property("layer_mask",
            [](const ColliderProxy& c) -> uint32_t {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return 0xFFFFFFFF;
                return c.registry->GetComponent<ColliderComponent>(c.entityId).GetLayerMask();
            },
            [](ColliderProxy& c, uint32_t mask) {
                if (!c.registry->HasComponent<ColliderComponent>(c.entityId)) return;
                c.registry->GetComponent<ColliderComponent>(c.entityId).SetLayerMask(mask);
            });

    // ========================================
    // Animator — proxy for AnimatorComponent
    // ========================================
    py::class_<AnimatorProxy>(m, "Animator")
        .def("play", [](AnimatorProxy& a, const std::string& clipName, bool loop) {
            if (!a.registry->HasComponent<AnimatorComponent>(a.entityId)) return;
            a.registry->GetComponent<AnimatorComponent>(a.entityId).Play(clipName, loop);
        }, py::arg("clip_name"), py::arg("loop") = true)
        .def("stop", [](AnimatorProxy& a) {
            if (!a.registry->HasComponent<AnimatorComponent>(a.entityId)) return;
            a.registry->GetComponent<AnimatorComponent>(a.entityId).Stop();
        })
        .def("has_animation", [](const AnimatorProxy& a, const std::string& clipName) -> bool {
            if (!a.registry->HasComponent<AnimatorComponent>(a.entityId)) return false;
            return a.registry->GetComponent<AnimatorComponent>(a.entityId).HasAnimation(clipName);
        })
        .def_property_readonly("is_playing", [](const AnimatorProxy& a) -> bool {
            if (!a.registry->HasComponent<AnimatorComponent>(a.entityId)) return false;
            return a.registry->GetComponent<AnimatorComponent>(a.entityId).IsPlaying();
        })
        .def("set_speed", [](AnimatorProxy& a, float speed) {
            if (!a.registry->HasComponent<AnimatorComponent>(a.entityId)) return;
            a.registry->GetComponent<AnimatorComponent>(a.entityId).SetSpeed(Finite(speed));
        });

    // ========================================
    // Input — read-only input state
    // ========================================
    py::class_<InputProxy>(m, "Input")
        .def("is_key_down", [](const InputProxy& ip, int key) -> bool {
            if (const PlayerInput* p = InputOf(ip)) return p->down & PlayerKeys::Bit(key, false);
            return ip.input && ip.input->IsKeyDown(key);
        })
        .def("is_key_pressed", [](const InputProxy& ip, int key) -> bool {
            if (const PlayerInput* p = InputOf(ip)) return p->pressed & PlayerKeys::Bit(key, false);
            return ip.input && ip.input->IsKeyPressed(key);
        })
        .def("is_key_released", [](const InputProxy& ip, int key) -> bool {
            if (const PlayerInput* p = InputOf(ip)) return p->released & PlayerKeys::Bit(key, false);
            return ip.input && ip.input->IsKeyReleased(key);
        })
        .def("is_mouse_down", [](const InputProxy& ip, int button) -> bool {
            if (const PlayerInput* p = InputOf(ip)) return p->down & PlayerKeys::Bit(button, true);
            return ip.input && ip.input->IsMouseButtonDown(button);
        })
        .def("is_mouse_pressed", [](const InputProxy& ip, int button) -> bool {
            if (const PlayerInput* p = InputOf(ip)) return p->pressed & PlayerKeys::Bit(button, true);
            return ip.input && ip.input->IsMouseButtonPressed(button);
        })
        // Where the player's mouse points in the world
        .def("get_aim", [](const InputProxy& ip) -> glm::vec2 {
            if (const PlayerInput* p = InputOf(ip)) return p->aim;
            return glm::vec2(0.0f);
        })
        .def("get_mouse_position", [](const InputProxy& ip) -> glm::vec2 {
            if (!ip.input) return glm::vec2(0.0f);
            double x, y;
            ip.input->GetMousePosition(x, y);
            return glm::vec2(static_cast<float>(x), static_cast<float>(y));
        });

    // ========================================
    // Sprite
    // ========================================
    py::class_<SpriteProxy>(m, "Sprite")
        .def_property("object_id",
            [](const SpriteProxy& p) { return p.registry->GetComponent<SpriteComponent2D>(p.entityId).objectId; },
            [](SpriteProxy& p, const std::string& id) { if (p.registry->HasComponent<SpriteComponent2D>(p.entityId)) SetSprite(p.entityId, id); })
        .def_property("frame",
            [](const SpriteProxy& p) { return p.registry->HasComponent<SpriteComponent2D>(p.entityId) ? p.registry->GetComponent<SpriteComponent2D>(p.entityId).frameIndex : 0; },
            [](SpriteProxy& p, int frame) { if (p.registry->HasComponent<SpriteComponent2D>(p.entityId)) p.registry->GetComponent<SpriteComponent2D>(p.entityId).frameIndex = frame; })
        .def_property("layer",
            [](const SpriteProxy& p) { return p.registry->HasComponent<SpriteComponent2D>(p.entityId) ? LayerName(p.registry->GetComponent<SpriteComponent2D>(p.entityId).layer) : std::string(); },
            [](SpriteProxy& p, const std::string& layer) { if (p.registry->HasComponent<SpriteComponent2D>(p.entityId)) p.registry->GetComponent<SpriteComponent2D>(p.entityId).layer = LayerFrom(layer); });

    // ========================================
    // Controller — how a player moves
    // ========================================
    py::class_<ControllerProxy>(m, "Controller")
        .def_property("type",
            [](const ControllerProxy& p) -> std::string {
                switch (p.registry->GetComponent<ControllerComponent>(p.entityId).type) {
                    case ControllerComponent::Type::TopDown: return "topdown";
                    case ControllerComponent::Type::None: return "none";
                    case ControllerComponent::Type::Car: return "car";
                    case ControllerComponent::Type::Spaceship: return "spaceship";
                    default: return "platformer";
                }
            },
            [](ControllerProxy& p, const std::string& type) {
                if (!p.registry->HasComponent<ControllerComponent>(p.entityId)) return;
                auto& c = p.registry->GetComponent<ControllerComponent>(p.entityId);
                if (type == "platformer") c.type = ControllerComponent::Type::Platformer;
                else if (type == "topdown") c.type = ControllerComponent::Type::TopDown;
                else if (type == "none") c.type = ControllerComponent::Type::None;
                else if (type == "car") c.type = ControllerComponent::Type::Car;
                else if (type == "spaceship") c.type = ControllerComponent::Type::Spaceship;
                else throw py::value_error("type must be platformer, topdown, car, spaceship or none");
            })
        .def_property("speed",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).speed; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).speed = Finite(v); })
        .def_property("jump",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).jump; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).jump = Finite(v); })
        .def_property("acceleration",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).acceleration; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).acceleration = Finite(v); })
        .def_property("damping",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).damping; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).damping = Finite(v); })
        .def_property("fall_gravity",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).fallGravity; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).fallGravity = Finite(v); })
        .def_property("max_fall_speed",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).maxFallSpeed; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).maxFallSpeed = Finite(v); })
        .def_property("air_control",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).airControl; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).airControl = Finite(v); })
        .def_property("coyote_time",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).coyoteTime; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).coyoteTime = Finite(v); })
        .def_property("ground_check_dist",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).groundCheckDist; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).groundCheckDist = Finite(v); })
        .def_property("turn_speed",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).turnSpeed; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).turnSpeed = Finite(v); })
        .def_property("grip",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).grip; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).grip = Finite(v); })
        .def_property("brake_force",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).brakeForce; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).brakeForce = Finite(v); })
        .def_property("reverse_factor",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).reverseFactor; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).reverseFactor = Finite(v); })
        .def_property("min_steer_speed",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).minSteerSpeed; },
            [](ControllerProxy& p, float v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).minSteerSpeed = Finite(v); })
        .def_property("freeze",
            [](const ControllerProxy& p) { return p.registry->GetComponent<ControllerComponent>(p.entityId).freeze; },
            [](ControllerProxy& p, bool v) { if (p.registry->HasComponent<ControllerComponent>(p.entityId)) p.registry->GetComponent<ControllerComponent>(p.entityId).freeze = v; })
        .def_property("ground_categories",
            [](const ControllerProxy& p) {
                py::list out;
                if (p.registry->HasComponent<ControllerComponent>(p.entityId)) {
                    for (const auto& s : p.registry->GetComponent<ControllerComponent>(p.entityId).groundCategories) out.append(s);
                }
                return out;
            },
            [](ControllerProxy& p, const std::vector<std::string>& cats) {
                if (!p.registry->HasComponent<ControllerComponent>(p.entityId)) return;
                p.registry->GetComponent<ControllerComponent>(p.entityId).groundCategories = cats;
            });

    // ========================================
    // RaycastHit
    // ========================================
    py::class_<RaycastHit>(m, "RaycastHit")
        .def_property_readonly("entity", [](const RaycastHit& h) { return Handle(h.entity); })
        .def_readonly("point", &RaycastHit::point)
        .def_readonly("normal", &RaycastHit::normal)
        .def_readonly("distance", &RaycastHit::distance);

    // ========================================
    // Raycast — proxy for a RaycastEntry on RaycastComponent
    // ========================================
    py::class_<RaycastProxy>(m, "Raycast")
        .def("cast", [](const RaycastProxy& p) -> py::object {
            return HitOrNone(CastProxy(p));
        })
        .def("is_colliding", [](const RaycastProxy& p) -> bool {
            return CastProxy(p).hit;
        })
        .def("get_collider", [](const RaycastProxy& p) -> py::object {
            const RaycastHit hit = CastProxy(p);
            return hit.hit ? py::cast(Handle(hit.entity)) : py::object(py::none());
        })
        .def("get_point", [](const RaycastProxy& p) -> glm::vec2 {
            const RaycastHit hit = CastProxy(p);
            return hit.hit ? hit.point : glm::vec2(0.0f);
        })
        .def("get_normal", [](const RaycastProxy& p) -> glm::vec2 {
            const RaycastHit hit = CastProxy(p);
            return hit.hit ? hit.normal : glm::vec2(0.0f);
        })
        .def("get_distance", [](const RaycastProxy& p) -> float {
            const RaycastHit hit = CastProxy(p);
            return hit.hit ? hit.distance : 0.0f;
        })
        .def("get_origin", [](const RaycastProxy& p) -> glm::vec2 {
            const RaycastEntry* entry = GetRaycastEntry(p);
            if (!entry) return glm::vec2(0.0f);
            glm::vec2 origin, dir;
            ComputeRaycastWorld(p, *entry, origin, dir);
            return origin;
        })
        .def("get_world_direction", [](const RaycastProxy& p) -> glm::vec2 {
            const RaycastEntry* entry = GetRaycastEntry(p);
            if (!entry) return glm::vec2(1.0f, 0.0f);
            glm::vec2 origin, dir;
            ComputeRaycastWorld(p, *entry, origin, dir);
            return dir;
        })
        .def_property("name",
            [](const RaycastProxy& p) -> std::string {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e ? e->name : "";
            },
            [](RaycastProxy& p, const std::string& v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->name = v;
            })
        .def_property("enabled",
            [](const RaycastProxy& p) -> bool {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e && e->enabled;
            },
            [](RaycastProxy& p, bool v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->enabled = v;
            })
        .def_property("offset",
            [](const RaycastProxy& p) -> glm::vec2 {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e ? e->offset : glm::vec2(0.0f);
            },
            [](RaycastProxy& p, const glm::vec2& v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->offset = Finite(v);
            })
        .def_property("direction",
            [](const RaycastProxy& p) -> glm::vec2 {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e ? e->direction : glm::vec2(1.0f, 0.0f);
            },
            [](RaycastProxy& p, const glm::vec2& v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->direction = Finite(v);
            })
        .def_property("length",
            [](const RaycastProxy& p) -> float {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e ? e->length : 0.0f;
            },
            [](RaycastProxy& p, float v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->length = std::max(0.0f, Finite(v));
            })
        .def_property("rotate_with_entity",
            [](const RaycastProxy& p) -> bool {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e && e->rotateWithEntity;
            },
            [](RaycastProxy& p, bool v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->rotateWithEntity = v;
            })
        .def_property("hit_triggers",
            [](const RaycastProxy& p) -> bool {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e && e->hitTriggers;
            },
            [](RaycastProxy& p, bool v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->hitTriggers = v;
            })
        .def_property("layer_mask",
            [](const RaycastProxy& p) -> uint32_t {
                const RaycastEntry* e = GetRaycastEntry(p);
                return e ? e->layerMask : 0xFFFFFFFFu;
            },
            [](RaycastProxy& p, uint32_t v) {
                if (RaycastEntry* e = GetRaycastEntry(p)) e->layerMask = v;
            })
        .def("__bool__", [](const RaycastProxy& p) -> bool {
            return GetRaycastEntry(p) != nullptr;
        })
        .def("__repr__", [](const RaycastProxy& p) -> std::string {
            const RaycastEntry* e = GetRaycastEntry(p);
            if (!e) return "Raycast(invalid)";
            return "Raycast('" + e->name + "', length=" + std::to_string(e->length) + ")";
        });

    // ========================================
    // Effector — 0ms client-predicted physics zone / surface effector
    // ========================================
    auto parseEffectorMode = [](const std::string& mode) -> EffectorComponent::Mode {
        if (mode == "bounce")  return EffectorComponent::Mode::Bounce;
        if (mode == "impulse") return EffectorComponent::Mode::Impulse;
        if (mode == "force")   return EffectorComponent::Mode::Force;
        if (mode == "radial")  return EffectorComponent::Mode::Radial;
        if (mode == "surface") return EffectorComponent::Mode::Surface;
        throw py::value_error("effector mode must be bounce, impulse, force, radial or surface");
    };

    py::class_<EffectorProxy>(m, "Effector")
        .def_property("enabled",
            [](const EffectorProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId)
                    && p.registry->GetComponent<EffectorComponent>(p.entityId).enabled;
            },
            [](EffectorProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId))
                    p.registry->GetComponent<EffectorComponent>(p.entityId).enabled = v;
            })
        .def_property("mode",
            [](const EffectorProxy& p) -> std::string {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId))
                    return "bounce";
                return EffectorComponent::ModeToString(p.registry->GetComponent<EffectorComponent>(p.entityId).mode);
            },
            [parseEffectorMode](EffectorProxy& p, const std::string& mode) {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId)) return;
                p.registry->GetComponent<EffectorComponent>(p.entityId).mode = parseEffectorMode(mode);
            })
        .def_property("direction",
            [](const EffectorProxy& p) -> glm::vec2 {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId))
                    return {0.0f, 1.0f};
                return p.registry->GetComponent<EffectorComponent>(p.entityId).direction;
            },
            [](EffectorProxy& p, const glm::vec2& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId))
                    p.registry->GetComponent<EffectorComponent>(p.entityId).direction = Finite(v);
            })
        .def_property("strength",
            [](const EffectorProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId))
                    return 0.0f;
                return p.registry->GetComponent<EffectorComponent>(p.entityId).strength;
            },
            [](EffectorProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId))
                    p.registry->GetComponent<EffectorComponent>(p.entityId).strength = Finite(v);
            })
        .def_property("preserve_perpendicular",
            [](const EffectorProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId)
                    && p.registry->GetComponent<EffectorComponent>(p.entityId).preservePerpendicular;
            },
            [](EffectorProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId))
                    p.registry->GetComponent<EffectorComponent>(p.entityId).preservePerpendicular = v;
            })
        .def_property("layer_mask",
            [](const EffectorProxy& p) -> uint32_t {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId))
                    return 0xFFFFFFFFu;
                return p.registry->GetComponent<EffectorComponent>(p.entityId).layerMask;
            },
            [](EffectorProxy& p, uint32_t v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId))
                    p.registry->GetComponent<EffectorComponent>(p.entityId).layerMask = v;
            })
        .def("__bool__", [](const EffectorProxy& p) -> bool {
            return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<EffectorComponent>(p.entityId);
        })
        .def("__repr__", [](const EffectorProxy& p) -> std::string {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<EffectorComponent>(p.entityId))
                return "Effector(invalid)";
            const auto& eff = p.registry->GetComponent<EffectorComponent>(p.entityId);
            return std::string("Effector(mode='") + EffectorComponent::ModeToString(eff.mode)
                 + "', strength=" + std::to_string(eff.strength)
                 + ", enabled=" + (eff.enabled ? "True" : "False") + ")";
        });

    // ========================================
    // Mover — 0ms tick-deterministic moving platform / orbiting obstacle
    // ========================================
    auto parseMoverMode = [](const std::string& mode) -> MoverComponent::Mode {
        if (mode == "pingpong") return MoverComponent::Mode::PingPong;
        if (mode == "linear")   return MoverComponent::Mode::Linear;
        if (mode == "orbit")    return MoverComponent::Mode::Orbit;
        throw py::value_error("mover mode must be pingpong, linear or orbit");
    };

    py::class_<MoverProxy>(m, "Mover")
        .def_property("enabled",
            [](const MoverProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId)
                    && p.registry->GetComponent<MoverComponent>(p.entityId).enabled;
            },
            [](MoverProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).enabled = v;
            })
        .def_property("mode",
            [](const MoverProxy& p) -> std::string {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return "pingpong";
                return MoverComponent::ModeToString(p.registry->GetComponent<MoverComponent>(p.entityId).mode);
            },
            [parseMoverMode](MoverProxy& p, const std::string& mode) {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId)) return;
                p.registry->GetComponent<MoverComponent>(p.entityId).mode = parseMoverMode(mode);
            })
        .def_property("anchor",
            [](const MoverProxy& p) -> glm::vec2 {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return {0.0f, 0.0f};
                return p.registry->GetComponent<MoverComponent>(p.entityId).anchor;
            },
            [](MoverProxy& p, const glm::vec2& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId)) {
                    auto& mv = p.registry->GetComponent<MoverComponent>(p.entityId);
                    mv.anchor = Finite(v);
                    mv.hasAnchor = true;
                }
            })
        .def_property("offset",
            [](const MoverProxy& p) -> glm::vec2 {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return {4.0f, 0.0f};
                return p.registry->GetComponent<MoverComponent>(p.entityId).offset;
            },
            [](MoverProxy& p, const glm::vec2& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).offset = Finite(v);
            })
        .def_property("speed",
            [](const MoverProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return 0.0f;
                return p.registry->GetComponent<MoverComponent>(p.entityId).speed;
            },
            [](MoverProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).speed = Finite(v);
            })
        .def_property("phase",
            [](const MoverProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return 0.0f;
                return p.registry->GetComponent<MoverComponent>(p.entityId).phase;
            },
            [](MoverProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).phase = Finite(v);
            })
        .def_property("spin_speed",
            [](const MoverProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                    return 0.0f;
                return p.registry->GetComponent<MoverComponent>(p.entityId).spinSpeed;
            },
            [](MoverProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).spinSpeed = Finite(v);
            })
        .def_property("carry_bodies",
            [](const MoverProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId)
                    && p.registry->GetComponent<MoverComponent>(p.entityId).carryBodies;
            },
            [](MoverProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId))
                    p.registry->GetComponent<MoverComponent>(p.entityId).carryBodies = v;
            })
        .def("__bool__", [](const MoverProxy& p) -> bool {
            return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<MoverComponent>(p.entityId);
        })
        .def("__repr__", [](const MoverProxy& p) -> std::string {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<MoverComponent>(p.entityId))
                return "Mover(invalid)";
            const auto& mv = p.registry->GetComponent<MoverComponent>(p.entityId);
            return std::string("Mover(mode='") + MoverComponent::ModeToString(mv.mode)
                 + "', speed=" + std::to_string(mv.speed)
                 + ", enabled=" + (mv.enabled ? "True" : "False") + ")";
        });

    // ========================================
    // Entity — handle to an engine entity
    // ========================================
    py::class_<EntityHandle>(m, "Entity")
        .def("get_name", [](const EntityHandle& e) -> std::string {
            if (!e.registry || !e.registry->IsAlive(e.entityId)) return "Invalid";
            return std::string(e.registry->GetName(e.entityId));
        })
        .def("get_id", [](const EntityHandle& e) -> uint64_t {
            return e.entityId;
        })
        .def("is_alive", [](const EntityHandle& e) -> bool {
            return e.registry && e.registry->IsAlive(e.entityId);
        })
        .def("get_category", [](const EntityHandle& e) -> std::string {
            if (!e.registry || !e.registry->IsAlive(e.entityId)) return "Unknown";
            return e.registry->GetCategoryName(e.entityId);
        })
        .def("get_transform", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<TransformComponent>(e.entityId))
                return py::none();
            return py::cast(TransformProxy{e.registry, e.entityId});
        })
        .def("get_rigidbody", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<RigidBodyComponent>(e.entityId))
                return py::none();
            return py::cast(RigidBodyProxy{e.registry, e.entityId});
        })
        .def("get_collider", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<ColliderComponent>(e.entityId))
                return py::none();
            return py::cast(ColliderProxy{e.registry, e.entityId});
        })
        .def("get_animator", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<AnimatorComponent>(e.entityId))
                return py::none();
            return py::cast(AnimatorProxy{e.registry, e.entityId});
        })
        .def("get_sprite", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<SpriteComponent2D>(e.entityId)) return py::none();
            return py::cast(SpriteProxy{e.registry, e.entityId});
        })
        .def("get_controller", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->HasComponent<ControllerComponent>(e.entityId)) return py::none();
            return py::cast(ControllerProxy{e.registry, e.entityId});
        })
        .def("get_effector", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<EffectorComponent>(e.entityId))
                return py::none();
            return py::cast(EffectorProxy{e.registry, e.entityId});
        })
        .def("add_effector", [parseEffectorMode](EntityHandle& e, const std::string& mode, const glm::vec2& direction,
                                                 float strength, bool preservePerpendicular, bool enabled, uint32_t layerMask) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add effector to an invalid entity");
            EffectorComponent eff;
            eff.mode = parseEffectorMode(mode);
            eff.direction = Finite(direction);
            eff.strength = Finite(strength);
            eff.preservePerpendicular = preservePerpendicular;
            eff.enabled = enabled;
            eff.layerMask = layerMask;
            e.registry->AddComponent<EffectorComponent>(e.entityId, eff);
            return py::cast(EffectorProxy{e.registry, e.entityId});
        }, py::arg("mode") = "bounce", py::arg("direction") = glm::vec2(0.0f, 1.0f),
           py::arg("strength") = 21.0f, py::arg("preserve_perpendicular") = true,
           py::arg("enabled") = true, py::arg("layer_mask") = 0xFFFFFFFFu)
        .def("remove_effector", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<EffectorComponent>(e.entityId))
                e.registry->RemoveComponent<EffectorComponent>(e.entityId);
        })
        .def("get_mover", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<MoverComponent>(e.entityId))
                return py::none();
            return py::cast(MoverProxy{e.registry, e.entityId});
        })
        .def("add_mover", [parseMoverMode](EntityHandle& e, const std::string& mode, const glm::vec2& offset,
                                           float speed, float phase, float spinSpeed, bool carryBodies, bool enabled) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add mover to an invalid entity");
            MoverComponent mv;
            mv.mode = parseMoverMode(mode);
            if (e.registry->HasComponent<TransformComponent>(e.entityId)) {
                const auto& tr = e.registry->GetComponent<TransformComponent>(e.entityId);
                mv.anchor = tr.position;
                mv.baseRotation = tr.rotation;
                mv.hasAnchor = true;
            }
            mv.offset = Finite(offset);
            mv.speed = Finite(speed);
            mv.phase = Finite(phase);
            mv.spinSpeed = Finite(spinSpeed);
            mv.carryBodies = carryBodies;
            mv.enabled = enabled;
            e.registry->AddComponent<MoverComponent>(e.entityId, mv);
            return py::cast(MoverProxy{e.registry, e.entityId});
        }, py::arg("mode") = "pingpong", py::arg("offset") = glm::vec2(4.0f, 0.0f),
           py::arg("speed") = 1.0f, py::arg("phase") = 0.0f, py::arg("spin_speed") = 0.0f,
           py::arg("carry_bodies") = true, py::arg("enabled") = true)
        .def("remove_mover", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<MoverComponent>(e.entityId))
                e.registry->RemoveComponent<MoverComponent>(e.entityId);
        })
        .def("get_audio_source", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<AudioSourceComponent>(e.entityId))
                return py::none();
            return py::cast(AudioSourceProxy{e.registry, e.entityId});
        })
        .def("add_audio_source", [](EntityHandle& e, const std::string& clip, const std::string& bus,
                                    float volume, float pitch, bool loop, bool playOnStart,
                                    bool spatial, float maxDistance) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add audio_source to an invalid entity");
            AudioSourceComponent src;
            src.clip = clip;
            src.bus = (bus == "music") ? "music" : "sfx";
            src.volume = std::clamp(Finite(volume), 0.0f, 2.0f);
            src.pitch = std::clamp(Finite(pitch), 0.25f, 4.0f);
            src.loop = loop;
            src.playOnStart = playOnStart;
            src.spatial = spatial;
            src.maxDistance = std::clamp(Finite(maxDistance), 1.0f, 200.0f);
            e.registry->AddComponent<AudioSourceComponent>(e.entityId, src);
            return py::cast(AudioSourceProxy{e.registry, e.entityId});
        }, py::arg("clip") = "", py::arg("bus") = "sfx", py::arg("volume") = 0.8f,
           py::arg("pitch") = 1.0f, py::arg("loop") = false, py::arg("play_on_start") = true,
           py::arg("spatial") = false, py::arg("max_distance") = 24.0f)
        .def("remove_audio_source", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<AudioSourceComponent>(e.entityId))
                e.registry->RemoveComponent<AudioSourceComponent>(e.entityId);
        })
        .def("get_particles", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<ParticleComponent>(e.entityId))
                return py::none();
            return py::cast(ParticleProxy{e.registry, e.entityId});
        })
        .def("add_particles", [](EntityHandle& e, float emitRate, int burstCount, const std::string& shape, bool additive, bool emitting) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add particles to an invalid entity");
            ParticleComponent pc;
            pc.emitRate = std::clamp(Finite(emitRate), 0.0f, 240.0f);
            pc.burstCount = std::clamp(burstCount, 1, 256);
            pc.shape = ParticleComponent::ShapeFromString(shape);
            pc.additive = additive;
            pc.emitting = emitting;
            e.registry->AddComponent<ParticleComponent>(e.entityId, pc);
            return py::cast(ParticleProxy{e.registry, e.entityId});
        }, py::arg("emit_rate") = 22.0f, py::arg("burst_count") = 16,
           py::arg("shape") = "circle", py::arg("additive") = true, py::arg("emitting") = true)
        .def("remove_particles", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<ParticleComponent>(e.entityId))
                e.registry->RemoveComponent<ParticleComponent>(e.entityId);
        })
        .def("burst_particles", [](const EntityHandle& e, int count, const py::object& player) {
            if (!s_NetControl || !e.registry || !e.registry->IsAlive(e.entityId)) return;
            glm::vec2 pos(0.0f);
            if (e.registry->HasComponent<TransformComponent>(e.entityId))
                pos = e.registry->GetComponent<TransformComponent>(e.entityId).GetWorldPosition();
            ParticleComponent pc;
            if (e.registry->HasComponent<ParticleComponent>(e.entityId))
                pc = e.registry->GetComponent<ParticleComponent>(e.entityId);
            ParticleBurstPacket pkt{};
            pkt.x = pos.x + pc.localOffset.x;
            pkt.y = pos.y + pc.localOffset.y;
            pkt.count = static_cast<uint16_t>(std::clamp(count > 0 ? count : pc.burstCount, 1, 256));
            pkt.shape = static_cast<uint8_t>(pc.shape);
            pkt.flags = pc.additive ? ParticleBurstPacket::kFlagAdditive : 0;
            pkt.speed = (pc.speedMin + pc.speedMax) * 0.5f;
            pkt.angleDeg = pc.angleDeg;
            pkt.spreadDeg = pc.spreadDeg;
            pkt.gravity = pc.gravity;
            pkt.sizeStart = pc.sizeStart;
            pkt.sizeEnd = pc.sizeEnd;
            pkt.lifetime = (pc.lifetimeMin + pc.lifetimeMax) * 0.5f;
            pkt.r0 = static_cast<uint8_t>(std::clamp(pc.colorStart.r, 0.0f, 1.0f) * 255.0f);
            pkt.g0 = static_cast<uint8_t>(std::clamp(pc.colorStart.g, 0.0f, 1.0f) * 255.0f);
            pkt.b0 = static_cast<uint8_t>(std::clamp(pc.colorStart.b, 0.0f, 1.0f) * 255.0f);
            pkt.a0 = static_cast<uint8_t>(std::clamp(pc.colorStart.a, 0.0f, 1.0f) * 255.0f);
            pkt.r1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.r, 0.0f, 1.0f) * 255.0f);
            pkt.g1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.g, 0.0f, 1.0f) * 255.0f);
            pkt.b1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.b, 0.0f, 1.0f) * 255.0f);
            pkt.a1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.a, 0.0f, 1.0f) * 255.0f);
            s_NetControl->EmitParticleBurst(pkt, IdOrZero(player));
        }, py::arg("count") = 0, py::arg("player") = py::none())
        .def("get_parallax", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<ParallaxComponent>(e.entityId))
                return py::none();
            return py::cast(ParallaxProxy{e.registry, e.entityId});
        })
        .def("add_parallax", [](EntityHandle& e, const glm::vec2& factor, bool repeatX, bool repeatY,
                                const glm::vec2& autoScroll, int sortOrder) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add parallax to an invalid entity");
            ParallaxComponent p;
            p.factor = glm::clamp(Finite(factor), glm::vec2(-4.0f), glm::vec2(4.0f));
            p.repeatX = repeatX;
            p.repeatY = repeatY;
            p.autoScroll = Finite(autoScroll);
            p.sortOrder = std::clamp(sortOrder, -1000, 1000);
            e.registry->AddComponent<ParallaxComponent>(e.entityId, p);
            return py::cast(ParallaxProxy{e.registry, e.entityId});
        }, py::arg("factor") = glm::vec2(0.5f, 0.25f), py::arg("repeat_x") = false,
           py::arg("repeat_y") = false, py::arg("auto_scroll") = glm::vec2(0.0f, 0.0f),
           py::arg("sort_order") = -10)
        .def("remove_parallax", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<ParallaxComponent>(e.entityId))
                e.registry->RemoveComponent<ParallaxComponent>(e.entityId);
        })
        .def("get_light", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<Light2DComponent>(e.entityId))
                return py::none();
            return py::cast(Light2DProxy{e.registry, e.entityId});
        })
        .def("add_light", [](EntityHandle& e, const py::object& color, float intensity, float radius,
                             float falloff, float outerAngle, float innerAngle, float flicker, float glow) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add light2d to an invalid entity");
            Light2DComponent l;
            if (!color.is_none()) {
                py::sequence seq = color.cast<py::sequence>();
                if (seq.size() < 3) throw py::value_error("color must be an (r, g, b) tuple in 0..1");
                l.color = {
                    std::clamp(Finite(seq[0].cast<float>()), 0.0f, 1.0f),
                    std::clamp(Finite(seq[1].cast<float>()), 0.0f, 1.0f),
                    std::clamp(Finite(seq[2].cast<float>()), 0.0f, 1.0f)
                };
            }
            l.intensity = std::clamp(Finite(intensity), 0.0f, 5.0f);
            l.radius = std::clamp(Finite(radius), 0.5f, 50.0f);
            l.falloff = std::clamp(Finite(falloff), 0.25f, 6.0f);
            l.outerAngleDeg = std::clamp(Finite(outerAngle), 1.0f, 360.0f);
            l.innerAngleDeg = std::clamp(Finite(innerAngle), 1.0f, l.outerAngleDeg);
            l.flicker = std::clamp(Finite(flicker), 0.0f, 0.6f);
            l.glow = std::clamp(Finite(glow), 0.0f, 1.0f);
            e.registry->AddComponent<Light2DComponent>(e.entityId, l);
            return py::cast(Light2DProxy{e.registry, e.entityId});
        }, py::arg("color") = py::none(), py::arg("intensity") = 1.4f, py::arg("radius") = 6.0f,
           py::arg("falloff") = 1.6f, py::arg("outer_angle") = 360.0f, py::arg("inner_angle") = 360.0f,
           py::arg("flicker") = 0.0f, py::arg("glow") = 0.22f)
        .def("remove_light", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<Light2DComponent>(e.entityId))
                e.registry->RemoveComponent<Light2DComponent>(e.entityId);
        })
        .def("get_tilemap", [](const EntityHandle& e) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<TilemapComponent>(e.entityId))
                return py::none();
            return py::cast(TilemapProxy{e.registry, e.entityId});
        })
        .def("add_tilemap", [](EntityHandle& e, const std::string& objectId, int width, int height,
                               float tileSize, bool generateColliders, const std::string& layer, int physicsLayer) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                throw std::runtime_error("cannot add tilemap to an invalid entity");
            TilemapComponent tm;
            tm.objectId = objectId;
            tm.width = std::clamp(width, 1, 256);
            tm.height = std::clamp(height, 1, 256);
            tm.tileSize = std::clamp(Finite(tileSize), 0.25f, 8.0f);
            tm.generateColliders = generateColliders;
            tm.layer = LayerFrom(layer);
            tm.physicsLayer = static_cast<uint8_t>(std::clamp(physicsLayer, 0, 31));
            tm.EnsureStorage();
            if (!objectId.empty() && s_Scene && s_Scene->GetAssets()) {
                try { tm.spriteSheet = s_Scene->GetAssets()->GetSpriteSheet(objectId); }
                catch (const std::out_of_range&) {}
            }
            e.registry->AddComponent<TilemapComponent>(e.entityId, tm);
            return py::cast(TilemapProxy{e.registry, e.entityId});
        }, py::arg("object_id") = "", py::arg("width") = 24, py::arg("height") = 12,
           py::arg("tile_size") = 1.0f, py::arg("generate_colliders") = true,
           py::arg("layer") = "Background", py::arg("physics_layer") = 1)
        .def("remove_tilemap", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId) && e.registry->HasComponent<TilemapComponent>(e.entityId))
                e.registry->RemoveComponent<TilemapComponent>(e.entityId);
        })
        .def("get_raycast", [](const EntityHandle& e, const py::object& nameOrRef) -> py::object {
            if (py::isinstance<RaycastProxy>(nameOrRef)) return nameOrRef;
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<RaycastComponent>(e.entityId))
                return py::none();
            const auto& comp = e.registry->GetComponent<RaycastComponent>(e.entityId);
            if (comp.raycasts.empty()) return py::none();
            if (nameOrRef.is_none()) return py::cast(RaycastProxy{e.registry, e.entityId, 0});
            const std::string want = nameOrRef.cast<std::string>();
            if (want.empty()) return py::cast(RaycastProxy{e.registry, e.entityId, 0});
            for (size_t i = 0; i < comp.raycasts.size(); ++i) {
                if (comp.raycasts[i].name == want) return py::cast(RaycastProxy{e.registry, e.entityId, i});
            }
            return py::none();
        }, py::arg("name") = "")
        .def("get_raycasts", [](const EntityHandle& e) -> py::list {
            py::list out;
            if (!e.registry || !e.registry->IsAlive(e.entityId) || !e.registry->HasComponent<RaycastComponent>(e.entityId))
                return out;
            const auto& comp = e.registry->GetComponent<RaycastComponent>(e.entityId);
            for (size_t i = 0; i < comp.raycasts.size(); ++i) {
                out.append(py::cast(RaycastProxy{e.registry, e.entityId, i}));
            }
            return out;
        })
        // Python object(s) attached to this entity
        .def("get_script", [](const EntityHandle& e, const std::string& className) -> py::object {
            if (!e.registry || !e.registry->IsAlive(e.entityId)) return py::none();
            return GetScriptInstance(CurrentScene().GetScriptEngine(), e.entityId, className);
        }, py::arg("class_name") = "")
        .def("get_scripts", [](const EntityHandle& e) -> py::list {
            if (!e.registry || !e.registry->IsAlive(e.entityId)) return py::list();
            return GetScriptInstances(CurrentScene().GetScriptEngine(), e.entityId);
        })
        // A player's input
        .def("get_input", [](const EntityHandle& e) { return InputProxy{nullptr, e.entityId}; })
        .def_property("position",
            [](const EntityHandle& e) -> glm::vec2 {
                if (!e.registry || !e.registry->HasComponent<TransformComponent>(e.entityId)) return glm::vec2(0.0f);
                return e.registry->GetComponent<TransformComponent>(e.entityId).GetWorldPosition();
            },
            [](EntityHandle& e, const glm::vec2& p) {
                if (!e.registry || !e.registry->HasComponent<TransformComponent>(e.entityId)) return;
                e.registry->GetComponent<TransformComponent>(e.entityId).position = Finite(p);
            })
        .def("__eq__", [](const EntityHandle& e, const py::object& other) {
            if (!py::isinstance<EntityHandle>(other)) return false;
            const EntityHandle o = other.cast<EntityHandle>();
            return o.registry == e.registry && o.entityId == e.entityId;
        })
        .def("__hash__", [](const EntityHandle& e) { return std::hash<EntityID>()(e.entityId); })
        .def("destroy", [](EntityHandle& e) {
            if (e.registry && e.registry->IsAlive(e.entityId)) {
                if (e.registry->GetCategory(e.entityId) == EntityCategory::Player)
                    throw std::runtime_error("players can't be destroyed; move them instead");
                e.registry->DestroyRecursive(e.entityId);
            }
        })
        .def("__repr__", [](const EntityHandle& e) -> std::string {
            if (!e.registry || !e.registry->IsAlive(e.entityId))
                return "Entity(invalid)";
            return "Entity('" + std::string(e.registry->GetName(e.entityId)) + "', id=" + std::to_string(e.entityId) + ")";
        });

    // ========================================
    // Key constants (GLFW key codes)
    // ========================================
    m.attr("KEY_W") = GLFW_KEY_W;
    m.attr("KEY_A") = GLFW_KEY_A;
    m.attr("KEY_S") = GLFW_KEY_S;
    m.attr("KEY_D") = GLFW_KEY_D;
    m.attr("KEY_Q") = GLFW_KEY_Q;
    m.attr("KEY_E") = GLFW_KEY_E;
    m.attr("KEY_R") = GLFW_KEY_R;
    m.attr("KEY_F") = GLFW_KEY_F;
    m.attr("KEY_SPACE") = GLFW_KEY_SPACE;
    m.attr("KEY_ESCAPE") = GLFW_KEY_ESCAPE;
    m.attr("KEY_ENTER") = GLFW_KEY_ENTER;
    m.attr("KEY_TAB") = GLFW_KEY_TAB;
    m.attr("KEY_SHIFT") = GLFW_KEY_LEFT_SHIFT;
    m.attr("KEY_CTRL") = GLFW_KEY_LEFT_CONTROL;
    m.attr("KEY_ALT") = GLFW_KEY_LEFT_ALT;
    m.attr("KEY_UP") = GLFW_KEY_UP;
    m.attr("KEY_DOWN") = GLFW_KEY_DOWN;
    m.attr("KEY_LEFT") = GLFW_KEY_LEFT;
    m.attr("KEY_RIGHT") = GLFW_KEY_RIGHT;
    m.attr("KEY_1") = GLFW_KEY_1;
    m.attr("KEY_2") = GLFW_KEY_2;
    m.attr("KEY_3") = GLFW_KEY_3;
    m.attr("KEY_4") = GLFW_KEY_4;
    m.attr("KEY_5") = GLFW_KEY_5;

    // Mouse buttons
    m.attr("MOUSE_LEFT") = GLFW_MOUSE_BUTTON_LEFT;
    m.attr("MOUSE_RIGHT") = GLFW_MOUSE_BUTTON_RIGHT;
    m.attr("MOUSE_MIDDLE") = GLFW_MOUSE_BUTTON_MIDDLE;

    // Type aliases for Unity-style Inspector-exposed asset fields (e.g. bullet_prefab: shawnty.Prefab = "bullet")
    py::object strType = py::module_::import("builtins").attr("str");
    m.attr("Prefab") = strType;
    m.attr("Scene") = strType;

    // Global Functions
    m.def("is_server", []() -> bool {
        if (s_NetService) {
            return s_NetService->GetMode() == NetworkMode::Server;
        }
        return false;
    });

    m.def("get_active_players", [](const EntityHandle& e) -> py::list {
        py::list result;
        if (s_NetControl && e.registry) {
            std::vector<EntityID> players = s_NetControl->GetActivePlayerEntities();
            for (EntityID id : players) {
                if (e.registry->IsAlive(id)) {
                    result.append(EntityHandle{e.registry, id});
                }
            }
        }
        return result;
    });

    m.def("change_scene", [](const std::string& scenePath) {
        std::error_code ec;
        const std::string path = ProjectPaths::Resolve(scenePath);
        if (path.find("..") != std::string::npos || !std::filesystem::is_regular_file(path, ec))
            throw py::value_error("there is no scene '" + scenePath + "'");
        if (g_ChangeSceneCallback) {
            g_ChangeSceneCallback(scenePath);
        }
    });

    // ========================================
    // Creating and finding entities
    // ========================================
    m.def("spawn", [](const std::string& prefab, const glm::vec2& position) {
        CheckRoomForEntity();
        DataDrivenScene& scene = CurrentScene();
        const std::string path = ProjectFile("prefabs", prefab, ".prefab");
        Finite(position);
        const EntityID id = SceneSerializer::InstantiatePrefab(path, &scene, scene.GetAssets(), position);
        if (id == 0) throw py::value_error("prefab '" + prefab + "' could not be loaded");
        return Handle(id);
    }, py::arg("prefab"), py::arg("position") = glm::vec2(0.0f));

    m.def("create_entity", [](const std::string& name, const glm::vec2& position, const glm::vec2& size, const std::string& sprite,
                              const std::string& category, const std::string& layer, const std::string& collider,
                              const std::string& body, bool gravity, const std::string& script, const std::string& scriptClass,
                              const py::dict& properties) {
        CheckRoomForEntity();
        DataDrivenScene& scene = CurrentScene();
        // Check everything first, so a mistake doesn't leave half an entity behind
        const EntityCategory cat = CategoryFrom(category);
        const Layer spriteLayer = LayerFrom(layer);
        if (!collider.empty() && collider != "solid" && collider != "trigger") throw py::value_error("collider must be solid or trigger");
        if (!body.empty() && body != "static" && body != "kinematic" && body != "dynamic") throw py::value_error("body must be static, kinematic or dynamic");
        if (!script.empty() && scriptClass.empty()) throw py::value_error("script needs script_class");
        ScriptComponent sc;
        if (!script.empty()) {
            ScriptEntry entry;
            entry.scriptPath = ProjectFile("scripts", script, ".py");
            entry.className = scriptClass;
            const py::object dumps = py::module_::import("json").attr("dumps");
            for (const auto& [key, value] : properties) entry.properties[py::str(key)] = dumps(value).cast<std::string>();
            sc.scripts.push_back(std::move(entry));
        }
        if (!sprite.empty()) {
            try { scene.GetAssets()->GetSpriteSheet(sprite); }
            catch (const std::out_of_range&) { throw py::value_error("there is no object called '" + sprite + "'"); }
        }
        TransformComponent t;
        t.position = Finite(position);
        t.size = Finite(size);

        auto& registry = scene.registry;
        const EntityID id = scene.CreateEntity(cat, name.substr(0, 60));
        registry.SetCategoryName(id, category);
        registry.AddComponent<TransformComponent>(id, t);
        SpriteComponent2D spriteComponent;
        spriteComponent.layer = spriteLayer;
        registry.AddComponent<SpriteComponent2D>(id, spriteComponent);
        if (!sprite.empty()) SetSprite(id, sprite);
        if (!collider.empty()) {
            ColliderComponent c(glm::vec2(0.0f), glm::vec2(1.0f), collider == "trigger");
            c.SetAutoBounds(true);
            registry.AddComponent<ColliderComponent>(id, c);
        }
        if (!body.empty()) {
            RigidBodyComponent rb;
            rb.SetType(body == "dynamic" ? BodyType::Dynamic : body == "kinematic" ? BodyType::Kinematic : BodyType::Static);
            rb.SetUseGravity(gravity);
            registry.AddComponent<RigidBodyComponent>(id, rb);
        }
        if (!script.empty()) registry.AddComponent<ScriptComponent>(id, sc);
        return Handle(id);
    }, py::arg("name"), py::arg("position") = glm::vec2(0.0f), py::arg("size") = glm::vec2(1.0f), py::arg("sprite") = "",
       py::arg("category") = "Environment", py::arg("layer") = "Foreground", py::arg("collider") = "", py::arg("body") = "",
       py::arg("gravity") = false, py::arg("script") = "", py::arg("script_class") = "", py::arg("properties") = py::dict());

    m.def("find_all", [](const py::object& name, const py::object& category) {
        const std::string wantName = name.is_none() ? "" : name.cast<std::string>();
        const std::string wantCategory = category.is_none() ? "" : category.cast<std::string>();
        py::list result;
        auto& registry = CurrentScene().registry;
        registry.ForEachAlive([&](EntityID e) {
            if (!registry.HasComponent<TransformComponent>(e)) return;
            if (!wantName.empty() && registry.GetName(e) != wantName) return;
            if (!wantCategory.empty() && registry.GetCategoryName(e) != wantCategory) return;
            result.append(Handle(e));
        });
        return result;
    }, py::arg("name") = py::none(), py::arg("category") = py::none());

    m.def("find", [](const std::string& name) -> py::object {
        EntityID found = 0;
        auto& registry = CurrentScene().registry;
        registry.ForEachAlive([&](EntityID e) {
            if (found == 0 && registry.GetName(e) == name && registry.HasComponent<TransformComponent>(e)) found = e;
        });
        return found ? py::cast(Handle(found)) : py::object(py::none());
    }, py::arg("name"));

    m.def("get_players", []() {
        py::list result;
        if (!s_NetControl) return result;
        auto& registry = CurrentScene().registry;
        for (const EntityID id : s_NetControl->GetActivePlayerEntities())
            if (registry.IsAlive(id)) result.append(Handle(id));
        return result;
    });

    // ========================================
    // Physics queries
    // ========================================
    m.def("raycast", [](const glm::vec2& origin, const glm::vec2& direction, float length, const py::object& ignore, bool triggers, uint32_t layerMask) {
        if (glm::length(Finite(direction)) < 1e-6f) throw py::value_error("the direction must not be zero");
        RaycastHit hit;
        CurrentScene().GetPhysics().Raycast(Finite(origin), direction, Finite(length), hit, layerMask, IdOrZero(ignore), triggers);
        return HitOrNone(hit);
    }, py::arg("origin"), py::arg("direction"), py::arg("length"), py::arg("ignore") = py::none(), py::arg("hit_triggers") = false, py::arg("layer_mask") = 0xFFFFFFFFu);

    m.def("box_cast", [](const glm::vec2& start, const glm::vec2& end, const glm::vec2& size, const py::object& ignore, bool triggers, uint32_t layerMask) {
        RaycastHit hit;
        CurrentScene().GetPhysics().BoxCast(Finite(start), Finite(end), Finite(size), hit, layerMask, IdOrZero(ignore), triggers);
        return HitOrNone(hit);
    }, py::arg("start"), py::arg("end"), py::arg("size"), py::arg("ignore") = py::none(), py::arg("hit_triggers") = false, py::arg("layer_mask") = 0xFFFFFFFFu);

    m.def("circle_cast", [](const glm::vec2& start, const glm::vec2& end, float radius, const py::object& ignore, bool triggers, uint32_t layerMask) {
        RaycastHit hit;
        CurrentScene().GetPhysics().CircleCast(Finite(start), Finite(end), Finite(radius), hit, layerMask, IdOrZero(ignore), triggers);
        return HitOrNone(hit);
    }, py::arg("start"), py::arg("end"), py::arg("radius"), py::arg("ignore") = py::none(), py::arg("hit_triggers") = false, py::arg("layer_mask") = 0xFFFFFFFFu);

    m.def("overlap_box", [](const glm::vec2& center, const glm::vec2& size) {
        Finite(center);
        Finite(size);
        py::list result;
        auto& registry = CurrentScene().registry;
        for (const EntityID e : registry.ViewPhysicsObjects()) {
            const auto b = registry.GetComponent<ColliderComponent>(e).GetBounds(registry.GetComponent<TransformComponent>(e));
            if (b.maxX > center.x - size.x / 2 && b.minX < center.x + size.x / 2 && b.maxY > center.y - size.y / 2 && b.minY < center.y + size.y / 2)
                result.append(Handle(e));
        }
        registry.ForEachAlive([&](EntityID e) {
            if (!registry.HasComponent<TilemapComponent>(e) || !registry.HasComponent<TransformComponent>(e)) return;
            const auto& tm = registry.GetComponent<TilemapComponent>(e);
            if (!tm.enabled || !tm.generateColliders) return;
            tm.RebuildMergedColliders();
            const glm::vec2 origin = registry.GetComponent<TransformComponent>(e).GetWorldPosition();
            for (const auto& rect : tm.mergedColliders) {
                const auto b = TilemapComponent::RectToWorldAABB(rect, origin);
                if (b.maxX > center.x - size.x / 2 && b.minX < center.x + size.x / 2 &&
                    b.maxY > center.y - size.y / 2 && b.minY < center.y + size.y / 2) {
                    result.append(Handle(e));
                    break;
                }
            }
        });
        return result;
    }, py::arg("center"), py::arg("size"));

    // ========================================
    // Time
    // ========================================
    m.def("time", []() { return CurrentScene().GetTime(); });
    m.def("after", [](double seconds, py::function callback) {
        return AddScriptTimer(CurrentScene().GetScriptEngine(), seconds, false, std::move(callback));
    }, py::arg("seconds"), py::arg("callback"));
    m.def("every", [](double seconds, py::function callback) {
        return AddScriptTimer(CurrentScene().GetScriptEngine(), seconds, true, std::move(callback));
    }, py::arg("seconds"), py::arg("callback"));
    m.def("cancel", [](uint64_t timer) { CancelScriptTimer(CurrentScene().GetScriptEngine(), timer); }, py::arg("timer"));

    // ========================================
    // Scriptable HUD (replicated over ENet to client UIText)
    // ========================================
    m.def("set_hud", [](const std::string& id, const std::string& text, float x, float y,
                        const py::object& color, float scale, const py::object& player) {
        if (id.empty()) throw py::value_error("hud id cannot be empty");
        float fx = Finite(x);
        float fy = Finite(y);
        float fscale = Finite(scale);
        float r = 1.0f, g = 1.0f, b = 1.0f;
        if (!color.is_none()) {
            py::sequence seq = color.cast<py::sequence>();
            if (seq.size() < 3) throw py::value_error("color must be an (r, g, b) tuple of 3 floats in 0..1");
            r = Finite(seq[0].cast<float>());
            g = Finite(seq[1].cast<float>());
            b = Finite(seq[2].cast<float>());
        }
        EntityID target = IdOrZero(player);
        if (s_NetControl) s_NetControl->SetHud(id, text, fx, fy, fscale, r, g, b, target);
    }, py::arg("id"), py::arg("text"), py::arg("x") = 24.0f, py::arg("y") = 24.0f,
       py::arg("color") = py::none(), py::arg("scale") = 1.0f, py::arg("player") = py::none());

    m.def("clear_hud", [](const std::string& id, const py::object& player) {
        if (id.empty()) throw py::value_error("hud id cannot be empty");
        EntityID target = IdOrZero(player);
        if (s_NetControl) s_NetControl->ClearHud(id, target);
    }, py::arg("id"), py::arg("player") = py::none());

    // ========================================
    // AudioSource component proxy & Audio playback API
    // ========================================
    py::class_<AudioSourceProxy>(m, "AudioSource")
        .def_property("clip",
            [](const AudioSourceProxy& p) -> std::string {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    return "";
                return p.registry->GetComponent<AudioSourceComponent>(p.entityId).clip;
            },
            [](AudioSourceProxy& p, const std::string& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).clip = v;
            })
        .def_property("bus",
            [](const AudioSourceProxy& p) -> std::string {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    return "sfx";
                return p.registry->GetComponent<AudioSourceComponent>(p.entityId).bus;
            },
            [](AudioSourceProxy& p, const std::string& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).bus = (v == "music") ? "music" : "sfx";
            })
        .def_property("volume",
            [](const AudioSourceProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    return 0.0f;
                return p.registry->GetComponent<AudioSourceComponent>(p.entityId).volume;
            },
            [](AudioSourceProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).volume = std::clamp(Finite(v), 0.0f, 2.0f);
            })
        .def_property("pitch",
            [](const AudioSourceProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    return 1.0f;
                return p.registry->GetComponent<AudioSourceComponent>(p.entityId).pitch;
            },
            [](AudioSourceProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).pitch = std::clamp(Finite(v), 0.25f, 4.0f);
            })
        .def_property("loop",
            [](const AudioSourceProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId)
                    && p.registry->GetComponent<AudioSourceComponent>(p.entityId).loop;
            },
            [](AudioSourceProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).loop = v;
            })
        .def_property("spatial",
            [](const AudioSourceProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId)
                    && p.registry->GetComponent<AudioSourceComponent>(p.entityId).spatial;
            },
            [](AudioSourceProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).spatial = v;
            })
        .def_property("max_distance",
            [](const AudioSourceProxy& p) -> float {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    return 24.0f;
                return p.registry->GetComponent<AudioSourceComponent>(p.entityId).maxDistance;
            },
            [](AudioSourceProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                    p.registry->GetComponent<AudioSourceComponent>(p.entityId).maxDistance = std::clamp(Finite(v), 1.0f, 200.0f);
            })
        .def("play", [](const AudioSourceProxy& p, const py::object& player) {
            if (!s_NetControl || !p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<AudioSourceComponent>(p.entityId))
                return;
            const auto& src = p.registry->GetComponent<AudioSourceComponent>(p.entityId);
            if (src.clip.empty()) return;
            glm::vec2 pos(0.0f);
            if (p.registry->HasComponent<TransformComponent>(p.entityId))
                pos = p.registry->GetComponent<TransformComponent>(p.entityId).GetWorldPosition();
            const AudioEventAction act = (src.bus == "music") ? AudioEventAction::PlayMusic : AudioEventAction::PlaySfx;
            s_NetControl->PlayAudioEvent(act, src.clip, src.volume, src.pitch, pos.x, pos.y,
                                         src.loop, src.spatial, src.maxDistance, IdOrZero(player));
        }, py::arg("player") = py::none());

    m.def("play_sound", [](const std::string& clip, float volume, float pitch,
                           const py::object& entity, const py::object& player, float maxDistance) {
        if (clip.empty()) throw py::value_error("audio clip name cannot be empty");
        float x = 0.0f, y = 0.0f;
        bool spatial = false;
        if (!entity.is_none()) {
            const EntityHandle h = entity.cast<EntityHandle>();
            if (h.registry && h.registry->IsAlive(h.entityId) && h.registry->HasComponent<TransformComponent>(h.entityId)) {
                const glm::vec2 pos = h.registry->GetComponent<TransformComponent>(h.entityId).GetWorldPosition();
                x = pos.x;
                y = pos.y;
                spatial = true;
            }
        }
        if (s_NetControl) {
            s_NetControl->PlayAudioEvent(AudioEventAction::PlaySfx, clip, Finite(volume), Finite(pitch),
                                         x, y, false, spatial, Finite(maxDistance), IdOrZero(player));
        }
    }, py::arg("clip"), py::arg("volume") = 1.0f, py::arg("pitch") = 1.0f,
       py::arg("entity") = py::none(), py::arg("player") = py::none(), py::arg("max_distance") = 24.0f);

    m.def("play_music", [](const std::string& clip, float volume, bool loop, const py::object& player) {
        if (clip.empty()) throw py::value_error("music clip name cannot be empty");
        if (s_NetControl) {
            s_NetControl->PlayAudioEvent(AudioEventAction::PlayMusic, clip, Finite(volume), 1.0f,
                                         0.0f, 0.0f, loop, false, 24.0f, IdOrZero(player));
        }
    }, py::arg("clip"), py::arg("volume") = 0.65f, py::arg("loop") = true, py::arg("player") = py::none());

    m.def("stop_music", [](const py::object& player) {
        if (s_NetControl) {
            s_NetControl->PlayAudioEvent(AudioEventAction::StopMusic, "", 0.0f, 1.0f,
                                         0.0f, 0.0f, false, false, 24.0f, IdOrZero(player));
        }
    }, py::arg("player") = py::none());

    // ========================================
    // ParticleEmitter proxy & shawnty.emit_particles()
    // ========================================
    auto parseRgbaTuple = [](const py::object& obj, const glm::vec4& fallback) -> glm::vec4 {
        if (obj.is_none()) return fallback;
        py::sequence seq = obj.cast<py::sequence>();
        if (seq.size() < 3) throw py::value_error("color must be an (r, g, b) or (r, g, b, a) tuple in 0..1");
        float r = std::clamp(Finite(seq[0].cast<float>()), 0.0f, 1.0f);
        float g = std::clamp(Finite(seq[1].cast<float>()), 0.0f, 1.0f);
        float b = std::clamp(Finite(seq[2].cast<float>()), 0.0f, 1.0f);
        float a = seq.size() >= 4 ? std::clamp(Finite(seq[3].cast<float>()), 0.0f, 1.0f) : fallback.a;
        return {r, g, b, a};
    };

    py::class_<ParticleProxy>(m, "ParticleEmitter")
        .def_property("enabled",
            [](const ParticleProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId)
                    && p.registry->GetComponent<ParticleComponent>(p.entityId).enabled;
            },
            [](ParticleProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).enabled = v;
            })
        .def_property("emitting",
            [](const ParticleProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId)
                    && p.registry->GetComponent<ParticleComponent>(p.entityId).emitting;
            },
            [](ParticleProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).emitting = v;
            })
        .def_property("emit_rate",
            [](const ParticleProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    ? p.registry->GetComponent<ParticleComponent>(p.entityId).emitRate : 0.0f;
            },
            [](ParticleProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).emitRate = std::clamp(Finite(v), 0.0f, 240.0f);
            })
        .def_property("burst_count",
            [](const ParticleProxy& p) -> int {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    ? p.registry->GetComponent<ParticleComponent>(p.entityId).burstCount : 0;
            },
            [](ParticleProxy& p, int v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).burstCount = std::clamp(v, 1, 256);
            })
        .def_property("gravity",
            [](const ParticleProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    ? p.registry->GetComponent<ParticleComponent>(p.entityId).gravity : 0.0f;
            },
            [](ParticleProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).gravity = std::clamp(Finite(v), -60.0f, 60.0f);
            })
        .def_property("angle",
            [](const ParticleProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    ? p.registry->GetComponent<ParticleComponent>(p.entityId).angleDeg : 90.0f;
            },
            [](ParticleProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).angleDeg = Finite(v);
            })
        .def_property("spread",
            [](const ParticleProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    ? p.registry->GetComponent<ParticleComponent>(p.entityId).spreadDeg : 60.0f;
            },
            [](ParticleProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).spreadDeg = std::clamp(Finite(v), 0.0f, 360.0f);
            })
        .def_property("shape",
            [](const ParticleProxy& p) -> std::string {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<ParticleComponent>(p.entityId))
                    return "circle";
                return ParticleComponent::ShapeToString(p.registry->GetComponent<ParticleComponent>(p.entityId).shape);
            },
            [](ParticleProxy& p, const std::string& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).shape = ParticleComponent::ShapeFromString(v);
            })
        .def_property("additive",
            [](const ParticleProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId)
                    && p.registry->GetComponent<ParticleComponent>(p.entityId).additive;
            },
            [](ParticleProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParticleComponent>(p.entityId))
                    p.registry->GetComponent<ParticleComponent>(p.entityId).additive = v;
            })
        .def("burst", [](const ParticleProxy& p, int count, const py::object& player) {
            if (!s_NetControl || !p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<ParticleComponent>(p.entityId))
                return;
            const auto& pc = p.registry->GetComponent<ParticleComponent>(p.entityId);
            glm::vec2 pos(0.0f);
            if (p.registry->HasComponent<TransformComponent>(p.entityId))
                pos = p.registry->GetComponent<TransformComponent>(p.entityId).GetWorldPosition();
            ParticleBurstPacket pkt{};
            pkt.x = pos.x + pc.localOffset.x;
            pkt.y = pos.y + pc.localOffset.y;
            pkt.count = static_cast<uint16_t>(std::clamp(count > 0 ? count : pc.burstCount, 1, 256));
            pkt.shape = static_cast<uint8_t>(pc.shape);
            pkt.flags = pc.additive ? ParticleBurstPacket::kFlagAdditive : 0;
            pkt.speed = (pc.speedMin + pc.speedMax) * 0.5f;
            pkt.angleDeg = pc.angleDeg;
            pkt.spreadDeg = pc.spreadDeg;
            pkt.gravity = pc.gravity;
            pkt.sizeStart = pc.sizeStart;
            pkt.sizeEnd = pc.sizeEnd;
            pkt.lifetime = (pc.lifetimeMin + pc.lifetimeMax) * 0.5f;
            pkt.r0 = static_cast<uint8_t>(std::clamp(pc.colorStart.r, 0.0f, 1.0f) * 255.0f);
            pkt.g0 = static_cast<uint8_t>(std::clamp(pc.colorStart.g, 0.0f, 1.0f) * 255.0f);
            pkt.b0 = static_cast<uint8_t>(std::clamp(pc.colorStart.b, 0.0f, 1.0f) * 255.0f);
            pkt.a0 = static_cast<uint8_t>(std::clamp(pc.colorStart.a, 0.0f, 1.0f) * 255.0f);
            pkt.r1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.r, 0.0f, 1.0f) * 255.0f);
            pkt.g1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.g, 0.0f, 1.0f) * 255.0f);
            pkt.b1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.b, 0.0f, 1.0f) * 255.0f);
            pkt.a1 = static_cast<uint8_t>(std::clamp(pc.colorEnd.a, 0.0f, 1.0f) * 255.0f);
            s_NetControl->EmitParticleBurst(pkt, IdOrZero(player));
        }, py::arg("count") = 0, py::arg("player") = py::none());

    m.def("emit_particles", [parseRgbaTuple](const glm::vec2& position,
                                             int count,
                                             const py::object& color,
                                             const py::object& colorEnd,
                                             float speed,
                                             float spread,
                                             float angle,
                                             float gravity,
                                             float size,
                                             float sizeEnd,
                                             float lifetime,
                                             const std::string& shape,
                                             bool additive,
                                             const py::object& player) {
        if (!s_NetControl) return;
        const glm::vec2 pos = Finite(position);
        const glm::vec4 c0 = parseRgbaTuple(color, {1.0f, 0.85f, 0.3f, 1.0f});
        const glm::vec4 c1 = parseRgbaTuple(colorEnd, {c0.r, c0.g * 0.45f, c0.b * 0.25f, 0.0f});
        ParticleBurstPacket pkt{};
        pkt.x = pos.x;
        pkt.y = pos.y;
        pkt.count = static_cast<uint16_t>(std::clamp(count, 1, 256));
        pkt.shape = static_cast<uint8_t>(ParticleComponent::ShapeFromString(shape));
        pkt.flags = additive ? ParticleBurstPacket::kFlagAdditive : 0;
        pkt.speed = Finite(speed);
        pkt.angleDeg = Finite(angle);
        pkt.spreadDeg = Finite(spread);
        pkt.gravity = Finite(gravity);
        pkt.sizeStart = Finite(size);
        pkt.sizeEnd = Finite(sizeEnd);
        pkt.lifetime = Finite(lifetime);
        pkt.r0 = static_cast<uint8_t>(c0.r * 255.0f);
        pkt.g0 = static_cast<uint8_t>(c0.g * 255.0f);
        pkt.b0 = static_cast<uint8_t>(c0.b * 255.0f);
        pkt.a0 = static_cast<uint8_t>(c0.a * 255.0f);
        pkt.r1 = static_cast<uint8_t>(c1.r * 255.0f);
        pkt.g1 = static_cast<uint8_t>(c1.g * 255.0f);
        pkt.b1 = static_cast<uint8_t>(c1.b * 255.0f);
        pkt.a1 = static_cast<uint8_t>(c1.a * 255.0f);
        s_NetControl->EmitParticleBurst(pkt, IdOrZero(player));
    }, py::arg("position"), py::arg("count") = 16,
       py::arg("color") = py::none(), py::arg("color_end") = py::none(),
       py::arg("speed") = 4.0f, py::arg("spread") = 360.0f, py::arg("angle") = 90.0f,
       py::arg("gravity") = -6.0f, py::arg("size") = 0.22f, py::arg("size_end") = 0.03f,
       py::arg("lifetime") = 0.45f, py::arg("shape") = "circle", py::arg("additive") = true,
       py::arg("player") = py::none());

    // ========================================
    // Camera Effects (shake, zoom, focus, bounds)
    // ========================================
    m.def("camera_shake", [](float intensity, float duration, float frequency, const py::object& player) {
        if (!s_NetControl) return;
        CameraEffectPacket pkt{};
        pkt.action = static_cast<uint8_t>(CameraEffectAction::Shake);
        pkt.p0 = std::clamp(Finite(intensity), 0.0f, 5.0f);
        pkt.p1 = std::clamp(Finite(duration), 0.02f, 5.0f);
        pkt.p2 = std::clamp(Finite(frequency), 4.0f, 80.0f);
        s_NetControl->SendCameraEffect(pkt, IdOrZero(player));
    }, py::arg("intensity") = 0.45f, py::arg("duration") = 0.25f,
       py::arg("frequency") = 28.0f, py::arg("player") = py::none());

    m.def("set_camera_zoom", [](float scale, float smoothness, const py::object& player) {
        if (!s_NetControl) return;
        CameraEffectPacket pkt{};
        pkt.action = static_cast<uint8_t>(CameraEffectAction::SetZoom);
        pkt.p0 = std::clamp(Finite(scale), 0.2f, 10.0f);
        pkt.p1 = std::clamp(Finite(smoothness), 0.0f, 40.0f);
        s_NetControl->SendCameraEffect(pkt, IdOrZero(player));
    }, py::arg("scale"), py::arg("smoothness") = 6.0f, py::arg("player") = py::none());

    m.def("set_camera_position", [](const glm::vec2& position, float duration, const py::object& player) {
        if (!s_NetControl) return;
        const glm::vec2 pos = Finite(position);
        CameraEffectPacket pkt{};
        pkt.action = static_cast<uint8_t>(CameraEffectAction::SetPosition);
        pkt.p0 = pos.x;
        pkt.p1 = pos.y;
        pkt.p2 = std::clamp(Finite(duration), 0.0f, 60.0f);
        s_NetControl->SendCameraEffect(pkt, IdOrZero(player));
    }, py::arg("position"), py::arg("duration") = 0.0f, py::arg("player") = py::none());

    m.def("set_camera_bounds", [](const glm::vec2& minPos, const glm::vec2& maxPos, bool enabled, const py::object& player) {
        if (!s_NetControl) return;
        glm::vec2 mn = Finite(minPos);
        glm::vec2 mx = Finite(maxPos);
        if (mn.x > mx.x) std::swap(mn.x, mx.x);
        if (mn.y > mx.y) std::swap(mn.y, mx.y);
        CameraEffectPacket pkt{};
        pkt.action = static_cast<uint8_t>(CameraEffectAction::SetBounds);
        pkt.flags = enabled ? CameraEffectPacket::kFlagEnabled : 0;
        pkt.p0 = mn.x;
        pkt.p1 = mn.y;
        pkt.p2 = mx.x;
        pkt.p3 = mx.y;
        s_NetControl->SendCameraEffect(pkt, IdOrZero(player));
    }, py::arg("min_pos"), py::arg("max_pos"), py::arg("enabled") = true, py::arg("player") = py::none());

    m.def("reset_camera", [](const py::object& player) {
        if (!s_NetControl) return;
        CameraEffectPacket pkt{};
        pkt.action = static_cast<uint8_t>(CameraEffectAction::Reset);
        s_NetControl->SendCameraEffect(pkt, IdOrZero(player));
    }, py::arg("player") = py::none());

    // ========================================
    // Netcode helpers: ping, lag-compensated catch-up, 0ms predicted cosmetic shots
    // ========================================
    m.def("get_ping", [](const py::object& player) -> int {
        if (!s_NetControl) return 0;
        return s_NetControl->GetPlayerPingMs(IdOrZero(player));
    }, py::arg("player"));

    m.def("lag_compensate", [](const py::object& projectile, const py::object& owner, float maxMs) -> float {
        if (!s_NetControl) return 0.0f;
        const EntityID projId = IdOrZero(projectile);
        const EntityID ownerId = IdOrZero(owner);
        if (projId == 0 || ownerId == 0) return 0.0f;
        auto& scene = CurrentScene();
        if (!scene.registry.IsAlive(projId) ||
            !scene.registry.HasComponent<TransformComponent>(projId) ||
            !scene.registry.HasComponent<RigidBodyComponent>(projId)) {
            return 0.0f;
        }
        const int pingMs = s_NetControl->GetPlayerPingMs(ownerId);
        // Ignore ENet's unsettled 500ms initial RTT default
        if (pingMs <= 0 || pingMs >= 495) return 0.0f;
        const float clampedMax = std::clamp(Finite(maxMs), 0.0f, 150.0f);
        const float catchupSec = std::min(clampedMax, static_cast<float>(pingMs) * 0.5f) / 1000.0f;
        if (catchupSec <= 0.001f) return 0.0f;

        auto& tr = scene.registry.GetComponent<TransformComponent>(projId);
        const glm::vec2 vel = scene.registry.GetComponent<RigidBodyComponent>(projId).GetVelocity();
        const glm::vec2 delta = vel * catchupSec;
        const float dist = glm::length(delta);
        if (dist <= 1e-4f) return 0.0f;

        const glm::vec2 dir = delta / dist;
        RaycastHit hit;
        glm::vec2 target = tr.position + delta;
        if (scene.GetPhysics().Raycast(tr.position, dir, dist, hit, 0xFFFFFFFFu, ownerId, false) && hit.entity != projId) {
            const float safeDist = std::max(0.0f, hit.distance - 0.1f);
            target = tr.position + dir * safeDist;
        }
        tr.position = target;
        tr.localPosition = target;
        return catchupSec;
    }, py::arg("projectile"), py::arg("owner"), py::arg("max_ms") = 120.0f);

    m.def("set_predicted_shot", [](const py::object& player, int key, const std::string& sprite,
                                   float speed, float size, float lifetime, float cooldown,
                                   bool isMouse, bool enabled) {
        if (!s_NetControl) return;
        PredictedShotConfigPacket pkt{};
        pkt.inputKey = key;
        pkt.flags = (enabled ? PredictedShotConfigPacket::kFlagEnabled : 0) |
                    (isMouse ? PredictedShotConfigPacket::kFlagIsMouse : 0);
        std::strncpy(pkt.sprite, sprite.c_str(), sizeof(pkt.sprite) - 1);
        pkt.speed = Finite(speed);
        pkt.size = Finite(size);
        pkt.lifetime = Finite(lifetime);
        pkt.cooldown = Finite(cooldown);
        s_NetControl->SendPredictedShotConfig(pkt, IdOrZero(player));
    }, py::arg("player"), py::arg("key"), py::arg("sprite"),
       py::arg("speed") = 14.0f, py::arg("size") = 0.6f, py::arg("lifetime") = 0.18f,
       py::arg("cooldown") = 0.25f, py::arg("is_mouse") = true, py::arg("enabled") = true);

    m.def("set_ui_active", [](const std::string& target, bool active, const py::object& player) {
        if (!s_NetControl) return;
        s_NetControl->SendUIUpdate(UIUpdateAction::SetActive, target, active, "", IdOrZero(player));
    }, py::arg("target"), py::arg("active"), py::arg("player") = py::none());

    m.def("set_ui_text", [](const std::string& target, const std::string& text, const py::object& player) {
        if (!s_NetControl) return;
        s_NetControl->SendUIUpdate(UIUpdateAction::SetText, target, true, text, IdOrZero(player));
    }, py::arg("target"), py::arg("text"), py::arg("player") = py::none());

    // ========================================
    // Parallax & 2D Lighting (Light2D + Ambient)
    // ========================================
    py::class_<ParallaxProxy>(m, "Parallax")
        .def_property("enabled",
            [](const ParallaxProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId)
                    && p.registry->GetComponent<ParallaxComponent>(p.entityId).enabled;
            },
            [](ParallaxProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).enabled = v;
            })
        .def_property("factor",
            [](const ParallaxProxy& p) -> glm::vec2 {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    ? p.registry->GetComponent<ParallaxComponent>(p.entityId).factor : glm::vec2(1.0f);
            },
            [](ParallaxProxy& p, const glm::vec2& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).factor = glm::clamp(Finite(v), glm::vec2(-4.0f), glm::vec2(4.0f));
            })
        .def_property("repeat_x",
            [](const ParallaxProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId)
                    && p.registry->GetComponent<ParallaxComponent>(p.entityId).repeatX;
            },
            [](ParallaxProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).repeatX = v;
            })
        .def_property("repeat_y",
            [](const ParallaxProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId)
                    && p.registry->GetComponent<ParallaxComponent>(p.entityId).repeatY;
            },
            [](ParallaxProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).repeatY = v;
            })
        .def_property("auto_scroll",
            [](const ParallaxProxy& p) -> glm::vec2 {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    ? p.registry->GetComponent<ParallaxComponent>(p.entityId).autoScroll : glm::vec2(0.0f);
            },
            [](ParallaxProxy& p, const glm::vec2& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).autoScroll = Finite(v);
            })
        .def_property("sort_order",
            [](const ParallaxProxy& p) -> int {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    ? p.registry->GetComponent<ParallaxComponent>(p.entityId).sortOrder : 0;
            },
            [](ParallaxProxy& p, int v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<ParallaxComponent>(p.entityId))
                    p.registry->GetComponent<ParallaxComponent>(p.entityId).sortOrder = std::clamp(v, -1000, 1000);
            });

    py::class_<Light2DProxy>(m, "Light2D")
        .def_property("enabled",
            [](const Light2DProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId)
                    && p.registry->GetComponent<Light2DComponent>(p.entityId).enabled;
            },
            [](Light2DProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).enabled = v;
            })
        .def_property("color",
            [](const Light2DProxy& p) -> py::tuple {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<Light2DComponent>(p.entityId))
                    return py::make_tuple(1.0f, 1.0f, 1.0f);
                const auto& c = p.registry->GetComponent<Light2DComponent>(p.entityId).color;
                return py::make_tuple(c.r, c.g, c.b);
            },
            [](Light2DProxy& p, const py::sequence& seq) {
                if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<Light2DComponent>(p.entityId)) return;
                if (seq.size() < 3) throw py::value_error("color must be an (r, g, b) tuple in 0..1");
                p.registry->GetComponent<Light2DComponent>(p.entityId).color = {
                    std::clamp(Finite(seq[0].cast<float>()), 0.0f, 1.0f),
                    std::clamp(Finite(seq[1].cast<float>()), 0.0f, 1.0f),
                    std::clamp(Finite(seq[2].cast<float>()), 0.0f, 1.0f)
                };
            })
        .def_property("intensity",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).intensity : 0.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).intensity = std::clamp(Finite(v), 0.0f, 5.0f);
            })
        .def_property("radius",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).radius : 0.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).radius = std::clamp(Finite(v), 0.5f, 50.0f);
            })
        .def_property("falloff",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).falloff : 1.6f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).falloff = std::clamp(Finite(v), 0.25f, 6.0f);
            })
        .def_property("inner_angle",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).innerAngleDeg : 360.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId)) {
                    auto& l = p.registry->GetComponent<Light2DComponent>(p.entityId);
                    l.innerAngleDeg = std::clamp(Finite(v), 1.0f, l.outerAngleDeg);
                }
            })
        .def_property("outer_angle",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).outerAngleDeg : 360.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId)) {
                    auto& l = p.registry->GetComponent<Light2DComponent>(p.entityId);
                    l.outerAngleDeg = std::clamp(Finite(v), 1.0f, 360.0f);
                    if (l.innerAngleDeg > l.outerAngleDeg) l.innerAngleDeg = l.outerAngleDeg;
                }
            })
        .def_property("flicker",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).flicker : 0.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).flicker = std::clamp(Finite(v), 0.0f, 0.6f);
            })
        .def_property("glow",
            [](const Light2DProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    ? p.registry->GetComponent<Light2DComponent>(p.entityId).glow : 0.0f;
            },
            [](Light2DProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<Light2DComponent>(p.entityId))
                    p.registry->GetComponent<Light2DComponent>(p.entityId).glow = std::clamp(Finite(v), 0.0f, 1.0f);
            });

    m.def("set_ambient_light", [](const py::object& color, float intensity, bool enabled, const py::object& player) {
        glm::vec3 c(0.28f, 0.32f, 0.44f);
        if (!color.is_none()) {
            py::sequence seq = color.cast<py::sequence>();
            if (seq.size() < 3) throw py::value_error("color must be an (r, g, b) tuple in 0..1");
            c = {
                std::clamp(Finite(seq[0].cast<float>()), 0.0f, 1.0f),
                std::clamp(Finite(seq[1].cast<float>()), 0.0f, 1.0f),
                std::clamp(Finite(seq[2].cast<float>()), 0.0f, 1.0f)
            };
        }
        const float clampedInt = std::clamp(Finite(intensity), 0.0f, 1.0f);
        const EntityID targetId = IdOrZero(player);
        if (targetId == 0 && s_Scene) {
            LightingConfig lcfg;
            lcfg.enabled = enabled;
            lcfg.ambientColor = c;
            lcfg.ambientIntensity = clampedInt;
            s_Scene->SetLightingConfig(lcfg);
        }
        if (s_NetControl) {
            s_NetControl->SendLightingUpdate(enabled, c.r, c.g, c.b, clampedInt, targetId);
        }
    }, py::arg("color") = py::none(), py::arg("intensity") = 0.4f,
       py::arg("enabled") = true, py::arg("player") = py::none());

    // ========================================
    // 2D Tilemap with Auto-Merged Colliders
    // ========================================
    py::class_<TilemapProxy>(m, "Tilemap")
        .def_property("enabled",
            [](const TilemapProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)
                    && p.registry->GetComponent<TilemapComponent>(p.entityId).enabled;
            },
            [](TilemapProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)) {
                    auto& tm = p.registry->GetComponent<TilemapComponent>(p.entityId);
                    tm.enabled = v;
                    tm.collidersDirty = true;
                }
            })
        .def_property("object_id",
            [](const TilemapProxy& p) -> std::string {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                    ? p.registry->GetComponent<TilemapComponent>(p.entityId).objectId : std::string("");
            },
            [](TilemapProxy& p, const std::string& v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)) {
                    auto& tm = p.registry->GetComponent<TilemapComponent>(p.entityId);
                    tm.objectId = v;
                    tm.spriteSheet = nullptr;
                    if (!v.empty() && s_Scene && s_Scene->GetAssets()) {
                        try { tm.spriteSheet = s_Scene->GetAssets()->GetSpriteSheet(v); }
                        catch (const std::out_of_range&) {}
                    }
                }
            })
        .def_property("tile_size",
            [](const TilemapProxy& p) -> float {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                    ? p.registry->GetComponent<TilemapComponent>(p.entityId).tileSize : 1.0f;
            },
            [](TilemapProxy& p, float v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)) {
                    auto& tm = p.registry->GetComponent<TilemapComponent>(p.entityId);
                    tm.tileSize = std::clamp(Finite(v), 0.25f, 8.0f);
                    tm.collidersDirty = true;
                }
            })
        .def_property_readonly("width", [](const TilemapProxy& p) -> int {
            return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                ? p.registry->GetComponent<TilemapComponent>(p.entityId).width : 0;
        })
        .def_property_readonly("height", [](const TilemapProxy& p) -> int {
            return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                ? p.registry->GetComponent<TilemapComponent>(p.entityId).height : 0;
        })
        .def_property("generate_colliders",
            [](const TilemapProxy& p) -> bool {
                return p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)
                    && p.registry->GetComponent<TilemapComponent>(p.entityId).generateColliders;
            },
            [](TilemapProxy& p, bool v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId)) {
                    auto& tm = p.registry->GetComponent<TilemapComponent>(p.entityId);
                    tm.generateColliders = v;
                    tm.collidersDirty = true;
                }
            })
        .def_property("physics_layer",
            [](const TilemapProxy& p) -> int {
                return (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                    ? static_cast<int>(p.registry->GetComponent<TilemapComponent>(p.entityId).physicsLayer) : 1;
            },
            [](TilemapProxy& p, int v) {
                if (p.registry && p.registry->IsAlive(p.entityId) && p.registry->HasComponent<TilemapComponent>(p.entityId))
                    p.registry->GetComponent<TilemapComponent>(p.entityId).physicsLayer = static_cast<uint8_t>(std::clamp(v, 0, 31));
            })
        .def_property_readonly("merged_collider_count", [](const TilemapProxy& p) -> int {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId)) return 0;
            const auto& tm = p.registry->GetComponent<TilemapComponent>(p.entityId);
            tm.RebuildMergedColliders();
            return static_cast<int>(tm.mergedColliders.size());
        })
        .def("get_tile", [](const TilemapProxy& p, int col, int row) -> int {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId)) return -1;
            return p.registry->GetComponent<TilemapComponent>(p.entityId).GetTile(col, row);
        }, py::arg("col"), py::arg("row"))
        .def("set_tile", [](TilemapProxy& p, int col, int row, int tileId) {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId)) return;
            p.registry->GetComponent<TilemapComponent>(p.entityId).SetTile(col, row, tileId);
        }, py::arg("col"), py::arg("row"), py::arg("tile_id"))
        .def("fill_rect", [](TilemapProxy& p, int col, int row, int width, int height, int tileId) {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId)) return;
            p.registry->GetComponent<TilemapComponent>(p.entityId).FillRect(col, row, width, height, tileId);
        }, py::arg("col"), py::arg("row"), py::arg("width"), py::arg("height"), py::arg("tile_id"))
        .def("clear", [](TilemapProxy& p) {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId)) return;
            p.registry->GetComponent<TilemapComponent>(p.entityId).Clear();
        })
        .def("world_to_cell", [](const TilemapProxy& p, const glm::vec2& worldPos) -> py::tuple {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId))
                return py::make_tuple(0, 0);
            glm::vec2 origin(0.0f);
            if (p.registry->HasComponent<TransformComponent>(p.entityId))
                origin = p.registry->GetComponent<TransformComponent>(p.entityId).GetWorldPosition();
            const glm::ivec2 c = p.registry->GetComponent<TilemapComponent>(p.entityId).WorldToCell(Finite(worldPos), origin);
            return py::make_tuple(c.x, c.y);
        }, py::arg("position"))
        .def("cell_to_world", [](const TilemapProxy& p, int col, int row) -> glm::vec2 {
            if (!p.registry || !p.registry->IsAlive(p.entityId) || !p.registry->HasComponent<TilemapComponent>(p.entityId))
                return glm::vec2(0.0f);
            glm::vec2 origin(0.0f);
            if (p.registry->HasComponent<TransformComponent>(p.entityId))
                origin = p.registry->GetComponent<TransformComponent>(p.entityId).GetWorldPosition();
            return p.registry->GetComponent<TilemapComponent>(p.entityId).CellToWorld(col, row, origin);
        }, py::arg("col"), py::arg("row"));
}
