CXX := g++

TARGET := framework

# Enable parallel execution by default based on number of system cores
MAKEFLAGS += -j$(shell nproc)

# --------------------------------------------------
# Build mode
# --------------------------------------------------

BUILD ?= debug

# --------------------------------------------------
# Directories
# --------------------------------------------------

ifeq ($(BUILD),production)
OBJ_DIR := production/obj
BIN_DIR := production
else ifeq ($(BUILD),release)
OBJ_DIR := release/obj
BIN_DIR := release
else ifeq ($(BUILD),asan)
OBJ_DIR := asan/obj
BIN_DIR := asan
else
OBJ_DIR := obj
BIN_DIR := bin
endif

BIN := $(BIN_DIR)/$(TARGET)

# --------------------------------------------------
# Source files
# --------------------------------------------------

# Recursive wildcard function
rwildcard=$(foreach d,$(wildcard $(1:=/*)),$(call rwildcard,$d,$2) $(filter $(subst *,%,$2),$d))

SRCS := main.cpp \
        external/glad/src/glad.c \
        $(wildcard external/enet/*.c) \
        $(wildcard external/imgui/*.cpp) \
        external/imgui/backends/imgui_impl_glfw.cpp \
        external/imgui/backends/imgui_impl_opengl3.cpp \
        $(call rwildcard,core levels render assets objects test services serialization scripting,*.cpp)

# --------------------------------------------------
# Object files
# --------------------------------------------------

OBJS := $(SRCS:.cpp=.o)
OBJS := $(OBJS:.c=.o)
OBJS := $(patsubst %,$(OBJ_DIR)/%,$(OBJS))

# --------------------------------------------------
# Compiler flags
# --------------------------------------------------

BASE_FLAGS := -std=c++17 -Wall -Wextra -g \
              -Icore -Ilevels -Iexternal/glad/include -Iexternal/glm -Iexternal/enet/include \
              -Iexternal/imgui -Iexternal/imgui/backends -Iexternal \
              $(shell pkg-config --cflags freetype2) \
              $(shell pkg-config --cflags libcurl) \
              $(shell pkg-config --cflags python3-embed) \
              $(shell python3 -m pybind11 --includes)

ifeq ($(BUILD),console)
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_CONSOLE
else ifeq ($(BUILD),file)
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_FILE
else ifeq ($(BUILD),production)
CXXFLAGS := $(BASE_FLAGS) -O2 -DENGINE_RELEASE -DSHAWNTY_PRODUCTION
else ifeq ($(BUILD),release)
CXXFLAGS := $(BASE_FLAGS) -O2 -DENGINE_RELEASE
else ifeq ($(BUILD),asan)
CXXFLAGS := $(BASE_FLAGS) -O1 -DENGINE_RELEASE -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer
else
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_BOTH
endif

ifeq ($(PRODUCTION),1)
CXXFLAGS += -DSHAWNTY_PRODUCTION
endif

LDFLAGS := $(shell pkg-config --cflags --libs glfw3 freetype2 libcurl) -lGL \
           $(shell pkg-config --libs python3-embed)

ifeq ($(BUILD),asan)
LDFLAGS += -fsanitize=address,undefined
endif

# --------------------------------------------------
# Default target
# --------------------------------------------------

all: $(BIN)

# --------------------------------------------------
# Link
# --------------------------------------------------

$(BIN): $(OBJS) | $(BIN_DIR)
	$(CXX) $(OBJS) -o $@ $(LDFLAGS)

# --------------------------------------------------
# Network tests: make BUILD=asan nettest
# --------------------------------------------------

nettest: $(BIN_DIR)/nettest
	ASAN_OPTIONS=detect_leaks=0 $<

$(BIN_DIR)/nettest: tests/nettest.cpp $(filter-out $(OBJ_DIR)/main.o,$(OBJS)) | $(BIN_DIR)
	$(CXX) $(CXXFLAGS) $^ -o $@ $(LDFLAGS)

# --------------------------------------------------
# Compile C++ files
# --------------------------------------------------

$(OBJ_DIR)/%.o: %.cpp | $(OBJ_DIR)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -MMD -MP -c $< -o $@

# --------------------------------------------------
# Compile C files (glad)
# --------------------------------------------------

$(OBJ_DIR)/%.o: %.c | $(OBJ_DIR)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -MMD -MP -c $< -o $@

# --------------------------------------------------
# Create directories
# --------------------------------------------------

$(OBJ_DIR):
	mkdir -p $(OBJ_DIR)

$(BIN_DIR):
	mkdir -p $(BIN_DIR)

# --------------------------------------------------
# Clean
# --------------------------------------------------

clean:
	rm -rf obj bin release production asan

# --------------------------------------------------
# Dependency files
# --------------------------------------------------

-include $(OBJS:.o=.d)