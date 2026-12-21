# Multiplayer Networking and Packets

This document describes the low-level communication protocols, packet structures, and connection management lifecycles utilized by the ShawntyEngine multiplayer framework.

---

## 1. Network Transport Protocol (ENet)

ShawntyEngine uses **ENet** for its transport layer. ENet sits on top of UDP and provides features that are critical for real-time multiplayer games:
* **Connection Management**: ENet handles the UDP connection state, handshakes, and timeouts.
* **Reliable and Unreliable Channels**: Packets can be sent over multiple channels. For example, high-frequency position updates are sent unreliably (discarded if lost), while critical actions (like scene switches or connection handshakes) are sent reliably (retransmitted if lost).
* **In-Order Delivery**: ENet ensures that reliable packets arrive in order per channel.

The engine initializes ENet and listens on port `7777` by default.

---

## 2. Packet Structures

All packets share a standard header, which determines their type and when they were generated:

```cpp
enum class PacketType : uint8_t {
    Connect,
    ClientInput,        // Client -> Server (Raw inputs + snapshot acks)
    ServerUpdate,       // unused, replaced by NetSnapshot
    StateSync,          // unused, replaced by NetSnapshot
    ActionRequest,      // Client -> Server (Shoot, Interact)
    ActionConfirm,      // Server -> Client (Action validated)
    AdminCommand,       // Client -> Server (e.g., Kick, Stop)
    ServerCommand,      // Server -> Client (e.g., Switch Scene)
    TickSync,           // Server -> Client (Reliable tick synchronization)
    JoinRequest,        // Client -> Server (content sync)
    ContentManifest,    // Server -> Client (content sync)
    ContentRequest,     // Client -> Server (content sync)
    ContentChunk,       // Server -> Client (content sync)
    ContentReady,       // Client -> Server (content sync)
    NetSnapshot,        // Server -> Client (unreliable delta snapshot)
    NetSpawn,           // Server -> Client (reliable entity spawn)
    NetDestroy,         // Server -> Client (reliable entity removal)
    HudUpdate,          // Server -> Client (reliable scriptable HUD text)
    AudioEvent,         // Server -> Client (reliable SFX / music playback event)
    ParticleBurst,      // Server -> Client (reliable 2D particle burst event)
    CameraEffect,       // Server -> Client (reliable camera shake, zoom, focus, bounds)
    LightingUpdate,     // Server -> Client (reliable scene ambient 2D lighting update)
    PredictedShotConfig,// Server -> Client (reliable 0ms cosmetic projectile rule)
    UIAction,           // Client -> Server (reliable UIButton Script action trigger)
    UIUpdate            // Server -> Client (reliable UI-mode element active/text update)
};

struct PacketHeader {
    PacketType type;
    uint32_t tick; // Time stamp corresponding to the sender's simulation tick
};
```

### A. Connection Packet (`PacketType::Connect`)
Sent by the server to a client once a handshake is established or after a scene change. It assigns the network ID of the client's player character, expected scene entity count, replication epoch, and scene name.

```cpp
struct ConnectPacket {
    PacketHeader header;
    uint32_t clientEntityID;   // network ID of the client's own player
    uint32_t sceneEntityCount; // must match the client's scene
    uint16_t epoch;
    char sceneName[64];
};
```

### B. Client Input Packet (`PacketType::ClientInput`)
Sent continuously by clients at 60 Hz. It carries the last 4 input bitmasks (newest first) to absorb packet loss, world-space aim coordinates, and acknowledgements for incoming `NetSnapshot` packets.

```cpp
struct ClientInputPacket {
    static constexpr int kInputs = 4;
    PacketHeader header;          // tick of inputMasks[0]
    uint32_t inputMasks[kInputs]; // newest first; repeats cover lost packets
    float aimX, aimY;             // mouse position in the world
    uint16_t epoch;
    uint16_t ackSeq;
    uint64_t ackBits;
};
```

### C. Replication Packets (`NetSpawn`, `NetDestroy`, `NetSnapshot`)
Implemented in `services/replication.h` / `services/replication.cpp`. These replace the legacy `ServerUpdate` and `StateSync` packets (kept only as unused enum placeholders).

* **`NetSpawn` (reliable, flushed at 60 Hz):** Sent every tick for any newly created networked entity (`kPlayer` or `kGeneric`), including initial motion, look flags, collider/controller/effector/mover settings, and category (`EntityCategory`).
* **`NetDestroy` (reliable, flushed at 60 Hz):** Sent every tick for any destroyed networked entity so projectiles and pickups disappear immediately instead of waiting for a motion snapshot.
* **`NetSnapshot` (unreliable, 30 Hz for entities / 20 Hz for own-player state):** Sends delta-compressed motion/look updates containing only changes a client has not yet acknowledged (`kSendInterval = 2` ticks, `kOwnInterval = 3` ticks plus immediate sends on urgent impulses). Packets are capped at `1150` bytes (`kMaxPacket`) to stay below MTU and prevent ENet from promoting them to reliable.

### D. Server Command Packet (`PacketType::ServerCommand`)
Sent reliably by the server to direct clients to perform game-wide events, such as loading a new scene.

```cpp
struct ServerCommandPacket {
    PacketHeader header;
    char command[128]; // e.g. "load_scene levels/level1"
};
```

### E. Gameplay Event Packets (Reliable, Server -> Client)
Defined in `core/network_data.h`:
* **`HudUpdate` (`HudUpdatePacket`)**: Scriptable HUD overlay text (`id[32]`, `text[160]`, position, scale, RGB; empty text clears the element).
* **`AudioEvent` (`AudioEventPacket`)**: SFX, music, and stop-music playback events (`kFlagLoop`, `kFlagSpatial`).
* **`ParticleBurst` (`ParticleBurstPacket`)**: One-shot 2D GPU particle bursts (`kFlagAdditive`, shape, velocity, colors, lifetime).
* **`CameraEffect` (`CameraEffectPacket`)**: Camera shake, zoom, focus pan, world bounds, and reset overrides.
* **`LightingUpdate` (`LightingUpdatePacket`)**: Ambient 2D lighting toggle, tint, and intensity.

### F. Predicted Shot Config Packet (`PacketType::PredictedShotConfig`)
Sent reliably by the server (via `shawnty.set_predicted_shot(...)`) to configure 0 ms client-side cosmetic predicted projectiles on the owning player's client.

```cpp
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
```

See [architecture_physics_scenes.md](./architecture_physics_scenes.md#6-low-latency-projectiles--predicted-shot-handoff) for how the client spawns, matches, and hands off these cosmetic visuals on `NetSpawn`.

### G. UI-Mode Scripting Packets (`UIAction`, `UIUpdate`)
Allows Web Editor `UI` mode elements (`scene.ui`: `Panel`, `Button`, `Text`, `Input`) to talk to server-side Python scripts over multiplayer:
* **`UIAction` (Client -> Server, reliable):** Sent when a player clicks a `UIButton` with `action: "Script"`. Carries `target[64]` and dispatches `OnUIAction(self, player, target)` on active scripts.
* **`UIUpdate` (Server -> Client, reliable):** Sent by `shawnty.set_ui_active(target, active, player=None)` or `shawnty.set_ui_text(target, text, player=None)` to toggle visibility or update text on any UI-mode element matched by `editorId` or `name`.

---

## 3. Connection Handshake Lifecycle

ShawntyEngine features a **self-healing connection handshake** that automatically spans scene transitions:

```mermaid
sequenceDiagram
    participant Client
    participant Server
    Note over Client: Connected to Socket
    Client->>Server: ClientInputPacket (Tick = ClientTick)
    Note over Server: Packet received.<br/>Peer NOT in m_PeerToEntity map.
    Server->>Server: Spawn player entity in registry
    Server->>Client: ConnectPacket (clientEntityID = ServerEntityID)
    Note over Client: ConnectPacket received.<br/>Spawn local Player.<br/>Map Server ID to Local ID.
```

1. **Client Connects**: The client initiates an ENet connection via `Connect("ip", 7777)`.
2. **First Input Packet**: The client begins sending `ClientInputPacket` ticks.
3. **Server Registration**: The server receives the input packet, notices that the `ENetPeer` is not in its `m_PeerToEntity` map, and spawns the player entity using `OnSpawnPlayer()`. It maps the peer to the spawned `EntityID`.
4. **Welcome Packet**: The server returns a `ConnectPacket` containing the assigned `EntityID` and the authoritative server tick.
5. **Local Initialization**: The client receives the `ConnectPacket`, sets its clock synchronization offset, spawns a local player representation, and maps the server's `EntityID` to the client's local `EntityID`.

---

## 4. Disconnection Lifecycles

### Client Disconnection
* When a client disconnects (or times out), ENet fires an `ENET_EVENT_TYPE_DISCONNECT` event.
* The server catches this inside `NetworkService::PollEvents()` and routes it to `NetworkControl::OnClientDisconnected()`.
* The server calls the virtual method `OnDestroyPlayer(entity)` to clean up the player's registry assets and removes the peer from `m_PeerToEntity`.
* The server broadcasts the updated player list. On the next state update, clients detect the missing entity ID and destroy their local representation of that player.

### Administrative Grace Period
* If the admin client (the client that hosted the session, usually peer index 0) disconnects, the server logs:
  `Admin client disconnected! Starting 10s grace period...`
* The server keeps the session alive for 10 seconds. If the admin client reconnects within this period, the session continues.
* If the grace period expires without reconnection, the server calls `Auto-shutting down` and safely terminates the process to save resources.
