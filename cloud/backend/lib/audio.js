const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.flac']);

const AUDIO_MIME = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
};

function isValidAudioBuffer(filename, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.wav')) {
    return buf.length >= 44
      && buf.toString('ascii', 0, 4) === 'RIFF'
      && buf.toString('ascii', 8, 12) === 'WAVE';
  }
  if (lower.endsWith('.mp3')) {
    // ID3 tag header or MPEG audio frame sync (11 set bits)
    if (buf.toString('ascii', 0, 3) === 'ID3') return true;
    for (let i = 0; i < Math.min(buf.length - 1, 256); i++) {
      if (buf[i] === 0xFF && (buf[i + 1] & 0xE0) === 0xE0) return true;
    }
    return false;
  }
  if (lower.endsWith('.flac')) {
    return buf.toString('ascii', 0, 4) === 'fLaC';
  }
  return false;
}

// Synthesize a clean 16-bit mono PCM WAV buffer (22050 Hz) for starter template SFX
function buildWav(samples, sampleRate = 22050) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 4, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 4, 'ascii');
  buf.write('fmt ', 12, 4, 'ascii');
  buf.writeUInt32LE(16, 16);        // PCM chunk size
  buf.writeUInt16LE(1, 20);         // PCM format
  buf.writeUInt16LE(1, 22);         // Mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buf.writeUInt16LE(2, 32);         // Block align
  buf.writeUInt16LE(16, 34);        // Bits per sample
  buf.write('data', 36, 4, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buf;
}

function synthTone(durationSec, fn, sampleRate = 22050) {
  const n = Math.max(1, Math.floor(durationSec * sampleRate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const progress = i / n;
    out[i] = fn(t, progress);
  }
  return buildWav(out, sampleRate);
}

let cachedSfx = null;

function getRetroSfxBuffers() {
  if (cachedSfx) return cachedSfx;

  // Deterministic pseudo-noise helper
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  cachedSfx = {
    'coin.wav': synthTone(0.22, (t, p) => {
      const freq = t < 0.075 ? 987.77 : 1318.51; // B5 -> E6
      const env = Math.pow(1 - p, 1.4) * 0.45;
      return Math.sin(2 * Math.PI * freq * t) * env;
    }),
    'jump.wav': synthTone(0.16, (t, p) => {
      const freq = 220 + 460 * p;
      const env = (1 - p) * 0.35;
      const s = Math.sin(2 * Math.PI * freq * t);
      return (s >= 0 ? 0.6 : -0.6) * env * 0.65 + s * env * 0.35;
    }),
    'laser.wav': synthTone(0.15, (t, p) => {
      const freq = 1050 * Math.pow(0.18, p);
      const env = Math.pow(1 - p, 1.3) * 0.38;
      return Math.sin(2 * Math.PI * freq * t) * env;
    }),
    'hit.wav': synthTone(0.14, (t, p) => {
      const env = Math.pow(1 - p, 2.2) * 0.52;
      const tone = Math.sin(2 * Math.PI * (140 - 95 * p) * t);
      return (tone * 0.55 + rand() * 0.45) * env;
    }),
    'boost.wav': synthTone(0.24, (t, p) => {
      const freq = 260 + 540 * Math.sin(p * Math.PI * 0.85);
      const env = Math.sin(p * Math.PI) * 0.34;
      return (Math.sin(2 * Math.PI * freq * t) * 0.7 + rand() * 0.25) * env;
    }),
    'pickup.wav': synthTone(0.26, (t, p) => {
      const freq = t < 0.09 ? 523.25 : t < 0.17 ? 659.25 : 783.99; // C5 E5 G5
      const env = (1 - p * 0.85) * 0.4;
      return Math.sin(2 * Math.PI * freq * t) * env;
    }),
    'win.wav': synthTone(0.44, (t, p) => {
      const freq = t < 0.1 ? 523.25 : t < 0.2 ? 659.25 : t < 0.3 ? 783.99 : 1046.5;
      const env = Math.pow(1 - p * 0.85, 1.2) * 0.42;
      return Math.sin(2 * Math.PI * freq * t) * env;
    }),
  };
  return cachedSfx;
}

module.exports = {
  AUDIO_EXTENSIONS,
  AUDIO_MIME,
  isValidAudioBuffer,
  getRetroSfxBuffers,
};
