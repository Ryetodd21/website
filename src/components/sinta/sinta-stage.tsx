"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  getClipSheets,
  getClipTileRect,
  SINTA_IDLE_FRAME_MS,
  SINTA_SHEET_SPECS,
  SINTA_SPEAKING_STYLES,
  SINTA_TILE_HEIGHT,
  SINTA_TILE_WIDTH,
  type SintaAnimState,
  type SintaClipId,
  type SintaSheetId,
  type SintaSpeakingStyle,
  sintaFrameSrc,
  sintaIdleFrameSrc,
  stepConnectedSintaAnimation,
} from "@/lib/sinta-frames";
import { cn } from "@/lib/utils";

interface LoadedSheet {
  source: CanvasImageSource;
}

const sheetCache = new Map<SintaSheetId, LoadedSheet>();
const sheetPromises = new Map<SintaSheetId, Promise<LoadedSheet | null>>();

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

export function isClipReady(clip: SintaClipId): boolean {
  return getClipSheets(clip).every((id) => sheetCache.has(id));
}

export function loadSintaSheet(sheetId: SintaSheetId): Promise<LoadedSheet | null> {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return Promise.resolve(null);
  }
  const cached = sheetCache.get(sheetId);
  if (cached) return Promise.resolve(cached);

  const pending = sheetPromises.get(sheetId);
  if (pending) return pending;

  const spec = SINTA_SHEET_SPECS[sheetId];
  const promise = new Promise<LoadedSheet | null>((resolve) => {
    const img = new window.Image();
    img.decoding = "async";
    img.onload = async () => {
      try {
        if (typeof img.decode === "function") {
          await img.decode().catch(() => {});
        }
        let source: CanvasImageSource = img;
        if (typeof createImageBitmap === "function") {
          try {
            source = await createImageBitmap(img);
          } catch {
            source = img;
          }
        }
        const entry: LoadedSheet = { source };
        sheetCache.set(sheetId, entry);
        resolve(entry);
      } catch {
        const entry: LoadedSheet = { source: img };
        sheetCache.set(sheetId, entry);
        resolve(entry);
      }
    };
    img.onerror = () => {
      sheetPromises.delete(sheetId);
      resolve(null);
    };
    img.src = spec.src;
  });

  sheetPromises.set(sheetId, promise);
  return promise;
}

export function preloadIdleSheets(): void {
  void loadSintaSheet("idle_0");
  void loadSintaSheet("idle_1");
}

export function preloadSpeakingSheets(priorityStyle?: SintaSpeakingStyle): void {
  if (typeof window === "undefined" || typeof Image === "undefined") return;
  const orderedStyles = Array.from(
    new Set<SintaSpeakingStyle>([
      ...(priorityStyle ? [priorityStyle] : []),
      ...SINTA_SPEAKING_STYLES,
    ])
  );
  orderedStyles.forEach((style, idx) => {
    const [sheetId] = getClipSheets(style);
    if (!sheetId) return;
    if (idx === 0 || (idx === 1 && style === "warm")) {
      void loadSintaSheet(sheetId);
    } else {
      setTimeout(() => {
        void loadSintaSheet(sheetId);
      }, idx * 220);
    }
  });
}

export interface SintaStageProps {
  active: boolean;
  wantSpeaking: boolean;
  desiredStyle: SintaSpeakingStyle;
  reducedMotion: boolean;
  fallbackFrame: number;
  alt: string;
  className?: string;
}

/**
 * Panggung karakter Sinta berbasis WebP Sprite Sheet + Canvas 24 FPS GPU blit.
 * Berjalan pada fixed-timestep accumulator 24 FPS tanpa memicu React re-render per frame.
 */
export function SintaStage({
  active,
  wantSpeaking,
  desiredStyle,
  reducedMotion,
  fallbackFrame,
  alt,
  className,
}: SintaStageProps) {
  const [canvasReady, setCanvasReady] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animRef = useRef<SintaAnimState>({ clip: "idle", frame: 1 });
  const wantSpeakingRef = useRef(wantSpeaking);
  const desiredStyleRef = useRef<SintaSpeakingStyle>(desiredStyle);
  const drawnOnceRef = useRef(false);

  useEffect(() => {
    wantSpeakingRef.current = wantSpeaking;
    desiredStyleRef.current = desiredStyle;
  }, [wantSpeaking, desiredStyle]);

  useEffect(() => {
    if (!active || reducedMotion || typeof requestAnimationFrame !== "function") {
      drawnOnceRef.current = false;
      return;
    }

    preloadIdleSheets();
    let cancelled = false;
    let rafId = 0;
    let lastTime = nowMs();
    let acc = 0;
    let lastDrawnClip = "";
    let lastDrawnFrame = -1;

    const tryDrawCurrent = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const cur = animRef.current;
      const rect = getClipTileRect(cur.clip, cur.frame);
      const sheet = sheetCache.get(rect.sheetId);
      if (!sheet) return;

      if (lastDrawnClip === cur.clip && lastDrawnFrame === cur.frame) return;
      ctx.clearRect(0, 0, SINTA_TILE_WIDTH, SINTA_TILE_HEIGHT);
      ctx.drawImage(
        sheet.source,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        0,
        0,
        SINTA_TILE_WIDTH,
        SINTA_TILE_HEIGHT
      );
      lastDrawnClip = cur.clip;
      lastDrawnFrame = cur.frame;
      if (!drawnOnceRef.current) {
        drawnOnceRef.current = true;
        setCanvasReady(true);
      }
    };

    const tick = (now?: number) => {
      if (cancelled) return;
      const curNow = typeof now === "number" ? now : nowMs();
      const dt = Math.min(100, Math.max(0, curNow - lastTime));
      lastTime = curNow;
      acc += dt;

      let steps = 0;
      while (acc >= SINTA_IDLE_FRAME_MS && steps < 3) {
        acc -= SINTA_IDLE_FRAME_MS;
        animRef.current = stepConnectedSintaAnimation(animRef.current, {
          wantSpeaking: wantSpeakingRef.current,
          desiredStyle: desiredStyleRef.current,
          isClipReady,
        });
        steps += 1;
      }
      if (acc >= SINTA_IDLE_FRAME_MS) {
        acc = 0;
      }

      tryDrawCurrent();
      rafId = requestAnimationFrame(tick);
    };

    tryDrawCurrent();
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [active, reducedMotion]);

  const showCanvas = active && !reducedMotion && canvasReady;
  const fallbackSrc =
    !reducedMotion && !wantSpeaking ? sintaIdleFrameSrc() : sintaFrameSrc(fallbackFrame);

  return (
    <span className="relative block h-full w-full">
      <Image
        src={fallbackSrc}
        alt={alt}
        width={SINTA_TILE_WIDTH}
        height={SINTA_TILE_HEIGHT}
        unoptimized
        className={cn(className, showCanvas && "opacity-0")}
      />
      <canvas
        ref={canvasRef}
        width={SINTA_TILE_WIDTH}
        height={SINTA_TILE_HEIGHT}
        aria-hidden="true"
        // `className` dari pemanggil membawa `relative` (untuk poster img) sehingga harus
        // diletakkan lebih dulu agar `absolute inset-0` milik canvas yang menang saat digabung `cn`.
        className={cn(className, "pointer-events-none absolute inset-0", !showCanvas && "hidden")}
      />
    </span>
  );
}
