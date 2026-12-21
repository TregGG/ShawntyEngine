#pragma once

#include <cstdint>

enum class PacketType : uint8_t {
    Connect,
    ClientInput,     // Client -> Server (Raw inputs only: W,A,S,D, mouse delta)
    ServerUpdate,    // unused, replaced by NetSnapshot
    StateSync,       // unused, replaced by NetSnapshot
    ActionRequest,   // Client -> Server (Shoot, Interact)
    ActionConfirm,   // Server -> Client (Action validated)
    AdminCommand,    // Client -> Server (e.g., Kick, Stop)
    ServerCommand,   // Server -> Client (e.g., Switch Scene)
    TickSync,        // Server -> Client (Reliable tick synchronization)
    // Content sync (see services/contentsync.h). Keep these five together.
    JoinRequest,     // Client -> Server
    ContentManifest, // Server -> Client
    ContentRequest,  // Client -> Server
    ContentChunk,    // Server -> Client
    ContentReady,    // Client -> Server
    // Replication (see services/replication.h)
    NetSnapshot,     // Server -> Client (unreliable)
    NetSpawn,        // Server -> Client (reliable)
    NetDestroy,      // Server -> Client (reliable)
    HudUpdate,       // Server -> Client (reliable scriptable HUD text)
    AudioEvent,      // Server -> Client (reliable SFX / music playback event)
    ParticleBurst,   // Server -> Client (reliable 2D particle burst event)
    CameraEffect,    // Server -> Client (reliable camera shake, zoom, focus, bounds)
    LightingUpdate,  // Server -> Client (reliable scene ambient 2D lighting update)
    PredictedShotConfig, // Server -> Client (reliable 0ms cosmetic projectile rule)
    UIAction,        // Client -> Server (reliable UIButton Script action trigger)
    UIUpdate         // Server -> Client (reliable UI-mode element active/text update)
};

#pragma pack(push, 1)

struct PacketHeader {
    PacketType type;
    uint32_t tick;
};

// Server -> Client: Welcome / Connection handshake
struct ConnectPacket {
    PacketHeader header;
    uint32_t clientEntityID;   // network ID of the client's own player
    uint32_t sceneEntityCount; // must match the client's scene
    uint16_t epoch;
    char sceneName[64];
};

// Client -> Server: Sent continuously
struct ClientInputPacket {
    static constexpr int kInputs = 4;
    PacketHeader header;          // tick of inputMasks[0]
    uint32_t inputMasks[kInputs]; // newest first; repeats cover lost packets. Bits: see playerinput.h
    float aimX, aimY;             // mouse position in the world
    // Acknowledges snapshots
    uint16_t epoch;
    uint16_t ackSeq;
    uint64_t ackBits;
};

// Client -> Server: Sent occasionally
struct AdminCommandPacket {
    PacketHeader header;
    char command[128]; // e.g. "/kick player2"
};

// Server -> Client: Sent occasionally
struct ServerCommandPacket {
    PacketHeader header;
    char command[128]; // e.g. "load_scene levels/level1"
};

struct EntityTransformData {
    uint32_t entityID;
    float x, y, z;
    float yaw, pitch, roll;
};

// Server -> Client: Scriptable HUD overlay element (empty text clears it)
struct HudUpdatePacket {
    PacketHeader header;
    char id[32];
    char text[160];
    float x;
    float y;
    float scale;
    float r;
    float g;
    float b;
};

// Server -> Client: Audio playback event (SFX, music, stop music)
enum class AudioEventAction : uint8_t {
    PlaySfx = 0,
    PlayMusic = 1,
    StopMusic = 2,
};

struct AudioEventPacket {
    static constexpr uint8_t kFlagLoop = 1;
    static constexpr uint8_t kFlagSpatial = 2;
    PacketHeader header;
    uint8_t action;
    uint8_t flags;
    char clip[64];
    float volume;
    float pitch;
    float x;
    float y;
    float maxDistance;
};

struct ParticleBurstPacket {
    static constexpr uint8_t kFlagAdditive = 1;
    PacketHeader header;
    float x;
    float y;
    uint16_t count;
    uint8_t shape;    // 0=circle, 1=square, 2=spark
    uint8_t flags;
    float speed;
    float angleDeg;
    float spreadDeg;
    float gravity;
    float sizeStart;
    float sizeEnd;
    float lifetime;
    uint8_t r0, g0, b0, a0;
    uint8_t r1, g1, b1, a1;
};

enum class CameraEffectAction : uint8_t {
    Shake = 0,
    SetZoom = 1,
    SetPosition = 2,
    SetBounds = 3,
    Reset = 4,
};

struct CameraEffectPacket {
    static constexpr uint8_t kFlagEnabled = 1;
    PacketHeader header;
    uint8_t action;
    uint8_t flags;
    float p0; // Shake: intensity | SetZoom: scale      | SetPosition: x        | SetBounds: minX
    float p1; // Shake: duration  | SetZoom: smoothness | SetPosition: y        | SetBounds: minY
    float p2; // Shake: frequency | SetZoom: unused     | SetPosition: duration | SetBounds: maxX
    float p3; // Shake: unused    | SetZoom: unused     | SetPosition: unused   | SetBounds: maxY
};

struct LightingUpdatePacket {
    static constexpr uint8_t kFlagEnabled = 1;
    PacketHeader header;
    uint8_t flags;
    float r;
    float g;
    float b;
    float intensity;
};

struct PredictedShotConfigPacket {
    static constexpr uint8_t kFlagEnabled = 1;
    static constexpr uint8_t kFlagIsMouse = 2;
    PacketHeader header;
    int32_t inputKey;   // GLFW key or mouse button code (-1 clears all)
    uint8_t flags;
    char sprite[64];    // objectId for cosmetic predicted projectile
    float speed;
    float size;
    float lifetime;
    float cooldown;
};

struct UIActionPacket {
    PacketHeader header;
    char target[64];    // Button ActionTarget string passed to OnUIAction(self, player, target)
};

enum class UIUpdateAction : uint8_t {
    SetActive = 0,
    SetText = 1,
};

struct UIUpdatePacket {
    static constexpr uint8_t kFlagActive = 1;
    PacketHeader header;
    uint8_t action;
    uint8_t flags;
    char target[64];    // editorId or name of the UI-mode element
    char text[160];     // text value for SetText
};

#pragma pack(pop)
