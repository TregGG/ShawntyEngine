#pragma once

#include <string>

// Headless client for checking a server: joins, downloads the content, and prints what happens.
// keys: input bits to alternate between held and released every half second (default: hold D)
int RunProbe(const std::string& address, int seconds, unsigned keys = 0);
