#pragma once

// Interrupts scripts that run too long with a Python TimeoutError, so that an endless loop
// doesn't stop the game server. Create one around every call into Python.
class ScriptWatchdog
{
public:
    ScriptWatchdog();
    ~ScriptWatchdog();
    ScriptWatchdog(const ScriptWatchdog&) = delete;
    ScriptWatchdog& operator=(const ScriptWatchdog&) = delete;

    static void Start();
};
