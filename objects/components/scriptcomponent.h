#pragma once
#include <string>
#include <unordered_map>
#include <vector>

struct ScriptEntry {
    std::string scriptPath;      // e.g. "scripts/player.py"
    std::string className;       // e.g. "Player"
    std::unordered_map<std::string, std::string> properties; // serialized key-value properties
};

// Holds one or more composable Python scripts attached to an entity.
struct ScriptComponent {
    std::vector<ScriptEntry> scripts;
};
