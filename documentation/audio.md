# Audio System (SFX & Music)

ShawntyEngine includes a cross-platform audio engine built on single-header **miniaudio** (`external/miniaudio/miniaudio.h`), supporting `.wav`, `.ogg`, `.mp3`, and `.flac` clips on Linux and Windows with zero external runtime dependencies.

---

## 1. Architecture Overview

- **Asset Storage (`audio/`)**: Audio clips live in a project's `audio/` directory and are synced automatically to connected native clients by `ContentServer` / `ContentClient` alongside textures, prefabs, and scenes.
- **Headless Server Safety**: Dedicated servers (`--server`) never initialize an audio device. Instead, Python scripts trigger audio events via `PacketType::AudioEvent`, which are replicated over ENet to all connected clients (or a single target player).
- **Mixing Buses**: `AudioService` mixes clips across three volume buses:
  - **Master** (`masterVolume`)
  - **SFX** (`sfxVolume`) — one-shot sound effects, optionally 2D distance-attenuated
  - **Music** (`musicVolume`) — looping background music tracks
  - Players can adjust all three sliders in real time inside the client **ESC Pause Menu → Audio Mixer**.

---

## 2. `AudioSourceComponent`

Attach `AudioSourceComponent` to any entity in the Web Editor Inspector (`+ Add Component → Audio Source`) or from Python (`entity.add_audio_source(...)`).

### Scene JSON Format
```json
"audioSource": {
  "clip": "coin.wav",
  "bus": "sfx",
  "volume": 0.8,
  "pitch": 1.0,
  "loop": false,
  "playOnStart": true,
  "spatial": true,
  "maxDistance": 24.0
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `clip` | string | `""` | Filename inside the project's `audio/` folder (e.g. `"coin.wav"`, `"theme.ogg"`). |
| `bus` | string | `"sfx"` | Audio bus: `"sfx"` or `"music"`. |
| `volume` | float | `0.8` | Gain multiplier (`0.0` – `2.0`). |
| `pitch` | float | `1.0` | Playback pitch/speed multiplier (`0.25` – `4.0`). |
| `loop` | bool | `false` | Whether the clip loops continuously. |
| `playOnStart` | bool | `true` | Automatically starts playing when the entity spawns on clients. |
| `spatial` | bool | `false` | Enables 2D distance attenuation & stereo panning relative to the client camera. |
| `maxDistance` | float | `24.0` | World-unit radius beyond which spatial audio fades to silence. |

---

## 3. Python Scripting API

### One-Shot Sound Effects (`shawnty.play_sound`)
```python
import shawnty

# Global SFX heard by everyone
shawnty.play_sound("coin.wav", volume=0.9, pitch=1.1)

# 2D spatial SFX anchored at an entity's world position
shawnty.play_sound("explode.wav", volume=1.0, entity=entity, max_distance=30.0)

# Private SFX heard by a single player
shawnty.play_sound("pickup.wav", player=other)
```

### Background Music (`shawnty.play_music` / `shawnty.stop_music`)
```python
# Start looping background music for all clients (or one player)
shawnty.play_music("stage_theme.ogg", volume=0.6, loop=True)

# Stop current music
shawnty.stop_music()
```

### Entity Audio Source Component (`AudioSource`)
```python
src = entity.get_audio_source()
if not src:
    src = entity.add_audio_source(
        clip="engine_hum.wav",
        bus="sfx",
        volume=0.5,
        pitch=1.0,
        loop=True,
        play_on_start=False,
        spatial=True,
        max_distance=20.0,
    )

src.pitch = 1.35
src.play()                  # Trigger for all clients
src.play(player=other)      # Trigger for one player only
entity.remove_audio_source()
```

---

## 4. Web Editor Workflow

1. Open the **Audio** folder in the Asset Browser and upload `.wav`, `.ogg`, `.mp3`, or `.flac` files (or use the built-in retro WAV SFX included in starter templates).
2. Click the play button on any audio asset card to preview it inline in the browser.
3. Attach **Audio Source** to any entity or prefab in the Inspector, or call `shawnty.play_sound("clip.wav")` directly from Python scripts.
4. Exporting a `.spack` package automatically includes any selected `audio/` clips.
