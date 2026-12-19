#include "core/engine.h"
#ifndef SHAWNTY_CLIENT_ONLY
#include "core/serverengine.h"
#include "test/servertestgame.h"
#endif
#include "core/projectpaths.h"
#include "core/devevents.h"
#include "core/probe.h"
#include "services/networkcontrol.h"
#include "services/cloudclient.h"
#include "levels/datadrivenscene.h"
#include "test/testgame.h"

#include <cstdio>
#include <cstdlib>
#include <string.h>

static bool ParsePort(const char* text, int& out)
{
    char* end = nullptr;
    long value = std::strtol(text, &end, 10);
    if (end == text || *end != '\0' || value < 1 || value > 65535) return false;
    out = static_cast<int>(value);
    return true;
}

int main(int argc, char** argv)
{
    bool isServer = false;
    bool isTest = false;
    ClientLaunchOptions launchOpts;
    launchOpts.executablePath = (argc > 0 && argv[0]) ? argv[0] : "./bin/framework";
    std::string connectTo;
    std::string probe;
    int probeSeconds = 5;
    unsigned probeKeys = 0;
    int port = 7777;
    int reloadPort = 9090;
    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--server") == 0) {
            isServer = true;
        }
        if (strcmp(argv[i], "--test") == 0) {
            isTest = true;
        }
        if (strcmp(argv[i], "--guest") == 0) {
            launchOpts.startAsGuest = true;
        }
        if (strcmp(argv[i], "--api-deployed") == 0) {
            launchOpts.apiUrl = CloudClient::kDeployedApiUrl;
        }
        if (strncmp(argv[i], "--api=", 6) == 0) {
            launchOpts.apiUrl = argv[i] + 6;
            continue;
        }
        if (strncmp(argv[i], "--api", 5) == 0 && argv[i][5] != '\0' && strcmp(argv[i], "--api-deployed") != 0) {
            launchOpts.apiUrl = argv[i] + 5;
            continue;
        }
        if (strcmp(argv[i], "--net-stats") == 0) NetworkControl::SetPrintStats(true);
        if (strcmp(argv[i], "--dev-events") == 0) DevEvents::Enabled() = true;
        const bool isConnect = strcmp(argv[i], "--connect") == 0;
        const bool isApi = strcmp(argv[i], "--api") == 0;
        const bool isName = strcmp(argv[i], "--name") == 0;
        const bool isProbe = strcmp(argv[i], "--probe") == 0;
        const bool isKeys = strcmp(argv[i], "--keys") == 0;
        const bool isSeconds = strcmp(argv[i], "--seconds") == 0;
        const bool isProjectDir = strcmp(argv[i], "--project-dir") == 0;
        const bool isPort = strcmp(argv[i], "--port") == 0;
        const bool isReloadPort = strcmp(argv[i], "--reload-port") == 0;
        if (isProjectDir || isPort || isReloadPort || isConnect || isApi || isName || isProbe || isSeconds || isKeys) {
            if (i + 1 >= argc) {
                fprintf(stderr, "Missing value for %s\n", argv[i]);
                return 2;
            }
            const char* value = argv[++i];
            if (isProjectDir) {
                ProjectPaths::SetRoot(value);
            } else if (isConnect) {
                connectTo = value;
                launchOpts.autoConnect = value;
            } else if (isApi) {
                launchOpts.apiUrl = value;
            } else if (isName) {
                launchOpts.displayName = value;
            } else if (isProbe) {
                probe = value;
            } else if (isKeys) {
                probeKeys = static_cast<unsigned>(std::strtoul(value, nullptr, 0));
            } else if (isSeconds) {
                probeSeconds = std::atoi(value);
            } else if (!ParsePort(value, isPort ? port : reloadPort)) {
                fprintf(stderr, "Invalid port: %s\n", value);
                return 2;
            }
        }
    }

    DataDrivenScene::SetUdpPort(reloadPort);
    if (!probe.empty()) return RunProbe(probe, probeSeconds, probeKeys);

    if (isServer) {
#ifdef SHAWNTY_CLIENT_ONLY
        fprintf(stderr, "This binary is a standalone ShawntyEngine client (built without server/Python support).\n");
        return 1;
#else
        ServerEngine engine;
        ServerTestGame game;
        
        if (!engine.Initialize(&game, port, !ProjectPaths::IsDefault()))
            return -1;
            
        if (isTest) {
            bool passed = game.RunTransitionTest();
            engine.Shutdown();
            return passed ? 0 : -1;
        }

        engine.Run();
        engine.Shutdown();
#endif
    } else {
        Engine engine;
        TestGame game;
        game.SetLaunchOptions(launchOpts);

        if (!engine.Initialize(&game))
            return -1;

        engine.Run();
        engine.Shutdown();
    }

    return 0;
}
