/**
 * Perekam mikrofon browser ke format WAV PCM 16-bit mono 16 kHz.
 * Format ini diterima langsung oleh `libvosk.so` (tanpa ffmpeg di server)
 * maupun fallback Groq Whisper.
 */

const TARGET_SAMPLE_RATE = 16_000;

export function downsampleLinear(
  samples: Float32Array,
  sourceRate: number,
  targetRate = TARGET_SAMPLE_RATE
): Float32Array {
  if (sourceRate <= targetRate || samples.length === 0) {
    return samples;
  }
  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = samples[i0] + (samples[i1] - samples[i0]) * frac;
  }
  return out;
}

export function encodeWavPcm16Buffer(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE
): ArrayBuffer {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  const resampled = downsampleLinear(merged, sourceSampleRate, targetSampleRate);
  const sampleRate = sourceSampleRate > targetSampleRate ? targetSampleRate : Math.round(sourceSampleRate);
  const dataBytes = resampled.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (pos: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(pos + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let p = 44;
  for (let i = 0; i < resampled.length; i++) {
    const s = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(p, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    p += 2;
  }
  return buffer;
}

export function encodeWavPcm16(
  chunks: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate = TARGET_SAMPLE_RATE
): Blob {
  return new Blob([encodeWavPcm16Buffer(chunks, sourceSampleRate, targetSampleRate)], {
    type: "audio/wav",
  });
}

export interface SintaMicSession {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export function isMicSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof AudioContext !== "undefined"
  );
}

export async function startSintaMicRecorder(
  onLevel?: (rms: number) => void
): Promise<SintaMicSession> {
  if (!isMicSupported()) {
    throw new Error("Browser ini belum mendukung rekaman mikrofon.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);
  // shortcut: ScriptProcessorNode dipakai agar 0 file AudioWorklet terpisah; cukup untuk rekaman singkat <=20 detik.
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let closed = false;

  processor.onaudioprocess = (event) => {
    if (closed) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    chunks.push(copy);
    if (onLevel) {
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
      onLevel(Math.sqrt(sumSq / Math.max(1, input.length)));
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    processor.onaudioprocess = null;
    try {
      source.disconnect();
      processor.disconnect();
    } catch {
      // Abaikan jika node sudah terputus
    }
    stream.getTracks().forEach((track) => track.stop());
    void audioCtx.close().catch(() => {});
  };

  return {
    async stop() {
      const rate = audioCtx.sampleRate || 48_000;
      cleanup();
      return encodeWavPcm16(chunks, rate, TARGET_SAMPLE_RATE);
    },
    cancel() {
      cleanup();
    },
  };
}
