#include "audioservice.h"

#include <algorithm>
#include <cmath>
#include <filesystem>
#include <vector>

#define ENGINE_CLASS "AudioService"
#include "../core/enginedebug.h"

#if defined(__GNUC__) || defined(__clang__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wmissing-field-initializers"
#endif

#define MA_NO_ENCODING
#define MA_NO_GENERATION
#define MINIAUDIO_IMPLEMENTATION
#include <miniaudio.h>

#if defined(__GNUC__) || defined(__clang__)
#pragma GCC diagnostic pop
#endif

namespace fs = std::filesystem;

namespace {

bool IsSafeClipToken(const std::string& s) {
    if (s.empty() || s.size() > 120) return false;
    if (s.front() == '.' || s.find("..") != std::string::npos) return false;
    for (unsigned char c : s) {
        const bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                        (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.' || c == ' ';
        if (!ok) return false;
    }
    return true;
}

std::string StripAudioPrefix(std::string clip) {
    if (clip.rfind("audio/", 0) == 0) clip = clip.substr(6);
    else if (clip.rfind("/audio/", 0) == 0) clip = clip.substr(7);
    return clip;
}

float ComputeSpatialGain(float sx, float sy, float lx, float ly, float maxDist) {
    const float dMax = std::max(1.0f, maxDist);
    const float dx = sx - lx;
    const float dy = sy - ly;
    const float dist = std::sqrt(dx * dx + dy * dy);
    if (dist >= dMax) return 0.0f;
    const float t = 1.0f - (dist / dMax);
    return t * t; // smooth quadratic rolloff
}

} // namespace

struct AudioService::Impl {
    ma_engine engine{};
    bool engineReady = false;

    struct ActiveSfx {
        ma_sound sound{};
        bool active = false;
        bool spatial = false;
        float x = 0.0f;
        float y = 0.0f;
        float maxDist = 24.0f;
        float baseVolume = 1.0f;
    };

    static constexpr size_t kMaxVoices = 32;
    std::vector<std::unique_ptr<ActiveSfx>> sfxVoices;

    ma_sound music{};
    bool musicActive = false;
    float musicBaseVolume = 0.65f;
    std::string currentMusicPath;
};

AudioService::AudioService() : m_Impl(std::make_unique<Impl>()) {}

AudioService::~AudioService() {
    Shutdown();
}

bool AudioService::Init(bool headless) {
    if (headless) {
        ENGINE_LOG("AudioService running in headless no-op mode");
        return true;
    }
    if (m_Impl->engineReady) return true;

    ma_engine_config cfg = ma_engine_config_init();
    cfg.channels = 2;
    cfg.sampleRate = 48000;

    const ma_result res = ma_engine_init(&cfg, &m_Impl->engine);
    if (res != MA_SUCCESS) {
        ENGINE_WARN("AudioService: no audio device available (miniaudio result=%d); continuing muted", static_cast<int>(res));
        m_Impl->engineReady = false;
        return false;
    }
    m_Impl->engineReady = true;
    ApplyVolumes();
    ENGINE_LOG("AudioService initialized (miniaudio)");
    return true;
}

void AudioService::Shutdown() {
    if (!m_Impl || !m_Impl->engineReady) return;
    StopAll();
    ma_engine_uninit(&m_Impl->engine);
    m_Impl->engineReady = false;
}

bool AudioService::IsAvailable() const {
    return m_Impl && m_Impl->engineReady;
}

void AudioService::SetProjectRoot(const std::string& root) {
    if (root != m_ProjectRoot) {
        StopAll();
        m_ProjectRoot = root;
    }
}

std::string AudioService::ResolveClipPath(const std::string& rawClip) const {
    if (m_ProjectRoot.empty()) return {};
    const std::string clean = StripAudioPrefix(rawClip);
    if (!IsSafeClipToken(clean)) return {};

    const fs::path audioDir = fs::path(m_ProjectRoot) / "audio";
    std::error_code ec;

    auto tryCandidate = [&](const std::string& filename) -> std::string {
        const fs::path p = audioDir / filename;
        if (fs::is_regular_file(p, ec) && !fs::is_symlink(p, ec)) {
            return p.string();
        }
        return {};
    };

    // Exact match if caller already supplied an extension (.wav, .mp3, .flac)
    if (clean.find('.') != std::string::npos) {
        std::string found = tryCandidate(clean);
        if (!found.empty()) return found;
    }

    for (const char* ext : {".wav", ".mp3", ".flac"}) {
        std::string found = tryCandidate(clean + ext);
        if (!found.empty()) return found;
    }
    return {};
}

bool AudioService::PlaySound(const std::string& clip,
                             float volume,
                             float pitch,
                             float x,
                             float y,
                             bool spatial,
                             float maxDistance) {
    if (!m_Impl->engineReady) return false;
    const std::string fullPath = ResolveClipPath(clip);
    if (fullPath.empty()) return false;

    const float baseVol = std::clamp(volume, 0.0f, 2.0f);
    const float clampedPitch = std::clamp(pitch, 0.25f, 4.0f);
    const float spatialGain = spatial ? ComputeSpatialGain(x, y, m_ListenerX, m_ListenerY, maxDistance) : 1.0f;
    if (spatial && spatialGain <= 0.001f) return true; // out of earshot

    // Cap simultaneous voices by dropping the oldest active voice if full
    if (m_Impl->sfxVoices.size() >= Impl::kMaxVoices) {
        auto& oldest = m_Impl->sfxVoices.front();
        if (oldest && oldest->active) {
            ma_sound_stop(&oldest->sound);
            ma_sound_uninit(&oldest->sound);
        }
        m_Impl->sfxVoices.erase(m_Impl->sfxVoices.begin());
    }

    auto voice = std::make_unique<Impl::ActiveSfx>();
    voice->spatial = spatial;
    voice->x = x;
    voice->y = y;
    voice->maxDist = std::max(1.0f, maxDistance);
    voice->baseVolume = baseVol;

    const ma_uint32 flags = MA_SOUND_FLAG_DECODE | MA_SOUND_FLAG_NO_SPATIALIZATION;
    const ma_result res = ma_sound_init_from_file(&m_Impl->engine, fullPath.c_str(), flags, nullptr, nullptr, &voice->sound);
    if (res != MA_SUCCESS) {
        ENGINE_WARN("AudioService: failed to play '%s' (err=%d)", fullPath.c_str(), static_cast<int>(res));
        return false;
    }

    const float effVol = m_Muted ? 0.0f : (baseVol * m_SfxVolume * spatialGain);
    ma_sound_set_volume(&voice->sound, effVol);
    ma_sound_set_pitch(&voice->sound, clampedPitch);
    ma_sound_start(&voice->sound);
    voice->active = true;
    m_Impl->sfxVoices.push_back(std::move(voice));
    return true;
}

bool AudioService::PlayMusic(const std::string& clip, float volume, bool loop) {
    if (!m_Impl->engineReady) return false;
    const std::string fullPath = ResolveClipPath(clip);
    if (fullPath.empty()) return false;

    const float baseVol = std::clamp(volume, 0.0f, 2.0f);

    // If the exact same track is already playing, just update its volume & loop flag
    if (m_Impl->musicActive && m_Impl->currentMusicPath == fullPath && ma_sound_is_playing(&m_Impl->music)) {
        m_Impl->musicBaseVolume = baseVol;
        ma_sound_set_looping(&m_Impl->music, loop ? MA_TRUE : MA_FALSE);
        ma_sound_set_volume(&m_Impl->music, m_Muted ? 0.0f : (baseVol * m_MusicVolume));
        return true;
    }

    StopMusic();

    const ma_uint32 flags = MA_SOUND_FLAG_STREAM | MA_SOUND_FLAG_NO_SPATIALIZATION;
    const ma_result res = ma_sound_init_from_file(&m_Impl->engine, fullPath.c_str(), flags, nullptr, nullptr, &m_Impl->music);
    if (res != MA_SUCCESS) {
        ENGINE_WARN("AudioService: failed to stream music '%s' (err=%d)", fullPath.c_str(), static_cast<int>(res));
        return false;
    }

    m_Impl->musicActive = true;
    m_Impl->musicBaseVolume = baseVol;
    m_Impl->currentMusicPath = fullPath;
    ma_sound_set_looping(&m_Impl->music, loop ? MA_TRUE : MA_FALSE);
    ma_sound_set_volume(&m_Impl->music, m_Muted ? 0.0f : (baseVol * m_MusicVolume));
    ma_sound_start(&m_Impl->music);
    return true;
}

void AudioService::StopMusic() {
    if (!m_Impl || !m_Impl->musicActive) return;
    ma_sound_stop(&m_Impl->music);
    ma_sound_uninit(&m_Impl->music);
    m_Impl->musicActive = false;
    m_Impl->currentMusicPath.clear();
}

void AudioService::StopAll() {
    StopMusic();
    if (!m_Impl) return;
    for (auto& v : m_Impl->sfxVoices) {
        if (v && v->active) {
            ma_sound_stop(&v->sound);
            ma_sound_uninit(&v->sound);
            v->active = false;
        }
    }
    m_Impl->sfxVoices.clear();
}

void AudioService::Update(float listenerX, float listenerY) {
    m_ListenerX = listenerX;
    m_ListenerY = listenerY;
    if (!m_Impl || !m_Impl->engineReady) return;

    auto& voices = m_Impl->sfxVoices;
    for (auto it = voices.begin(); it != voices.end();) {
        auto& v = *it;
        if (!v || !v->active || ma_sound_at_end(&v->sound)) {
            if (v && v->active) {
                ma_sound_uninit(&v->sound);
                v->active = false;
            }
            it = voices.erase(it);
        } else {
            if (v->spatial) {
                const float gain = ComputeSpatialGain(v->x, v->y, m_ListenerX, m_ListenerY, v->maxDist);
                ma_sound_set_volume(&v->sound, m_Muted ? 0.0f : (v->baseVolume * m_SfxVolume * gain));
            }
            ++it;
        }
    }
}

void AudioService::SetMasterVolume(float v) {
    m_MasterVolume = std::clamp(v, 0.0f, 1.0f);
    ApplyVolumes();
}

void AudioService::SetSfxVolume(float v) {
    m_SfxVolume = std::clamp(v, 0.0f, 1.0f);
    ApplyVolumes();
}

void AudioService::SetMusicVolume(float v) {
    m_MusicVolume = std::clamp(v, 0.0f, 1.0f);
    ApplyVolumes();
}

void AudioService::SetMuted(bool muted) {
    m_Muted = muted;
    ApplyVolumes();
}

void AudioService::ApplyVolumes() {
    if (!m_Impl || !m_Impl->engineReady) return;
    ma_engine_set_volume(&m_Impl->engine, m_Muted ? 0.0f : m_MasterVolume);
    if (m_Impl->musicActive) {
        ma_sound_set_volume(&m_Impl->music, m_Muted ? 0.0f : (m_Impl->musicBaseVolume * m_MusicVolume));
    }
    for (auto& v : m_Impl->sfxVoices) {
        if (!v || !v->active) continue;
        const float gain = v->spatial ? ComputeSpatialGain(v->x, v->y, m_ListenerX, m_ListenerY, v->maxDist) : 1.0f;
        ma_sound_set_volume(&v->sound, m_Muted ? 0.0f : (v->baseVolume * m_SfxVolume * gain));
    }
}
