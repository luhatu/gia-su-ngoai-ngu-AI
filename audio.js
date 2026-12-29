export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const byteLength = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function int16ToFloat32(pcm16) {
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    out[i] = pcm16[i] < 0 ? pcm16[i] / 0x8000 : pcm16[i] / 0x7fff;
  }
  return out;
}

export class PcmStreamPlayer {
  constructor(callbacks = {}) {
    this.ctx = null;
    this.analyser = null;
    this.timeData = new Float32Array(512);
    this.activeSources = new Set();
    this.nextStartTime = 0;
    this.onPlaying = callbacks.onPlaying || null;
    this.onIdle = callbacks.onIdle || null;
    this.modelSampleRate = 24000;
  }

  init() {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      try {
        this.ctx = new AudioCtx({ sampleRate: this.modelSampleRate });
      } catch {
        this.ctx = new AudioCtx();
      }
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.timeData = new Float32Array(this.analyser.fftSize);
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  get sampleRate() {
    return this.ctx ? this.ctx.sampleRate : 0;
  }

  get isPlaying() {
    return this.activeSources.size > 0;
  }

  async resume() {
    const ctx = this.init();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  enqueueBase64Pcm(base64, mimeType) {
    const ctx = this.init();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const pcm16 = base64ToInt16Array(base64);
    if (pcm16.length === 0) return;

    const rateMatch = typeof mimeType === 'string' ? mimeType.match(/rate=(\d+)/) : null;
    const chunkRate = rateMatch ? Number(rateMatch[1]) : this.modelSampleRate;
    const floats = int16ToFloat32(pcm16);

    const buffer = ctx.createBuffer(1, floats.length, chunkRate);
    buffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser || ctx.destination);

    const now = ctx.currentTime;
    const startAt = this.nextStartTime > now + 0.01 ? this.nextStartTime : now + 0.04;
    this.nextStartTime = startAt + buffer.duration;

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasEmpty && this.onPlaying) {
      this.onPlaying();
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.nextStartTime = 0;
        if (this.onIdle) this.onIdle();
      }
    };

    source.start(startAt);
  }

  stopAll() {
    const count = this.activeSources.size;
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Đã dừng trước đó
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (this.onIdle) this.onIdle();
    return count;
  }

  getOutputRms() {
    if (!this.analyser || this.activeSources.size === 0) return 0;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      sumSq += this.timeData[i] * this.timeData[i];
    }
    return Math.sqrt(sumSq / this.timeData.length);
  }

  async dispose() {
    this.stopAll();
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        await this.ctx.close();
      } catch {
        // Bỏ qua lỗi đóng
      }
    }
    this.ctx = null;
    this.analyser = null;
  }
}
