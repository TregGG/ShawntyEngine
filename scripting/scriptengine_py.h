#pragma once

// Parts of the script engine that use Python types
#include <string>
#include <pybind11/pybind11.h>
#include "scriptengine.h"

pybind11::object GetScriptInstance(ScriptEngine& engine, EntityID entity, const std::string& className = "");
pybind11::list GetScriptInstances(ScriptEngine& engine, EntityID entity);
uint64_t AddScriptTimer(ScriptEngine& engine, double delay, bool repeat, pybind11::function callback);
void CancelScriptTimer(ScriptEngine& engine, uint64_t id);
