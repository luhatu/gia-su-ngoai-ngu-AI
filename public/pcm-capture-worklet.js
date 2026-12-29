class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.chunkSize = 1600; // ~100ms at 16kHz
    this.outBuffer = new Int16Array(this.chunkSize);
    this.outIndex = 0;
    this.resamplePos = 0;
    this.sumSq = 0;
    this.muted = false;

    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'mute') {
        this.muted = Boolean(event.data.value);
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0] || input[0].length === 0) {
      return true;
    }

    const channel = input[0];
    if (this.muted) {
      this.port.postMessage({ rms: 0, muted: true });
      return true;
    }

    const ratio = sampleRate / this.targetRate;

    if (ratio === 1) {
      for (let i = 0; i < channel.length; i++) {
        this.pushSample(channel[i]);
      }
    } else {
      while (this.resamplePos < channel.length) {
        const idx = Math.floor(this.resamplePos);
        const frac = this.resamplePos - idx;
        const s0 = channel[idx];
        const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
        const interpolated = s0 + (s1 - s0) * frac;
        this.pushSample(interpolated);
        this.resamplePos += ratio;
      }
      this.resamplePos -= channel.length;
    }

    return true;
  }

  pushSample(sample) {
    const clamped = Math.max(-1, Math.min(1, sample));
    this.sumSq += clamped * clamped;
    this.outBuffer[this.outIndex++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

    if (this.outIndex >= this.chunkSize) {
      const rms = Math.sqrt(this.sumSq / this.chunkSize);
      const payload = new Int16Array(this.outBuffer);
      this.port.postMessage({ pcm: payload.buffer, rms }, [payload.buffer]);
      this.outIndex = 0;
      this.sumSq = 0;
    }
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
