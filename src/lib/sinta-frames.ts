import type { SintaSegment } from "@/lib/api";

export const SINTA_FRAME_COUNT = 60;
export const SINTA_IDLE_FRAME_COUNT = 12;

/** Path WebP 512x640 RGBA transparan untuk nomor frame 1..60. */
export function sintaFrameSrc(frame: number): string {
  const clamped = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(frame) || 1));
  return `/sinta/frames/sinta_${String(clamped).padStart(4, "0")}.webp`;
}

/** Existing 12-frame breathing loop, rendered as static assets at 6 fps. */
export function sintaIdleFrameSrc(frame: number): string {
  const clamped = Math.min(SINTA_IDLE_FRAME_COUNT, Math.max(1, Math.round(frame) || 1));
  return `/sinta/idle/idle_${String(clamped).padStart(4, "0")}.webp`;
}

/** Label singkat konteks ekspresi/gesture (dipakai untuk teks aksesibilitas & status). */
export const SINTA_POSE_LABELS: Record<number, string> = {
  1: "Siap membantu",
  10: "Berkedip",
  11: "Tersenyum ramah",
  18: "Antusias",
  19: "Menjelaskan fokus",
  20: "Menekankan poin",
  21: "Yakin",
  24: "Merenung",
  25: "Penasaran",
  35: "Lega hangat",
  37: "Menjelaskan ramah",
  38: "Menghitung langkah",
  39: "Menekankan aturan penting",
  40: "Menyambut hangat",
  41: "Sedang berpikir",
  42: "Menjelaskan keterbatasan",
  43: "Empati & tulus",
  44: "Mengarahkan ke elemen",
  45: "Setuju & konfirmasi",
  46: "Menyapa hangat",
  47: "Bersemangat",
  48: "Berbicara hangat",
  49: "Mengajak berpikir",
  50: "Mendengarkan pertanyaan",
  51: "Sampai jumpa",
  52: "Meminta maaf",
  55: "Sangat setuju",
  56: "Mengingatkan dengan sopan",
  57: "Menunjukkan fitur",
  58: "Mengajak mencoba",
  59: "Menyemangati",
  60: "Berhasil",
};

/**
 * Siklus animasi idle PRA-AKTIF (saat mengambang tertutup di pojok kanan bawah):
 * tenang, ramah, berkedip lembut, dan langsung melambai saat disentuh/hover.
 */
export const STANDBY_IDLE_CYCLE: Array<{ frame: number; ms: number }> = [
  { frame: 1, ms: 2800 },
  { frame: 10, ms: 160 },
  { frame: 1, ms: 2100 },
  { frame: 11, ms: 2400 },
  { frame: 10, ms: 160 },
  { frame: 1, ms: 1900 },
];

/**
 * Siklus animasi idle SESUDAH AKTIF (panel terbuka & siap menjawab):
 * lebih ekspresif & hangat dibanding pra-aktif.
 */
export const ACTIVE_IDLE_CYCLE: Array<{ frame: number; ms: number }> = [
  { frame: 11, ms: 2400 },
  { frame: 10, ms: 150 },
  { frame: 37, ms: 2600 },
  { frame: 1, ms: 1800 },
  { frame: 10, ms: 150 },
  { frame: 45, ms: 2000 },
];

export const GREETING_SEQUENCE: Array<{ frame: number; ms: number }> = [
  { frame: 46, ms: 750 },
  { frame: 40, ms: 650 },
];

export const LISTENING_CYCLE: Array<{ frame: number; ms: number }> = [
  { frame: 50, ms: 2400 },
  { frame: 11, ms: 1800 },
];

export const THINKING_CYCLE: Array<{ frame: number; ms: number }> = [
  { frame: 41, ms: 1200 },
  { frame: 24, ms: 1000 },
];

/**
 * Tentukan frame Sinta pada waktu `elapsedMs` selama jawaban dibacakan:
 * - Di awal tiap segmen (~1.25s) dan ekor segmen (~0.45s), tampilkan pose gesture konteks
 *   (`segment.pose`) supaya bahasa tubuh berubah jelas sesuai topik kalimat.
 * - Di tengah segmen (kecuali `reducedMotion`), sinkronkan frame mulut 1..10 berdasarkan
 *   `visemes` hasil alignment karakter ElevenLabs (+ kedip natural periodik).
 */
export function resolveSpeakingFrame(params: {
  elapsedMs: number;
  segments: SintaSegment[];
  visemes: Array<[number, number]>;
  reducedMotion: boolean;
}): { frame: number; activeSegment: SintaSegment | null } {
  const { elapsedMs, segments, visemes, reducedMotion } = params;
  const activeSegment =
    segments.find((s) => elapsedMs >= s.start_ms && elapsedMs < s.end_ms) ??
    segments[segments.length - 1] ??
    null;

  const segPose = activeSegment?.pose ?? 37;
  if (reducedMotion || !visemes.length) {
    return { frame: segPose, activeSegment };
  }

  if (activeSegment) {
    const intoSeg = elapsedMs - activeSegment.start_ms;
    const leftSeg = activeSegment.end_ms - elapsedMs;
    const segLen = activeSegment.end_ms - activeSegment.start_ms;
    // Tampilkan gesture konteks pada beat awal kalimat dan transisi akhir kalimat
    const introHold = Math.min(1250, segLen * 0.35);
    const outroHold = segLen > 2400 ? 450 : 0;
    if (intoSeg < introHold || leftSeg < outroHold) {
      return { frame: segPose, activeSegment };
    }
  }

  // Kedip singkat natural tiap ~3.4 detik saat lip-sync
  const blinkPhase = elapsedMs % 3400;
  if (blinkPhase > 3240) {
    return { frame: 10, activeSegment };
  }

  // Binary search viseme terakhir <= elapsedMs
  let lo = 0;
  let hi = visemes.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (visemes[mid][0] <= elapsedMs) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const mouthFrame = visemes[found]?.[1] ?? 1;
  return { frame: mouthFrame >= 1 && mouthFrame <= 10 ? mouthFrame : 1, activeSegment };
}

const preloadedFrames = new Set<number>();
const preloadedIdleFrames = new Set<number>();

export function preloadSintaFrames(frames: number[]): void {
  if (typeof window === "undefined" || typeof Image === "undefined") return;
  for (const raw of frames) {
    const f = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(raw) || 1));
    if (preloadedFrames.has(f)) continue;
    preloadedFrames.add(f);
    const img = new window.Image();
    img.decoding = "async";
    img.src = sintaFrameSrc(f);
  }
}

export function preloadSintaIdleFrames(frames: number[]): void {
  if (typeof window === "undefined" || typeof Image === "undefined") return;
  for (const raw of frames) {
    const f = Math.min(SINTA_IDLE_FRAME_COUNT, Math.max(1, Math.round(raw) || 1));
    if (preloadedIdleFrames.has(f)) continue;
    preloadedIdleFrames.add(f);
    const img = new window.Image();
    img.decoding = "async";
    img.src = sintaIdleFrameSrc(f);
  }
}

export const CORE_PRELOAD_FRAMES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 24, 37, 38, 39, 40, 41, 44, 45, 46, 50, 56, 57];
