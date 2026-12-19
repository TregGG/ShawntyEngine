CC := gcc
CXX := g++

TARGET := framework
CLIENT_ONLY ?= 0

ifeq ($(OS),Windows_NT)
EXE_EXT := .exe
PLATFORM_CXXFLAGS := -DWIN32_LEAN_AND_MEAN -DNOMINMAX
GL_LIBS := -lopengl32 -lws2_32 -lwinmm -lole32
ifeq ($(WINDOWS_GUI),1)
GL_LIBS += -mwindows
endif
else
EXE_EXT :=
PLATFORM_CXXFLAGS :=
GL_LIBS := -lGL -lpthread -ldl -lm
endif

# Enable parallel execution by default based on number of system cores
MAKEFLAGS += -j$(shell nproc 2>/dev/null || echo 4)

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

ifeq ($(CLIENT_ONLY),1)
OBJ_DIR := $(OBJ_DIR)-client
endif

BIN := $(BIN_DIR)/$(TARGET)$(EXE_EXT)

# --------------------------------------------------
# Source files
# --------------------------------------------------

# Recursive wildcard function
rwildcard=$(foreach d,$(wildcard $(1:=/*)),$(call rwildcard,$d,$2) $(filter $(subst *,%,$2),$d))

ifeq ($(CLIENT_ONLY),1)
ENGINE_DIRS := core levels render assets objects test services serialization
else
ENGINE_DIRS := core levels render assets objects test services serialization scripting
endif

SRCS := main.cpp \
        external/glad/src/glad.c \
        $(wildcard external/enet/*.c) \
        $(wildcard external/imgui/*.cpp) \
        external/imgui/backends/imgui_impl_glfw.cpp \
        external/imgui/backends/imgui_impl_opengl3.cpp \
        $(call rwildcard,$(ENGINE_DIRS),*.cpp)

ifeq ($(CLIENT_ONLY),1)
SRCS := $(filter-out core/serverengine.cpp test/servertestgame.cpp,$(SRCS))
endif

# --------------------------------------------------
# Object files
# --------------------------------------------------

OBJS := $(SRCS:.cpp=.o)
OBJS := $(OBJS:.c=.o)
OBJS := $(patsubst %,$(OBJ_DIR)/%,$(OBJS))

# --------------------------------------------------
# Compiler flags
# --------------------------------------------------

COMMON_INCLUDES := -Icore -Ilevels -Iexternal/glad/include -Iexternal/glm -Iexternal/enet/include \
                   -Iexternal/imgui -Iexternal/imgui/backends -Iexternal/miniaudio -Iexternal \
                   $(shell pkg-config --cflags freetype2) \
                   $(shell pkg-config --cflags libcurl)

ifeq ($(CLIENT_ONLY),1)
PYTHON_CXXFLAGS := -DSHAWNTY_CLIENT_ONLY
PYTHON_LDFLAGS :=
else
PYTHON_CXXFLAGS := $(shell pkg-config --cflags python3-embed) \
                   $(shell python3 -m pybind11 --includes)
PYTHON_LDFLAGS := $(shell pkg-config --libs python3-embed)
endif

BASE_CFLAGS := -Wall -Wextra -g $(PLATFORM_CXXFLAGS) $(COMMON_INCLUDES)
BASE_FLAGS := -std=c++17 -Wall -Wextra -g $(PLATFORM_CXXFLAGS) $(COMMON_INCLUDES) $(PYTHON_CXXFLAGS)

ifeq ($(BUILD),console)
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_CONSOLE
CFLAGS := $(BASE_CFLAGS) -DENGINE_DEBUG
else ifeq ($(BUILD),file)
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_FILE
CFLAGS := $(BASE_CFLAGS) -DENGINE_DEBUG
else ifeq ($(BUILD),production)
CXXFLAGS := $(BASE_FLAGS) -O2 -DENGINE_RELEASE -DSHAWNTY_PRODUCTION
CFLAGS := $(BASE_CFLAGS) -O2 -DENGINE_RELEASE
else ifeq ($(BUILD),release)
CXXFLAGS := $(BASE_FLAGS) -O2 -DENGINE_RELEASE
CFLAGS := $(BASE_CFLAGS) -O2 -DENGINE_RELEASE
else ifeq ($(BUILD),asan)
CXXFLAGS := $(BASE_FLAGS) -O1 -DENGINE_RELEASE -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer
CFLAGS := $(BASE_CFLAGS) -O1 -DENGINE_RELEASE -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer
else
CXXFLAGS := $(BASE_FLAGS) -DENGINE_DEBUG -DENGINE_LOG_BOTH
CFLAGS := $(BASE_CFLAGS) -DENGINE_DEBUG
endif

ifeq ($(PRODUCTION),1)
CXXFLAGS += -DSHAWNTY_PRODUCTION
endif

LDFLAGS := $(shell pkg-config --cflags --libs glfw3 freetype2 libcurl) $(GL_LIBS) $(PYTHON_LDFLAGS)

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

nettest: $(BIN_DIR)/nettest$(EXE_EXT)
	ASAN_OPTIONS=detect_leaks=0 $<

$(BIN_DIR)/nettest$(EXE_EXT): tests/nettest.cpp $(filter-out $(OBJ_DIR)/main.o,$(OBJS)) | $(BIN_DIR)
	$(CXX) $(CXXFLAGS) $^ -o $@ $(LDFLAGS)

# --------------------------------------------------
# Compile C++ files
# --------------------------------------------------

$(OBJ_DIR)/%.o: %.cpp | $(OBJ_DIR)
	@mkdir -p $(dir $@)
	$(CXX) $(CXXFLAGS) -MMD -MP -c $< -o $@

# --------------------------------------------------
# Compile C files (glad, enet)
# --------------------------------------------------

$(OBJ_DIR)/%.o: %.c | $(OBJ_DIR)
	@mkdir -p $(dir $@)
	$(CC) $(CFLAGS) -MMD -MP -c $< -o $@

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
	rm -rf obj obj-client bin release production asan

# --------------------------------------------------
# Dependency files
# --------------------------------------------------

-include $(OBJS:.o=.d)