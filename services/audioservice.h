#pragma once

#include <memory>
#include <string>

// Cross-platform audio playback service backed by miniaudio (WAV, MP3, FLAC).
// Gracefully becomes a no-op when initialized in headless mode or when no audio device exists.
class AudioService {
public:
    AudioService();
    ~AudioService();

    AudioService(const AudioService&) = delete;
    AudioService& operator=(const AudioService&) = delete;

    bool Init(bool headless = false);
    void Shutdown();
    bool IsAvailable() const;

    // Project root containing audio/<name>.(wav|mp3|flac)
    void SetProjectRoot(const std::string& root);
    const std::string& GetProjectRoot() const { return m_ProjectRoot; }

    // Playback API
    bool PlaySound(const std::string& clip,
                   float volume = 1.0f,
                   float pitch = 1.0f,
                   float x = 0.0f,
                   float y = 0.0f,
                   bool spatial = false,
                   float maxDistance = 24.0f);

    bool PlayMusic(const std::string& clip, float volume = 0.65f, bool loop = true);
    void StopMusic();
    void StopAll();

    // Reap finished one-shot sounds & update listener position for spatial SFX
    void Update(float listenerX, float listenerY);

    // Real-time volume & mute controls (0.0 .. 1.0)
    void SetMasterVolume(float v);
    void SetSfxVolume(float v);
    void SetMusicVolume(float v);
    void SetMuted(bool muted);

    float GetMasterVolume() const { return m_MasterVolume; }
    float GetSfxVolume() const { return m_SfxVolume; }
    float GetMusicVolume() const { return m_MusicVolume; }
    bool IsMuted() const { return m_Muted; }

private:
    std::string ResolveClipPath(const std::string& clip) const;
    void ApplyVolumes();

    struct Impl;
    std::unique_ptr<Impl> m_Impl;
    std::string m_ProjectRoot;
    float m_MasterVolume = 0.85f;
    float m_SfxVolume = 1.0f;
    float m_MusicVolume = 0.70f;
    bool m_Muted = false;
    float m_ListenerX = 0.0f;
    float m_ListenerY = 0.0f;
};
