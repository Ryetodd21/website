import type { SintaSegment } from "@/lib/api";

export type SintaSpeakingStyle = "warm" | "guide" | "happy" | "focus";
export type SintaClipId = "idle" | SintaSpeakingStyle;
export type SintaSheetId =
  | "idle_0"
  | "idle_1"
  | "speak_warm"
  | "speak_guide"
  | "speak_happy"
  | "speak_focus";

export interface SintaSheetSpec {
  id: SintaSheetId;
  cols: number;
  rows: number;
  frames: number;
  src: string;
}

export interface SintaAnimState {
  clip: SintaClipId;
  frame: number;
}

export interface SintaAnimInput {
  wantSpeaking: boolean;
  desiredStyle: SintaSpeakingStyle;
  isClipReady?: (clip: SintaClipId) => boolean;
}

export const SINTA_TILE_WIDTH = 512;
export const SINTA_TILE_HEIGHT = 640;
export const SINTA_FRAME_COUNT = 72;
export const SINTA_IDLE_FRAME_COUNT = 72;
export const SINTA_IDLE_FPS = 24;
export const SINTA_IDLE_FRAME_MS = 1000 / SINTA_IDLE_FPS;
export const SINTA_SPEAKING_STYLES: readonly SintaSpeakingStyle[] = ["warm", "guide", "happy", "focus"];
export const SINTA_SPEAKING_FPS = 24;
export const SINTA_SPEAKING_FRAME_COUNT = 48;
export const SINTA_SPEAKING_FRAME_MS = 1000 / SINTA_SPEAKING_FPS;
export const SINTA_ASSET_VERSION = "20261215d";
export const SINTA_SPEAKING_BEAT_MS = 1150;

export function sintaSheetSrc(sheetId: SintaSheetId): string {
  return `/sinta/sheets/${sheetId}.webp?v=${SINTA_ASSET_VERSION}`;
}

export const SINTA_SHEET_SPECS: Record<SintaSheetId, SintaSheetSpec> = {
  idle_0: { id: "idle_0", cols: 6, rows: 6, frames: 36, src: sintaSheetSrc("idle_0") },
  idle_1: { id: "idle_1", cols: 6, rows: 6, frames: 36, src: sintaSheetSrc("idle_1") },
  speak_warm: { id: "speak_warm", cols: 8, rows: 6, frames: 48, src: sintaSheetSrc("speak_warm") },
  speak_guide: { id: "speak_guide", cols: 8, rows: 6, frames: 48, src: sintaSheetSrc("speak_guide") },
  speak_happy: { id: "speak_happy", cols: 8, rows: 6, frames: 48, src: sintaSheetSrc("speak_happy") },
  speak_focus: { id: "speak_focus", cols: 8, rows: 6, frames: 48, src: sintaSheetSrc("speak_focus") },
};

export function getClipSheets(clip: SintaClipId): SintaSheetId[] {
  if (clip === "idle") return ["idle_0", "idle_1"];
  const safeStyle: SintaSpeakingStyle = SINTA_SPEAKING_STYLES.includes(clip) ? clip : "warm";
  return [`speak_${safeStyle}` as SintaSheetId];
}

export function getClipTileRect(
  clip: SintaClipId,
  frame: number
): { sheetId: SintaSheetId; sx: number; sy: number; sw: number; sh: number } {
  if (clip === "idle") {
    const f = Math.min(SINTA_IDLE_FRAME_COUNT, Math.max(1, Math.round(frame) || 1));
    const sheetId: SintaSheetId = f <= 36 ? "idle_0" : "idle_1";
    const localIdx = f <= 36 ? f - 1 : f - 37;
    const cols = SINTA_SHEET_SPECS[sheetId].cols;
    return {
      sheetId,
      sx: (localIdx % cols) * SINTA_TILE_WIDTH,
      sy: Math.floor(localIdx / cols) * SINTA_TILE_HEIGHT,
      sw: SINTA_TILE_WIDTH,
      sh: SINTA_TILE_HEIGHT,
    };
  }
  const safeStyle: SintaSpeakingStyle = SINTA_SPEAKING_STYLES.includes(clip) ? clip : "warm";
  const sheetId = `speak_${safeStyle}` as SintaSheetId;
  const f = Math.min(SINTA_SPEAKING_FRAME_COUNT, Math.max(1, Math.round(frame) || 1));
  const localIdx = f - 1;
  const cols = SINTA_SHEET_SPECS[sheetId].cols;
  return {
    sheetId,
    sx: (localIdx % cols) * SINTA_TILE_WIDTH,
    sy: Math.floor(localIdx / cols) * SINTA_TILE_HEIGHT,
    sw: SINTA_TILE_WIDTH,
    sh: SINTA_TILE_HEIGHT,
  };
}

/**
 * State machine animasi Hub-and-Spoke 24 FPS yang menjamin seluruh transisi
 * (`idle <-> speak` dan `speak style A <-> speak style B`) melewati Hub Pose tanpa lompatan.
 */
export function stepConnectedSintaAnimation(
  state: SintaAnimState,
  input: SintaAnimInput
): SintaAnimState {
  const ready = input.isClipReady ?? (() => true);
  const pickReadyStyle = (): SintaSpeakingStyle | null => {
    if (ready(input.desiredStyle)) return input.desiredStyle;
    if (ready("warm")) return "warm";
    return SINTA_SPEAKING_STYLES.find((st) => ready(st)) ?? null;
  };

  if (state.clip === "idle") {
    const inBlink = state.frame >= 34 && state.frame <= 38;
    if (input.wantSpeaking && !inBlink) {
      const chosenStyle = pickReadyStyle();
      if (chosenStyle) {
        return { clip: chosenStyle, frame: 1 };
      }
    }
    return { clip: "idle", frame: (state.frame % SINTA_IDLE_FRAME_COUNT) + 1 };
  }

  if (state.frame < SINTA_SPEAKING_FRAME_COUNT) {
    if (input.wantSpeaking) {
      return { clip: state.clip, frame: state.frame + 1 };
    }
    if (state.frame <= 1) {
      return { clip: "idle", frame: 1 };
    }
    if (state.frame < 10) {
      return { clip: state.clip, frame: state.frame - 1 };
    }
    if (state.frame >= 39) {
      return { clip: state.clip, frame: state.frame + 1 };
    }
    return { clip: state.clip, frame: Math.min(39, state.frame + 2) };
  }

  if (input.wantSpeaking) {
    const nextReadyStyle = pickReadyStyle();
    if (nextReadyStyle) {
      return { clip: nextReadyStyle, frame: 1 };
    }
  }
  return { clip: "idle", frame: 1 };
}

/** Path WebP 512x640 RGBA transparan untuk nomor frame 1..72. */
export function sintaFrameSrc(frame: number): string {
  const clamped = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(frame) || 1));
  return `/sinta/frames/sinta_${String(clamped).padStart(4, "0")}.webp?v=${SINTA_ASSET_VERSION}`;
}

/** Poster Frame 1 idle (untuk SSR / initial paint sebelum Canvas sprite sheet siap). */
export function sintaIdleFrameSrc(): string {
  return `/sinta/idle/idle_0001.webp?v=${SINTA_ASSET_VERSION}`;
}

/** URL sprite sheet untuk gaya berbicara tertentu. */
export function sintaSpeakingFrameSrc(style: SintaSpeakingStyle): string {
  const safeStyle: SintaSpeakingStyle = SINTA_SPEAKING_STYLES.includes(style) ? style : "warm";
  return sintaSheetSrc(`speak_${safeStyle}` as SintaSheetId);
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
  61: "Mendengarkan serius",
  62: "Mengangguk paham",
  63: "Tersenyum hangat",
  64: "Menyimak penuh perhatian",
  65: "Mencatat poin",
  66: "Terkejut antusias",
  67: "Ceria & ramah",
  68: "Menemukan ide",
  69: "Mengerti & setuju",
  70: "Bagus sekali",
  71: "Silakan",
  72: "Salam hormat",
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
  { frame: 61, ms: 2200 },
  { frame: 63, ms: 1800 },
  { frame: 62, ms: 1600 },
  { frame: 50, ms: 2000 },
];

export const THINKING_CYCLE: Array<{ frame: number; ms: number }> = [
  { frame: 41, ms: 1200 },
  { frame: 24, ms: 1000 },
];

const GREETING_FRAMES = [46, 40, 12, 36, 71, 72, 11, 13];
const STEP_FRAMES = [38, 37, 19, 44, 57, 20, 13, 68];
const GUIDE_UI_FRAMES = [44, 57, 37, 68, 71, 58, 19, 12];
const RULE_WARNING_FRAMES = [39, 20, 56, 22, 19, 42, 43, 37];
const EMPATHY_FRAMES = [43, 42, 52, 48, 35, 37, 11, 72];
const APPRECIATION_FRAMES = [45, 69, 70, 67, 47, 55, 59, 60, 12, 14, 36, 72];
const THINK_CURIOUS_FRAMES = [68, 49, 25, 23, 41, 19, 37, 44];
const CONFIDENT_FRAMES = [21, 20, 39, 37, 45, 69, 70, 57];
const DEFAULT_WARM_FRAMES = [37, 13, 12, 40, 44, 45, 48, 57, 71, 69, 11];

/**
 * Pilih kolam kandidat pose 1..72 yang selaras dengan emosi, pose pembuka, dan teks kalimat.
 * Menghindari ekspresi negatif ekstrem agar persona Sinta tetap ramah dan fokus membantu staf.
 */
export function getSegmentCandidateFrames(
  segment: Pick<SintaSegment, "pose" | "emo" | "text">
): number[] {
  const basePose = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(segment.pose) || 37));
  const emo = (segment.emo || "warm").toLowerCase().trim();
  const txt = (segment.text || "").toLowerCase();

  let pool: number[];
  if ([40, 46, 58, 71, 72].includes(basePose) || /\b(halo|selamat|hai|salam|silakan|mari)\b/.test(txt)) {
    pool = GREETING_FRAMES;
  } else if (basePose === 38 || /\b(pertama|kedua|ketiga|langkah|tahap|cara|pilih|klik|buka)\b/.test(txt)) {
    pool = STEP_FRAMES;
  } else if ([44, 57, 58].includes(basePose) || /\b(tombol|menu|tab|kartu|grafik|halaman|bagian|fitur|filter|lihat)\b/.test(txt)) {
    pool = GUIDE_UI_FRAMES;
  } else if (
    [39, 56, 20, 22].includes(basePose) ||
    /\b(penting|jangan|batasan|perhatikan|wajib|hanya|peringatan|gagal|error|dijeda|training)\b/.test(txt) ||
    txt.includes("tidak boleh")
  ) {
    pool = RULE_WARNING_FRAMES;
  } else if ([42, 43, 52].includes(basePose) || /\b(maaf|belum|kendala|terputus|kosong|tenang|bantuan)\b/.test(txt)) {
    pool = EMPATHY_FRAMES;
  } else if (
    [45, 47, 51, 55, 59, 60, 67, 69, 70].includes(basePose) ||
    emo === "happy" ||
    emo === "excited" ||
    /\b(berhasil|bagus|selesai|siap|semoga|setuju|tepat|mudah)\b/.test(txt) ||
    txt.includes("terima kasih") ||
    txt.includes("sampai jumpa")
  ) {
    pool = APPRECIATION_FRAMES;
  } else if (
    [23, 24, 25, 41, 49, 68].includes(basePose) ||
    emo === "curious" ||
    /\?|(\b(mengapa|kenapa|arti|beda|analisis|pca|klaster|skor)\b)|apa itu/.test(txt)
  ) {
    pool = THINK_CURIOUS_FRAMES;
  } else if (emo === "confident") {
    pool = CONFIDENT_FRAMES;
  } else {
    pool = DEFAULT_WARM_FRAMES;
  }

  return Array.from(new Set([basePose, ...pool]));
}

export function getSegmentSpeakingStyles(
  segment: Pick<SintaSegment, "pose" | "emo" | "text">
): SintaSpeakingStyle[] {
  const basePose = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(segment.pose) || 37));
  const emo = (segment.emo || "warm").toLowerCase().trim();
  const txt = (segment.text || "").toLowerCase();

  if (
    [40, 45, 46, 47, 51, 55, 58, 59, 60, 67, 69, 70, 71, 72].includes(basePose) ||
    emo === "happy" ||
    emo === "excited" ||
    /\b(halo|selamat|hai|salam|silakan|mari|berhasil|bagus|selesai|siap|semoga|setuju|tepat|mudah)\b/.test(txt) ||
    txt.includes("terima kasih") ||
    txt.includes("sampai jumpa")
  ) {
    return ["happy", "warm", "guide"];
  }
  if (
    [38, 44, 57].includes(basePose) ||
    /\b(pertama|kedua|ketiga|langkah|tahap|cara|pilih|klik|buka|tombol|menu|tab|kartu|grafik|halaman|bagian|fitur|filter|lihat)\b/.test(
      txt
    )
  ) {
    return ["guide", "warm", "focus"];
  }
  if (
    [20, 21, 22, 23, 24, 25, 39, 41, 49, 56, 68].includes(basePose) ||
    emo === "curious" ||
    emo === "confident" ||
    /\b(penting|jangan|batasan|perhatikan|wajib|hanya|peringatan|gagal|error|dijeda|training|mengapa|kenapa|arti|beda|analisis|pca|klaster|skor)\b/.test(
      txt
    ) ||
    txt.includes("tidak boleh") ||
    txt.includes("apa itu") ||
    txt.includes("?")
  ) {
    return ["focus", "guide", "warm"];
  }
  if ([42, 43, 52].includes(basePose) || /\b(maaf|belum|kendala|terputus|kosong|tenang|bantuan)\b/.test(txt)) {
    return ["warm", "focus", "guide"];
  }
  return ["warm", "guide", "happy"];
}

function mixBeatHash(seed: number, segIndex: number, beat: number): number {
  let h = (seed ^ ((segIndex + 1) * 0x9e3779b1) ^ ((beat + 1) * 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Tentukan frame & klip bicara 24 FPS Sinta pada waktu `elapsedMs` selama jawaban dibacakan:
 * tiap kalimat memakai klip gaya bicara yang selaras konteks dan bertukar deterministik tiap siklus 2,0 detik.
 */
export function resolveSpeakingFrame(params: {
  elapsedMs: number;
  segments: SintaSegment[];
  visemes?: Array<[number, number]>;
  reducedMotion?: boolean;
  seed?: number;
}): {
  frame: number;
  activeSegment: SintaSegment | null;
  speakingClip: { style: SintaSpeakingStyle; frame: number } | null;
} {
  const { elapsedMs, segments, reducedMotion = false, seed = 0 } = params;
  let segIndex = segments.findIndex((s) => elapsedMs >= s.start_ms && elapsedMs < s.end_ms);
  if (segIndex < 0 && segments.length > 0) {
    segIndex = segments.length - 1;
  }
  const activeSegment = segIndex >= 0 ? segments[segIndex] : null;
  const basePose = Math.min(SINTA_FRAME_COUNT, Math.max(1, Math.round(activeSegment?.pose ?? 37) || 37));

  if (!activeSegment || reducedMotion) {
    return { frame: basePose, activeSegment, speakingClip: null };
  }

  const localElapsed = Math.max(0, elapsedMs - activeSegment.start_ms);
  const beatIndex = Math.max(0, Math.floor(localElapsed / SINTA_SPEAKING_BEAT_MS));
  const pool = getSegmentCandidateFrames(activeSegment);
  let frame = basePose;
  for (let b = 1; b <= beatIndex; b++) {
    const choices = pool.filter((candidate) => candidate !== frame);
    if (choices.length === 0) break;
    const idx = mixBeatHash(seed, segIndex, b) % choices.length;
    frame = choices[idx];
  }

  const clipFrame =
    (Math.floor((Math.max(0, elapsedMs) * SINTA_SPEAKING_FPS) / 1000) % SINTA_SPEAKING_FRAME_COUNT) + 1;
  const cycleMs = SINTA_SPEAKING_FRAME_COUNT * SINTA_SPEAKING_FRAME_MS;
  const cycleIndex = Math.max(0, Math.floor(localElapsed / cycleMs));
  const styles = getSegmentSpeakingStyles(activeSegment);
  let style: SintaSpeakingStyle = styles[0] ?? "warm";
  for (let b = 1; b <= cycleIndex; b++) {
    const choices = styles.filter((candidate) => candidate !== style);
    if (choices.length === 0) break;
    const idx = mixBeatHash(seed ^ 0x51a7a, segIndex, b) % choices.length;
    style = choices[idx];
  }

  return { frame, activeSegment, speakingClip: { style, frame: clipFrame } };
}

const preloadedFrames = new Set<number>();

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

export const CORE_PRELOAD_FRAMES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 24, 37, 38, 39, 40, 41, 44, 45, 46, 50, 56, 57, 61, 62, 63];
