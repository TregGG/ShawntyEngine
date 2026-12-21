#include "scriptengine.h"
#include "bindings.h"
#include "scriptengine_py.h"
#include "scriptwatchdog.h"

#include <pybind11/pybind11.h>
#include <pybind11/embed.h>

#include "../objects/components/scriptcomponent.h"
#include "../services/base/entityregistry/entityregistry.h"
#include "../core/input.h"

#include <algorithm>
#include <filesystem>
#include <set>
#include <vector>

#include "../core/projectpaths.h"
#include "../core/devevents.h"
#define ENGINE_CLASS "ScriptEngine"
#include "../core/enginedebug.h"

namespace py = pybind11;

// ============================================================
// PIMPL Implementation — hides pybind11 types from the header
// ============================================================
struct __attribute__((visibility("hidden"))) ScriptInstance {
    py::object pyInstance;   // The Python class instance
    bool started = false;    // Has OnStart been called?
    EntityID entityId = 0;
    std::string scriptPath;
    std::string className;
};

struct __attribute__((visibility("hidden"))) ScriptEngineImpl {
    std::unordered_map<EntityID, std::vector<ScriptInstance>> scripts;
    std::set<EntityID> tried; // including scripts that failed to load

    struct Timer { uint64_t id; double remaining; double interval; EntityID owner; py::function callback; };
    std::vector<Timer> timers;
    uint64_t nextTimer = 1;
    EntityID current = 0; // whose script is running
};

// Global interpreter guard: Python is initialized once per process
static bool s_PythonInitialized = false;

// ============================================================
// Constructor / Destructor
// ============================================================
ScriptEngine::ScriptEngine()
    : m_Impl(new ScriptEngineImpl())
{
}

ScriptEngine::~ScriptEngine()
{
    if (m_Initialized) {
        Shutdown();
    }
    delete m_Impl;
}

// ============================================================
// Init — starts the Python interpreter (once per process)
// ============================================================
void ScriptEngine::Init()
{
    if (!s_PythonInitialized) {
        try {
            py::initialize_interpreter(false); // leave Ctrl+C to the engine
            py::module_::import("shawnty"); // registers the types passed to scripts that never import it
            s_PythonInitialized = true;
            ScriptWatchdog::Start();
            ENGINE_LOG("Python interpreter initialized (Python %s)", Py_GetVersion());
        } catch (const std::exception& e) {
            ENGINE_ERROR("Failed to initialize Python: %s", e.what());
            return;
        }
    }

    m_Initialized = true;
    ENGINE_LOG("ScriptEngine initialized");
}

// ============================================================
// Shutdown — detaches all scripts (interpreter stays alive)
// ============================================================
void ScriptEngine::Shutdown()
{
    DetachAll();
    m_Initialized = false;
    ENGINE_LOG("ScriptEngine shut down");
}

// ============================================================
// CheckScript — loads a script in a throwaway module to find errors
// ============================================================
bool ScriptEngine::CheckScript(const std::string& path, const std::string& className, std::string& error)
{
    if (!s_PythonInitialized) return true;
    try {
        const std::string absPath = std::filesystem::absolute(ProjectPaths::Resolve(path)).string();
        if (!std::filesystem::exists(absPath)) {
            error = "file not found";
            return false;
        }
        ScriptWatchdog watchdog;
        py::module_ util = py::module_::import("importlib.util");
        py::object spec = util.attr("spec_from_file_location")("_shawnty_check", absPath);
        if (spec.is_none()) {
            error = "not a Python file";
            return false;
        }
        py::object module = util.attr("module_from_spec")(spec);
        spec.attr("loader").attr("exec_module")(module);
        if (!py::hasattr(module, className.c_str())) {
            error = "class '" + className + "' not found";
            return false;
        }
        return true;
    } catch (const std::exception& e) {
        error = e.what();
        return false;
    }
}

// ============================================================
// AttachScript — loads a .py file, instantiates the class,
//                sets properties from JSON, stores the instance
// ============================================================
void ScriptEngine::AttachScript(EntityID entity, const ScriptComponent& scriptComp)
{
    if (!m_Initialized) return;
    if (scriptComp.scripts.empty()) return;

    // Check if already attached
    if (m_Impl->scripts.find(entity) != m_Impl->scripts.end()) {
        ENGINE_WARN("AttachScript: entity %u already has scripts attached", entity);
        return;
    }

    std::vector<ScriptInstance> attached;
    for (size_t idx = 0; idx < scriptComp.scripts.size(); ++idx) {
        const ScriptEntry& entry = scriptComp.scripts[idx];
        if (entry.scriptPath.empty() || entry.className.empty()) {
            ENGINE_WARN("AttachScript: empty scriptPath or className for entity %u (index %zu)", entity, idx);
            continue;
        }

        try {
            ScriptWatchdog watchdog;
            py::module_ importlib_util = py::module_::import("importlib.util");

            std::string moduleName = entry.scriptPath;
            if (moduleName.size() > 3 && moduleName.substr(moduleName.size() - 3) == ".py") {
                moduleName = moduleName.substr(0, moduleName.size() - 3);
            }
            std::replace(moduleName.begin(), moduleName.end(), '/', '_');
            std::replace(moduleName.begin(), moduleName.end(), '\\', '_');
            moduleName += "_ent" + std::to_string(entity) + "_" + std::to_string(idx);

            try {
                py::module_ sys = py::module_::import("sys");
                py::dict modules = sys.attr("modules");
                if (modules.contains(moduleName)) {
                    modules.attr("pop")(moduleName);
                }
            } catch (...) {
            }

            std::string absPath = ProjectPaths::Resolve(entry.scriptPath);
            if (!std::filesystem::path(absPath).is_absolute()) {
                absPath = std::filesystem::absolute(absPath).string();
            }

            if (!std::filesystem::exists(absPath)) {
                ENGINE_ERROR("Script file not found: %s", absPath.c_str());
                DevEvents::ScriptError(entry.scriptPath, "file not found");
                continue;
            }

            py::object spec = importlib_util.attr("spec_from_file_location")(moduleName, absPath);
            if (spec.is_none()) {
                ENGINE_ERROR("Failed to create module spec for: %s", absPath.c_str());
                continue;
            }

            py::object module = importlib_util.attr("module_from_spec")(spec);
            spec.attr("loader").attr("exec_module")(module);

            if (!py::hasattr(module, entry.className.c_str())) {
                ENGINE_ERROR("Class '%s' not found in script '%s'",
                             entry.className.c_str(), entry.scriptPath.c_str());
                DevEvents::ScriptError(entry.scriptPath, "class '" + entry.className + "' not found");
                continue;
            }

            py::object cls = module.attr(entry.className.c_str());
            py::object instance = cls();

            py::module_ shawnty_mod = py::module_::import("shawnty");
            if (!entry.properties.empty()) {
                py::module_ json_mod = py::module_::import("json");
                py::object vec2Type = shawnty_mod.attr("Vec2");
                for (const auto& [key, value] : entry.properties) {
                    try {
                        py::object parsed = json_mod.attr("loads")(value);
                        if (py::isinstance<py::list>(parsed) && py::len(parsed) == 2 &&
                            py::hasattr(instance, key.c_str()) &&
                            py::isinstance(py::getattr(instance, key.c_str()), vec2Type)) {
                            py::list l = parsed.cast<py::list>();
                            parsed = vec2Type(l[0].cast<float>(), l[1].cast<float>());
                        }
                        py::setattr(instance, key.c_str(), parsed);
                    } catch (...) {
                        py::setattr(instance, key.c_str(), py::cast(value));
                    }
                }
            }

            // Hydrate shawnty.Raycast annotated reference fields into live RaycastProxy objects
            if (py::hasattr(cls, "__annotations__")) {
                py::object raycastType = shawnty_mod.attr("Raycast");
                py::dict annotations = cls.attr("__annotations__").cast<py::dict>();
                for (auto item : annotations) {
                    std::string key = py::str(item.first);
                    py::handle ann = item.second;
                    bool isRaycastAnn = ann.is(raycastType);
                    if (!isRaycastAnn && py::isinstance<py::str>(ann)) {
                        std::string annStr = ann.cast<std::string>();
                        isRaycastAnn = (annStr == "shawnty.Raycast" || annStr == "Raycast" ||
                                        annStr == "Optional[shawnty.Raycast]" || annStr == "Optional[Raycast]");
                    }
                    if (!isRaycastAnn) continue;

                    py::object curVal = py::hasattr(instance, key.c_str())
                        ? py::getattr(instance, key.c_str())
                        : py::object(py::none());
                    if (py::isinstance<RaycastProxy>(curVal)) continue;

                    std::string rayName;
                    if (py::isinstance<py::str>(curVal)) {
                        rayName = curVal.cast<std::string>();
                    }
                    py::object resolved = py::none();
                    if (!rayName.empty() && m_Registry->HasComponent<RaycastComponent>(entity)) {
                        const auto& rc = m_Registry->GetComponent<RaycastComponent>(entity);
                        for (size_t ri = 0; ri < rc.raycasts.size(); ++ri) {
                            if (rc.raycasts[ri].name == rayName) {
                                resolved = py::cast(RaycastProxy{m_Registry, entity, ri});
                                break;
                            }
                        }
                        if (resolved.is_none()) {
                            ENGINE_WARN("Script %s.%s field '%s' references unknown raycast '%s' on entity %u",
                                        entry.scriptPath.c_str(), entry.className.c_str(),
                                        key.c_str(), rayName.c_str(), entity);
                        }
                    }
                    py::setattr(instance, key.c_str(), resolved);
                }
            }

            ScriptInstance si;
            si.pyInstance = std::move(instance);
            si.started = false;
            si.entityId = entity;
            si.scriptPath = entry.scriptPath;
            si.className = entry.className;
            attached.push_back(std::move(si));

            ENGINE_LOG("Script attached: %s.%s -> entity %u",
                       entry.scriptPath.c_str(), entry.className.c_str(), entity);

        } catch (const std::exception& e) {
            ENGINE_ERROR("Python error loading script '%s': %s",
                         entry.scriptPath.c_str(), e.what());
            DevEvents::ScriptError(entry.scriptPath, e.what());
        }
    }

    if (!attached.empty()) {
        m_Impl->scripts[entity] = std::move(attached);
    }
}

// Calls a method if the script has it. Errors are reported and don't reach the engine.
template <typename... Args>
static void Invoke(ScriptEngineImpl& impl, const ScriptInstance& script, const char* method, Args&&... args)
{
    // Copies: the call may change the script list
    const py::object instance = script.pyInstance;
    const std::string path = script.scriptPath, cls = script.className;
    const EntityID previous = impl.current;
    impl.current = script.entityId;
    try {
        ScriptWatchdog watchdog;
        if (py::hasattr(instance, method)) instance.attr(method)(std::forward<Args>(args)...);
    } catch (const std::exception& e) {
        ENGINE_ERROR("[%s.%s] %s error: %s", path.c_str(), cls.c_str(), method, e.what());
        DevEvents::ScriptError(path + " " + cls + "." + method, e.what());
    }
    impl.current = previous;
}

// Scripts can create entities while running, so loops work on a copy of the list
static std::vector<EntityID> ScriptedEntities(const ScriptEngineImpl& impl)
{
    std::vector<EntityID> ids;
    ids.reserve(impl.scripts.size());
    for (const auto& [id, script] : impl.scripts) ids.push_back(id);
    std::sort(ids.begin(), ids.end()); // the same order every time
    return ids;
}

void ScriptEngine::AttachNew()
{
    if (!m_Initialized || !m_Registry) return;
    std::vector<EntityID> found;
    m_Registry->ForEachAlive([&](EntityID e) {
        if (m_Registry->HasComponent<ScriptComponent>(e) && m_Impl->tried.insert(e).second) found.push_back(e);
    });
    for (const EntityID e : found) {
        const ScriptComponent component = m_Registry->GetComponent<ScriptComponent>(e);
        AttachScript(e, component);
    }
}

// ============================================================
// Detaching
// ============================================================
void ScriptEngine::DetachScript(EntityID entity)
{
    auto it = m_Impl->scripts.find(entity);
    if (it == m_Impl->scripts.end()) return;
    const std::vector<ScriptInstance> list = std::move(it->second);
    m_Impl->scripts.erase(it);
    if (m_Registry) {
        for (const ScriptInstance& script : list) {
            if (script.started) Invoke(*m_Impl, script, "OnDestroy", EntityHandle{m_Registry, entity});
        }
    }
}

void ScriptEngine::DetachAll()
{
    m_Impl->timers.clear();
    for (const EntityID id : ScriptedEntities(*m_Impl)) DetachScript(id);
    m_Impl->scripts.clear();
    m_Impl->timers.clear(); // again: OnDestroy may have added some
    m_Impl->tried.clear();
}

void ScriptEngine::RemoveDead()
{
    if (!m_Initialized || !m_Registry) return;
    for (auto it = m_Impl->tried.begin(); it != m_Impl->tried.end();) {
        if (m_Registry->IsAlive(*it)) { ++it; continue; }
        const EntityID dead = *it;
        it = m_Impl->tried.erase(it);
        DetachScript(dead);
        auto& timers = m_Impl->timers;
        timers.erase(std::remove_if(timers.begin(), timers.end(), [dead](const auto& t) { return t.owner == dead; }), timers.end());
    }
}

// ============================================================
// StartPendingScripts — calls OnStart on newly attached scripts
// ============================================================
void ScriptEngine::StartPendingScripts()
{
    if (!m_Initialized || !m_Registry) return;
    for (const EntityID id : ScriptedEntities(*m_Impl)) {
        const auto it = m_Impl->scripts.find(id);
        if (it == m_Impl->scripts.end() || !m_Registry->IsAlive(id)) continue;
        std::vector<ScriptInstance> pending;
        for (ScriptInstance& script : it->second) {
            if (!script.started) {
                script.started = true;
                pending.push_back(script);
            }
        }
        for (const ScriptInstance& script : pending) {
            if (!m_Registry->IsAlive(id)) break;
            Invoke(*m_Impl, script, "OnStart", EntityHandle{m_Registry, id}, InputProxy{m_Input, id});
        }
    }
}

// ============================================================
// UpdateAll — calls OnUpdate(entity, dt, input) each frame
// ============================================================
void ScriptEngine::UpdateAll(float deltaTime)
{
    if (!m_Initialized || !m_Registry) return;
    for (const EntityID id : ScriptedEntities(*m_Impl)) {
        const auto it = m_Impl->scripts.find(id);
        if (it == m_Impl->scripts.end() || !m_Registry->IsAlive(id)) continue;
        const std::vector<ScriptInstance> list = it->second;
        for (const ScriptInstance& script : list) {
            if (!script.started || !m_Registry->IsAlive(id)) continue;
            Invoke(*m_Impl, script, "OnUpdate", EntityHandle{m_Registry, id}, deltaTime, InputProxy{m_Input, id});
        }
    }
}

// ============================================================
// Events
// ============================================================
void ScriptEngine::CallOnTriggerEnter(EntityID self, EntityID other) { CallContact("OnTriggerEnter", self, other); }
void ScriptEngine::CallOnTriggerExit(EntityID self, EntityID other) { CallContact("OnTriggerExit", self, other); }

void ScriptEngine::CallContact(const char* event, EntityID self, EntityID other)
{
    if (!m_Initialized || !m_Registry) return;
    const auto it = m_Impl->scripts.find(self);
    if (it == m_Impl->scripts.end()) return;
    const std::vector<ScriptInstance> list = it->second;
    for (const ScriptInstance& script : list) {
        if (!script.started || !m_Registry->IsAlive(self)) continue;
        Invoke(*m_Impl, script, event, EntityHandle{m_Registry, self}, EntityHandle{m_Registry, other}, InputProxy{m_Input, self});
    }
}

void ScriptEngine::CallPlayerEvent(const char* event, EntityID player)
{
    if (!m_Initialized || !m_Registry) return;
    for (const EntityID id : ScriptedEntities(*m_Impl)) {
        const auto it = m_Impl->scripts.find(id);
        if (it == m_Impl->scripts.end() || !m_Registry->IsAlive(id)) continue;
        const std::vector<ScriptInstance> list = it->second;
        for (const ScriptInstance& script : list) {
            if (!script.started || !m_Registry->IsAlive(id)) continue;
            Invoke(*m_Impl, script, event, EntityHandle{m_Registry, id}, EntityHandle{m_Registry, player});
        }
    }
}

void ScriptEngine::CallUIAction(EntityID player, const std::string& target)
{
    if (!m_Initialized || !m_Registry) return;
    for (const EntityID id : ScriptedEntities(*m_Impl)) {
        const auto it = m_Impl->scripts.find(id);
        if (it == m_Impl->scripts.end() || !m_Registry->IsAlive(id)) continue;
        const std::vector<ScriptInstance> list = it->second;
        for (const ScriptInstance& script : list) {
            if (!script.started || !m_Registry->IsAlive(id)) continue;
            Invoke(*m_Impl, script, "OnUIAction", EntityHandle{m_Registry, id}, EntityHandle{m_Registry, player}, target);
        }
    }
}

void ScriptEngine::RunTimers(float deltaTime)
{
    if (!m_Initialized || m_Impl->timers.empty()) return;
    std::vector<uint64_t> due;
    for (auto& t : m_Impl->timers) {
        t.remaining -= deltaTime;
        if (t.remaining <= 0.0) due.push_back(t.id);
    }
    for (const uint64_t id : due) {
        auto& timers = m_Impl->timers;
        auto it = std::find_if(timers.begin(), timers.end(), [id](const auto& t) { return t.id == id; });
        if (it == timers.end()) continue; // cancelled by another timer
        const py::function callback = it->callback;
        const EntityID owner = it->owner;
        if (it->interval > 0.0) it->remaining = std::max(it->remaining + it->interval, 0.0);
        else timers.erase(it);

        const EntityID previous = m_Impl->current;
        m_Impl->current = owner;
        try {
            ScriptWatchdog watchdog;
            callback();
        } catch (const std::exception& e) {
            ENGINE_ERROR("Timer error: %s", e.what());
            DevEvents::ScriptError("timer", e.what());
            CancelScriptTimer(*this, id);
        }
        m_Impl->current = previous;
    }
}

py::object GetScriptInstance(ScriptEngine& engine, EntityID entity, const std::string& className)
{
    const auto& scripts = engine.GetImpl()->scripts;
    const auto it = scripts.find(entity);
    if (it == scripts.end() || it->second.empty()) return py::none();
    if (className.empty()) return it->second.front().pyInstance;
    for (const ScriptInstance& si : it->second) {
        if (si.className == className) return si.pyInstance;
    }
    return py::none();
}

py::list GetScriptInstances(ScriptEngine& engine, EntityID entity)
{
    py::list out;
    const auto& scripts = engine.GetImpl()->scripts;
    const auto it = scripts.find(entity);
    if (it != scripts.end()) {
        for (const ScriptInstance& si : it->second) out.append(si.pyInstance);
    }
    return out;
}

uint64_t AddScriptTimer(ScriptEngine& engine, double delay, bool repeat, py::function callback)
{
    ScriptEngineImpl& impl = *engine.GetImpl();
    if (!(delay >= 0.0) || delay > 1.0e6) throw py::value_error("the delay must be between 0 and 1000000 seconds");
    if (impl.timers.size() >= 10000) throw std::runtime_error("too many timers (10000)");
    delay = std::max(delay, 0.001);
    impl.timers.push_back({impl.nextTimer, delay, repeat ? delay : 0.0, impl.current, std::move(callback)});
    return impl.nextTimer++;
}

void CancelScriptTimer(ScriptEngine& engine, uint64_t id)
{
    auto& timers = engine.GetImpl()->timers;
    timers.erase(std::remove_if(timers.begin(), timers.end(), [id](const auto& t) { return t.id == id; }), timers.end());
}

// ============================================================
// Query
// ============================================================
bool ScriptEngine::HasScript(EntityID entity) const
{
    return m_Impl->scripts.find(entity) != m_Impl->scripts.end();
}
