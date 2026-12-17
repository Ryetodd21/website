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

export interface SintaBrowserSpeechSession {
  stop: () => void;
  cancel: () => void;
}

interface BrowserSpeechAlternative {
  readonly transcript: string;
}

interface BrowserSpeechResult {
  readonly isFinal: boolean;
  readonly 0: BrowserSpeechAlternative;
}

interface BrowserSpeechResultList {
  readonly length: number;
  readonly [index: number]: BrowserSpeechResult;
}

interface BrowserSpeechRecognitionEvent {
  readonly results: BrowserSpeechResultList;
}

interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

type SpeechWindow = Window & {
  SpeechRecognition?: BrowserSpeechRecognitionCtor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
};

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isBrowserSpeechSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

function mapSpeechErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Izin mikrofon atau layanan ucapan browser ditolak.";
    case "audio-capture":
      return "Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.";
    case "no-speech":
      return "Suara belum terdengar jelas. Coba bicara lebih dekat ke mikrofon.";
    case "network":
      return "Layanan transkripsi browser tidak terhubung ke jaringan.";
    case "aborted":
      return "";
    default:
      return "Pengenalan suara browser gagal dijalankan.";
  }
}

export function startBrowserSpeechRecognition(options: {
  lang: "id" | "en-us";
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: string, message: string) => void;
  onEnd?: () => void;
}): SintaBrowserSpeechSession {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    throw new Error("Browser ini belum mendukung Web Speech API.");
  }

  const rec = new Ctor();
  rec.lang = options.lang === "en-us" ? "en-US" : "id-ID";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  let finalText = "";
  let latestCombined = "";
  let settled = false;
  let cancelled = false;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSilence = () => {
    if (silenceTimer !== null) {
      clearTimeout(silenceTimer);
      silenceTimer = null;
    }
  };

  rec.onresult = (event) => {
    if (cancelled || settled) return;
    let builtFinal = "";
    let builtInterim = "";
    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      const transcript = res?.[0]?.transcript ?? "";
      if (res?.isFinal) {
        builtFinal += transcript + " ";
      } else {
        builtInterim += transcript + " ";
      }
    }
    finalText = builtFinal.trim();
    latestCombined = `${builtFinal}${builtInterim}`.replace(/\s+/g, " ").trim();
    options.onInterim?.(latestCombined);

    clearSilence();
    if (finalText) {
      silenceTimer = setTimeout(() => {
        silenceTimer = null;
        if (!cancelled && !settled) {
          try {
            rec.stop();
          } catch {
            // Abaikan jika sesi sudah berhenti
          }
        }
      }, 1600);
    }
  };

  rec.onerror = (event) => {
    clearSilence();
    if (cancelled || settled) return;
    const code = event?.error || "unknown";
    if (code === "aborted") return;
    settled = true;
    const msg = mapSpeechErrorMessage(code);
    options.onError(code, msg || "Pengenalan suara browser gagal dijalankan.");
  };

  rec.onend = () => {
    clearSilence();
    if (cancelled || settled) return;
    settled = true;
    const text = (finalText || latestCombined).trim();
    options.onFinal(text);
    options.onEnd?.();
  };

  rec.start();

  return {
    stop() {
      clearSilence();
      if (cancelled || settled) return;
      const finishWithLatest = () => {
        if (cancelled || settled) return;
        settled = true;
        options.onFinal((finalText || latestCombined).trim());
        options.onEnd?.();
      };
      try {
        rec.stop();
      } catch {
        // Jika browser sudah menghentikan recognition, selesaikan langsung dengan teks terakhir
        finishWithLatest();
        return;
      }
      // `onend` bisa terpanggil sinkron di dalam `stop()`; jangan pasang timer
      // bila sesi sudah selesai.
      if (settled) return;
      // Sebagian browser tidak pernah memicu `onend` setelah `stop()` (mis. sesi
      // yang macet), yang membuat UI tersangkut "Merekam". Selesaikan dengan
      // teks terakhir agar status selalu pulih.
      silenceTimer = setTimeout(() => {
        silenceTimer = null;
        finishWithLatest();
      }, 1200);
    },
    cancel() {
      cancelled = true;
      settled = true;
      clearSilence();
      try {
        rec.abort();
      } catch {
        // Abaikan jika sesi sudah berhenti
      }
    },
  };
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

  let audioCtx: AudioContext;
  let source: MediaStreamAudioSourceNode;
  let processor: ScriptProcessorNode;
  try {
    audioCtx = new AudioContext();
    source = audioCtx.createMediaStreamSource(stream);
    // shortcut: ScriptProcessorNode dipakai agar 0 file AudioWorklet terpisah; cukup untuk rekaman singkat <=20 detik.
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
  } catch (err) {
    // Tanpa ini track mikrofon tetap hidup (indikator rekaman browser menyala)
    // meski sesi gagal dibuat dan tidak pernah bisa di-cancel.
    stream.getTracks().forEach((track) => track.stop());
    throw err;
  }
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
