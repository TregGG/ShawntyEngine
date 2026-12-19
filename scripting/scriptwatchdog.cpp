#include <Python.h>
#include "scriptwatchdog.h"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <thread>
#include "../core/devevents.h"

namespace
{
    constexpr int64_t kInterruptMs = 2000;
    constexpr int64_t kAbortMs = 10000;

    std::atomic<int64_t> s_Started{0};  // 0: no script is running
    std::atomic<int64_t> s_NextInterrupt{0};
    int s_Depth = 0; // main thread only

    std::mutex s_PokeMutex;
    std::condition_variable s_PokeCv;
    bool s_PokeRequested = false;

    int64_t NowMs()
    {
        return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count();
    }

    // Runs on the main thread, between Python instructions
    int Interrupt(void*)
    {
        const int64_t started = s_Started.load();
        if (started == 0 || NowMs() - started < kInterruptMs) return 0; // it finished in the meantime
        PyErr_SetString(PyExc_TimeoutError, "the script ran for more than 2 seconds and was stopped");
        return -1;
    }

    // Workaround for CPython #95820 (Python 3.9-3.12): Py_AddPendingCall from a
    // non-Python thread does not trip eval_breaker while the main thread holds the
    // GIL in a tight loop. Requesting the GIL on this separate helper thread sets
    // gil_drop_request so pending calls run promptly, without ever blocking Watch().
    void PokeGil()
    {
        for (;;) {
            {
                std::unique_lock<std::mutex> lock(s_PokeMutex);
                s_PokeCv.wait(lock, [] { return s_PokeRequested; });
                s_PokeRequested = false;
            }
            if (s_Started.load() == 0) continue;
            PyGILState_STATE gs = PyGILState_Ensure();
            PyGILState_Release(gs);
        }
    }

    void Watch()
    {
        for (;;) {
            std::this_thread::sleep_for(std::chrono::milliseconds(250));
            const int64_t started = s_Started.load();
            if (started == 0) continue;
            const int64_t now = NowMs();
            if (now - started > kAbortMs) {
                // Ignores the exception, or is blocked inside a C function
                DevEvents::Emit("error", "A script blocked the game for 10 seconds, so the server was stopped. Save to start it again.");
                std::_Exit(3);
            }
            if (now - started > kInterruptMs && now > s_NextInterrupt.load()) {
                s_NextInterrupt = now + 500;
                Py_AddPendingCall(Interrupt, nullptr);
                {
                    std::lock_guard<std::mutex> lock(s_PokeMutex);
                    s_PokeRequested = true;
                }
                s_PokeCv.notify_one();
            }
        }
    }
}

ScriptWatchdog::ScriptWatchdog()
{
    if (s_Depth++ == 0) s_Started = NowMs();
}

ScriptWatchdog::~ScriptWatchdog()
{
    if (--s_Depth == 0) s_Started = 0;
}

void ScriptWatchdog::Start()
{
    static bool started = false;
    if (started) return;
    started = true;
    std::thread(PokeGil).detach();
    std::thread(Watch).detach();
}
