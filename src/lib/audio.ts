/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const byteLength = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export function int16ToFloat32(pcm16: Int16Array): Float32Array {
  const out = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    out[i] = pcm16[i] < 0 ? pcm16[i] / 0x8000 : pcm16[i] / 0x7fff;
  }
  return out;
}

export class PcmStreamPlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private timeData: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(512 * 4));
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private onIdle?: () => void;
  private onPlaying?: () => void;
  private readonly modelSampleRate = 24000;

  constructor(callbacks?: { onPlaying?: () => void; onIdle?: () => void }) {
    this.onPlaying = callbacks?.onPlaying;
    this.onIdle = callbacks?.onIdle;
  }

  public init(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.ctx = new AudioCtx({ sampleRate: this.modelSampleRate });
      } catch {
        this.ctx = new AudioCtx();
      }
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.timeData = new Float32Array(new ArrayBuffer(this.analyser.fftSize * 4));
      this.analyser.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public get sampleRate(): number {
    return this.ctx?.sampleRate ?? 0;
  }

  public async resume(): Promise<void> {
    const ctx = this.init();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
  }

  public enqueueBase64Pcm(base64: string, mimeType?: string): void {
    const ctx = this.init();
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const pcm16 = base64ToInt16Array(base64);
    if (pcm16.length === 0) return;

    const rateMatch = mimeType?.match(/rate=(\d+)/);
    const chunkRate = rateMatch ? Number(rateMatch[1]) : this.modelSampleRate;
    const floats = int16ToFloat32(pcm16);

    const buffer = ctx.createBuffer(1, floats.length, chunkRate);
    buffer.getChannelData(0).set(floats);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser ?? ctx.destination);

    const now = ctx.currentTime;
    const startAt = this.nextStartTime > now + 0.01 ? this.nextStartTime : now + 0.04;
    this.nextStartTime = startAt + buffer.duration;

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasEmpty) {
      this.onPlaying?.();
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.nextStartTime = 0;
        this.onIdle?.();
      }
    };

    source.start(startAt);
  }

  public stopAll(): number {
    const count = this.activeSources.size;
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped.
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.onIdle?.();
    return count;
  }

  public getOutputRms(): number {
    if (!this.analyser || this.activeSources.size === 0) return 0;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sumSq = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      sumSq += this.timeData[i] * this.timeData[i];
    }
    return Math.sqrt(sumSq / this.timeData.length);
  }

  public get isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  public async dispose(): Promise<void> {
    this.stopAll();
    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        await this.ctx.close();
      } catch {
        // Ignore close errors.
      }
    }
    this.ctx = null;
    this.analyser = null;
  }
}
