# Data Synchronization, Physics, and Scene Transitions

This document explains the architecture of state synchronization, client-side input prediction, server-authoritative physics, desync reconciliation, and network-synced scene transitions in ShawntyEngine.

---

## 1. Registry Architecture & State Ownership

ShawntyEngine is built on a server-authoritative Entity Component System (ECS) registry model.

| Feature / Role | Server Registry (`m_IsServer = true`) | Client Registry (`m_IsServer = false`) |
| :--- | :--- | :--- |
| **Ground / Environment** | Authoritative Static Colliders | Replicated Colliders + Visual Sprites |
| **Local Player** | Simulated Rigid Body (Authoritative) | Dynamic Rigid Body (Locally Predicted) |
| **Remote Players** | Simulated Rigid Body (Authoritative) | Kinematic Rigid Body (Dead Reckoning + Velocity Corrections) |
| **Visual Sprites / UI** | Stripped (Headless Execution) | Rendered Sprites + HUD |

All player positioning and velocity data are owned by the server. The client registry contains:
1. **Local Player (`m_MyLocalPlayerID`)**: Runs local input predictions to eliminate responsiveness lag.
2. **Remote Player Proxies**: Replicated entities controlled by server position updates. Their gravity and drag are disabled client-side, but they remain **Kinematic** rigid bodies. This allows the local physics engine to process their velocities (Dead Reckoning) and enforce solid ground collisions, preventing them from falling through floors during latency windows.

---

## 2. Client Input & Prediction Loop

To make controls feel instantaneous, ShawntyEngine implements client-side prediction:

```cpp
// 1. Read keyboard inputs and encode into an inputMask
uint16_t inputMask = OnGenerateInputMask(m_Input);

// 2. Transmit inputMask to server immediately
SendClientInput(inputMask, 0.0f, 0.0f);

// 3. Apply the input mask locally to the local player entity
OnApplyInput(m_MyLocalPlayerID, inputMask);

// 4. Store predicted coordinates in history buffer
m_ClientStateHistory[m_ClientTick] = { trans.position, rb.GetVelocity() };
```

Every frame, the client generates an input mask representing keypresses. It sends this mask to the server and immediately runs `OnApplyInput()` to update its local velocity and transform, saving the result in a history buffer indexed by the current client tick.

---

## 3. Server Tick & Physics Simulation

The server and clients operate on a unified fixed 60Hz tick loop (`0.0166f`):

1. **Input Buffering**: Incoming client packets are placed in `m_BufferedPeerInputs` indexed by their client tick.
2. **Simulation Step**:
   - The server increments `m_ServerTick`.
   - For each connected player, the server retrieves the input mask for the current `m_ServerTick` from `m_BufferedPeerInputs`. If packet loss occurs, it falls back to repeating the player's last executed input mask.
   - It runs `OnApplyInput(playerEntityID, inputMask)` to apply acceleration/forces.
3. **Physics Update**:
   - `m_Physics.Update(tickInterval)` is called.
   - The physics system integrates gravity, moves bodies, and constructs a **Quadtree** spatial grid for collision detection.
   - Collisions are resolved authoritatively. Static ground keeps players from falling, trampolines add bounciness, and transparent player settings are enforced.
4. **State Broadcasting (`ReplicationServer::Tick`)**:
   - **Every tick (60 Hz):** `UpdateEntities(net, tick, sampleMotion)` checks entity lifetimes and flushes reliable `NetSpawn` and `NetDestroy` packets immediately so projectiles and pickups appear and vanish without waiting for the next motion snapshot.
   - **Every 2 ticks (30 Hz, `kSendInterval = 2`):** Samples routine entity motion/look changes and sends unreliable delta `NetSnapshot` packets (MTU-capped at `1150` bytes).
   - **Every 3 ticks (20 Hz, `kOwnInterval = 3`):** Sends authoritative own-player reconciliation state (plus immediately on urgent impulses such as dashes or effector bounces).

---

## 4. Clock Sync & Desync snapping

Network latency means client inputs require time to travel to the server. If the client ran at the same tick as the server, its inputs would always arrive late, causing the server to miss ticks and execute default states.

### Latency Offset Compensation
To compensate, the client clock runs **ahead** of the server clock:

$$\text{ClientTick} = \text{ServerTick} + \text{rttTicks} + 5$$

Where `rttTicks` is the calculated round-trip time divided by tick duration ($16.67\text{ ms}$). The $+5$ tick buffer ensures that even with network jitter, the client's input packet arrives at the server *before* the server simulates that tick.

### Desync Snap and Reconciliation
When the client receives an authoritative update in `NetSnapshot` for server tick `serverUpdateTick`, it compares the server's authoritative position against its historical predicted position at that tick:

```cpp
uint32_t reconTick = serverUpdateTick + 3; // Align with future projection
auto historyIt = m_ClientStateHistory.find(reconTick);

if (historyIt != m_ClientStateHistory.end()) {
    glm::vec2 predictedPos = historyIt->second.position;
    glm::vec2 error = serverPos - predictedPos;
    float errorLen = glm::length(error);

    if (errorLen > 1.5f) {
        // 1. HARD SNAP: Large desync detected, teleport client
        trans.position = serverPos;
        rb.SetVelocity(glm::vec2(0.0f));
        m_ClientStateHistory.clear();
    } else if (errorLen > 0.001f) {
        // 2. SOFT CORRECTION: Blend position and adjust historical buffer
        glm::vec2 correction = error * 0.5f;
        trans.position += correction;
        for (auto& [tick, state] : m_ClientStateHistory) {
            if (tick > reconTick) state.position += correction;
        }
    }
}
```

* **Hard Snap**: If the position error is greater than $2.0\text{ units}$, the client snap-teleports the player to the server position to correct massive desyncs (e.g. teleporting through a portal).
* **Soft Correction**: For local players, the client blends $50\%$ of the error into the current position and offsets the historical prediction states to prevent visual stuttering.
* **Remote Player Dead Reckoning**: For remote proxies, the server sends delta motion updates in `NetSnapshot`. The client extrapolates their position based on velocity and latency. When a snapshot arrives, the client computes an error offset. If the player is stationary and the error is small (typical latency overshoot), the correction is suppressed to prevent "moonwalking". If moving, a **Correction Velocity** is calculated and applied smoothly over $0.2\text{s}$ alongside the normal physics integration.

---

## 5. Scene Transitions & Self-Healing Spawns

ShawntyEngine implements a reliable scene transition workflow that cleans up old entities and automatically re-spawns players in the new level without interrupting the network socket:

```mermaid
sequenceDiagram
    participant Server
    participant Clients
    Note over Server: Server triggers transition.
    Server->>Server: OnSceneChanged() & LoadScene("testscene2.scene")
    Note over Clients: Client actively sends input for tick N
    Clients->>Server: ClientInputPacket
    Note over Server: Server receives input from unknown peer.<br/>Spawns player in the new scene.
    Server->>Clients: ConnectPacket (sceneName = "testscene2.scene", clientEntityID = NewID)
    Note over Clients: ConnectPacket received.
    Clients->>Clients: OnSceneChanged() & LoadScene("testscene2.scene")
    Clients->>Clients: Spawn player locally in the new scene
```

1. **State Reset (`OnSceneChanged()`)**:
   - When the server decides to change scenes, it calls `OnSceneChanged()`, which cleanly flushes its active connection state (`m_PeerToEntity`). Crucially, **the server and client tick rates do not reset**, preventing timeline desyncs across levels.
   - The server loads the new JSON scene file.
2. **Organic Re-Connection**:
   - Because the client was never disconnected, it inevitably sends its next `ClientInputPacket` a split second later.
   - The server receives this input from a peer that is no longer in its active connections map. The server handles this organically as a "new connection" and automatically re-spawns the player in the new scene.
3. **Client Transition**:
   - The server replies with a fresh `ConnectPacket` containing the new `sceneName` and the player's new `clientEntityID`.
   - The client receives this packet, detects the scene change, entirely flushes its old prediction history and entity mappings, and natively loads the new scene.

---

## 6. Low-Latency Projectiles & Predicted Shot Handoff

Because your own fighter is locally predicted at 0 ms while server-spawned entities must make a network round trip, ShawntyEngine provides a four-part pipeline to keep projectile spawning responsive without teleporting bullets:

1. **Immediate `NetSpawn` / `NetDestroy` Flush (Server, 60 Hz):**
   `ReplicationServer::Tick()` calls `UpdateEntities(net, tick, entities)` every tick while keeping `Sample()` motion updates at `kSendInterval = 2` (30 Hz). Projectiles spawned or destroyed between snapshot ticks are flushed reliably on the same tick instead of waiting up to an extra 16.7 ms.
2. **Tight Projectile Extrapolation (`NetworkControl::OnNetMotion`, Client):**
   For `EntityCategory::Projectile`, `ticksAhead` (`GetClientTick() - tick`) is clamped to `[0, 3]` ticks (at most 50 ms) instead of `[-120, 120]`, and the hard-snap distance threshold is raised from `0.8` to `2.5` units. This prevents `ClientClock` lead or jitter from teleporting freshly spawned bullets far ahead of the shooter's muzzle.
3. **0 ms Cosmetic Predicted Shots & Seamless `NetSpawn` Handoff (`shawnty.set_predicted_shot`):**
   - The server sends a `PredictedShotConfigPacket` (`key`, `is_mouse`, `sprite`, `speed`, `size`, `lifetime`, `cooldown`, `enabled`; `key=-1` clears all rules) to the owning client.
   - On matching local input, `TestGame::UpdatePredictedShots()` spawns a client-only cosmetic entity (`__pred_shot`, `EntityCategory::Projectile`) moving along the local aim vector from the local player's position.
   - It ignores ENet's unsettled initial `500 ms` RTT default (`roundTripTime == ENET_PEER_DEFAULT_ROUND_TRIP_TIME && roundTripTimeVariance == 0`, falling back to `60 ms`) when computing the safety fallback timeout (`clamp(rttSec * 2 + 0.12, 0.25, 0.45)` seconds).
   - When the authoritative `NetSpawn` arrives for a projectile, `NetworkControl::OnProjectileSpawnCallback` matches it against the oldest live cosmetic visual with the same `sprite`, velocity alignment `dot(srvDir, pvDir) >= 0.7`, and distance `<= 4.0`. The real projectile's `TransformComponent` (`position` and `localPosition`) is placed at the cosmetic bullet's position so `OnNetMotion` eases any small delta, and the cosmetic duplicate is destroyed immediately.
   - If the server drops or rejects the shot, the cosmetic visual expires via its fallback timeout.
4. **Optional Server-Side Lag Compensation (`shawnty.get_ping`, `shawnty.lag_compensate`):**
   - `shawnty.get_ping(player)` returns the peer's measured ENet RTT in ms (`0` if offline).
   - `shawnty.lag_compensate(projectile, owner, max_ms=120.0)` advances a newly spawned projectile along its velocity by half the owner's RTT, raycast-clamped against walls (`max_ms` hard-capped to `150.0` ms).
   - Ignores unsettled ENet default RTT (`pingMs <= 0 || pingMs >= 495` returns `0.0`).
   - Avoid combining `lag_compensate` with `set_predicted_shot` on the same projectile unless you account for the overlap, since both compensate for spawn latency.
