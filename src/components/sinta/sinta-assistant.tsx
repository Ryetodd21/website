"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Copy,
  Loader2,
  MessageCircleQuestion,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import {
  askSinta,
  getSintaCatalog,
  synthesizeSintaTts,
  transcribeSintaSpeech,
  type SintaAskResponse,
  type SintaAsrAvailability,
  type SintaAsrLang,
  type SintaCatalogItem,
  type SintaSegment,
} from "@/lib/api";
import { startSintaMicRecorder, type SintaMicSession } from "@/lib/sinta-audio";
import { useUserProfile } from "@/lib/user-profile";
import { STAFF_ROLES } from "@/components/auth/role-gate";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  ACTIVE_IDLE_CYCLE,
  CORE_PRELOAD_FRAMES,
  GREETING_SEQUENCE,
  LISTENING_CYCLE,
  preloadSintaFrames,
  preloadSintaIdleFrames,
  resolveSpeakingFrame,
  SINTA_IDLE_FRAME_MS,
  SINTA_POSE_LABELS,
  sintaFrameSrc,
  sintaIdleFrameSrc,
  STANDBY_IDLE_CYCLE,
  THINKING_CYCLE,
} from "@/lib/sinta-frames";
import { cn } from "@/lib/utils";

const ReactMarkdown = lazy(() => import("react-markdown"));

interface SintaMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  answer?: SintaAskResponse;
}

interface PlaybackData {
  messageId: string;
  audioUrl: string | null;
  spokenText: string;
  emo: string;
  durationMs: number;
  segments: SintaSegment[];
  visemes: Array<[number, number]>;
}

const ROUTE_LABELS: Record<string, string> = {
  "/dashboard": "Ringkasan",
  "/monitoring": "Pemantauan",
  "/students": "Mahasiswa",
  "/logs": "Riwayat Aktivitas",
  "/reports": "Laporan",
  "/akademik": "Akademik",
  "/models": "Model Analisis",
  "/settings": "Pengaturan",
  "/profile": "Akun Saya",
  "/dashboard/changelog": "Changelog",
};

const FALLBACK_QUICK_TOPICS: SintaCatalogItem[] = [
  { id: "sinta_intro", domain: "sinta", route: "*", category: "guide", title: "Apa saja yang bisa Sinta bantu?" },
  { id: "dashboard_overview", domain: "dashboard", route: "/dashboard", category: "page", title: "Fungsi halaman Ringkasan" },
  { id: "concept_cluster_badge", domain: "concepts", route: "*", category: "badge", title: "Arti Badge Klaster & nomor klaster" },
  { id: "concept_three_concepts", domain: "concepts", route: "*", category: "concept", title: "Beda Screen Time, Jadwal & Geofence" },
];

const CATEGORY_LABELS: Record<string, string> = {
  page: "Halaman",
  card: "Kartu",
  chart: "Grafik",
  button: "Tombol",
  badge: "Badge",
  filter: "Filter",
  tab: "Tab",
  dialog: "Dialog",
  concept: "Konsep",
  guide: "Panduan",
};

function base64ToAudioBlobUrl(base64: string, contentType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: contentType || "audio/mpeg" });
  return URL.createObjectURL(blob);
}

export function SintaAssistant() {
  const pathname = usePathname() || "/dashboard";
  const { profile } = useUserProfile();
  const isStaff = STAFF_ROLES.includes(profile.role.toLowerCase().trim());

  const [isOpen, setIsOpen] = useState(false);
  const [launcherHovered, setLauncherHovered] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const [catalog, setCatalog] = useState<SintaCatalogItem[]>(FALLBACK_QUICK_TOPICS);
  const [asrAvail, setAsrAvail] = useState<SintaAsrAvailability | null>(null);
  const [liveTtsEnabled, setLiveTtsEnabled] = useState(true);
  const [trainingActive, setTrainingActive] = useState(false);
  const [asrLang, setAsrLang] = useState<SintaAsrLang>("id");
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceDraft, setVoiceDraft] = useState<{ text: string; engine: string; lang: SintaAsrLang } | null>(null);
  const [messages, setMessages] = useState<SintaMessage[]>([]);
  const [input, setInput] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [frame, setFrame] = useState<number>(1);
  const [idleFrame, setIdleFrame] = useState<number>(1);
  const [poseCaption, setPoseCaption] = useState<string>("Siap membantu");
  const [greetingActive, setGreetingActive] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isTypingInput, setIsTypingInput] = useState(false);

  const aliveRef = useRef(true);
  const askAbortRef = useRef<AbortController | null>(null);
  const asrAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const micSessionRef = useRef<SintaMicSession | null>(null);
  const recordTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordMaxRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSendRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const rafRef = useRef<number | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const msgSeqRef = useRef(0);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const isLoading = pendingQuestion !== null;
  const isSpeaking = speakingMessageId !== null;
  const pageTitle = ROUTE_LABELS[pathname] ?? "Workspace Staf";
  const canRunIdleLoop =
    isStaff &&
    !isSpeaking &&
    !greetingActive &&
    !reducedMotion &&
    !(isOpen && (isLoading || isTranscribing || isRecording || isTypingInput));

  const stopPlayback = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    setSpeakingMessageId(null);
  }, []);

  // Hormati prefers-reduced-motion secara reaktif
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const clearVoiceTimers = useCallback(() => {
    if (recordTickRef.current !== null) {
      clearInterval(recordTickRef.current);
      recordTickRef.current = null;
    }
    if (recordMaxRef.current !== null) {
      clearTimeout(recordMaxRef.current);
      recordMaxRef.current = null;
    }
    if (autoSendRef.current !== null) {
      clearTimeout(autoSendRef.current);
      autoSendRef.current = null;
    }
  }, []);

  const cancelMicAndAsr = useCallback(() => {
    clearVoiceTimers();
    micSessionRef.current?.cancel();
    micSessionRef.current = null;
    asrAbortRef.current?.abort();
    asrAbortRef.current = null;
    setIsRecording(false);
    setIsTranscribing(false);
    setRecordSeconds(0);
    setVoiceDraft(null);
  }, [clearVoiceTimers]);

  // Lifecycle cleanup total saat unmount
  useEffect(() => {
    aliveRef.current = true;
    const blobMap = blobUrlsRef.current;
    return () => {
      aliveRef.current = false;
      askAbortRef.current?.abort();
      asrAbortRef.current?.abort();
      ttsAbortRef.current?.abort();
      micSessionRef.current?.cancel();
      micSessionRef.current = null;
      if (recordTickRef.current !== null) clearInterval(recordTickRef.current);
      if (recordMaxRef.current !== null) clearTimeout(recordMaxRef.current);
      if (autoSendRef.current !== null) clearTimeout(autoSendRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current = null;
      }
      if (typingTimerRef.current !== null) clearTimeout(typingTimerRef.current);
      blobMap.forEach((url) => URL.revokeObjectURL(url));
      blobMap.clear();
    };
  }, []);

  // Dengarkan event eksternal "sinta:open" (mis. tombol kartu CTA di Dashboard)
  useEffect(() => {
    if (!isStaff || typeof window === "undefined") return;
    const handleOpen = () => {
      setIsOpen(true);
      setGreetingActive(true);
    };
    window.addEventListener("sinta:open", handleOpen);
    return () => window.removeEventListener("sinta:open", handleOpen);
  }, [isStaff]);

  // Preload frame inti saat pertama kali mount (standby) dan saat diaktifkan
  useEffect(() => {
    if (!isStaff) return;
    preloadSintaFrames([1, 10, 11, 46]);
    preloadSintaIdleFrames(Array.from({ length: 12 }, (_, index) => index + 1));
  }, [isStaff]);

  useEffect(() => {
    if (!isStaff || !isOpen) return;
    preloadSintaFrames(CORE_PRELOAD_FRAMES);
    const controller = new AbortController();
    getSintaCatalog(pathname, controller.signal)
      .then((res) => {
        if (!aliveRef.current || controller.signal.aborted) return;
        const picks = res.recommended?.length ? res.recommended : res.items.slice(0, 6);
        if (picks.length) setCatalog(picks);
        if (res.asr) setAsrAvail(res.asr);
        setLiveTtsEnabled(Boolean(res.live_tts_enabled));
        setTrainingActive(Boolean(res.training_active));
      })
      .catch(() => {
        // Fallback topik lokal tetap tersedia jika katalog gagal dimuat
      });
    return () => controller.abort();
  }, [isStaff, isOpen, pathname]);

  // Fokus otomatis ke textarea saat panel dibuka; Escape menutup panel
  useEffect(() => {
    if (!isOpen || typeof window === "undefined") return;
    const focusTimer = setTimeout(() => {
      textareaRef.current?.focus({ preventScroll: true });
    }, 60);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        stopPlayback();
        cancelMicAndAsr();
        setIsOpen(false);
        setTimeout(() => launcherRef.current?.focus({ preventScroll: true }), 20);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [isOpen, stopPlayback, cancelMicAndAsr]);

  // Auto-scroll percakapan internal
  useEffect(() => {
    if (!isOpen) return;
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "instant" });
  }, [isOpen, messages, pendingQuestion]);

  // Sapaan singkat begitu Sinta diaktifkan
  useEffect(() => {
    if (!isOpen || !greetingActive) return;
    if (reducedMotion) {
      const t = setTimeout(() => setGreetingActive(false), 700);
      return () => clearTimeout(t);
    }
    let idx = 0;
    let timerId: ReturnType<typeof setTimeout>;
    const step = () => {
      if (idx >= GREETING_SEQUENCE.length) {
        setGreetingActive(false);
        return;
      }
      const item = GREETING_SEQUENCE[idx++];
      setFrame(item.frame);
      setPoseCaption(SINTA_POSE_LABELS[item.frame] ?? "Menyapa");
      timerId = setTimeout(step, item.ms);
    };
    timerId = setTimeout(step, 0);
    return () => clearTimeout(timerId);
  }, [isOpen, greetingActive, reducedMotion]);

  // Idle art loop berganti 1 frame per 2 detik, terpisah dari pose ekspresi.
  useEffect(() => {
    if (!canRunIdleLoop) return;
    let index = 0;
    let timerId: ReturnType<typeof setTimeout>;
    const tick = () => {
      setIdleFrame((index % 12) + 1);
      index += 1;
      timerId = setTimeout(tick, SINTA_IDLE_FRAME_MS);
    };
    timerId = setTimeout(tick, 0);
    return () => clearTimeout(timerId);
  }, [canRunIdleLoop]);

  // Mesin animasi IDLE: dibedakan antara PRA-AKTIF (standby) vs SESUDAH AKTIF (idle/mengetik/berpikir)
  useEffect(() => {
    if (!isStaff || isSpeaking || greetingActive || reducedMotion) return;
    if (!isOpen && launcherHovered) return;

    const cycle = !isOpen
      ? STANDBY_IDLE_CYCLE
      : isLoading || isTranscribing
        ? THINKING_CYCLE
        : isRecording || isTypingInput
          ? LISTENING_CYCLE
          : ACTIVE_IDLE_CYCLE;
    const fixedCaption = !isOpen
      ? null
      : isTranscribing
        ? "Mengubah suara jadi teks..."
        : isLoading
          ? "Mencari konteks yang tepat..."
          : isRecording
            ? `Mendengarkan suara (${asrLang === "id" ? "ID" : "US"})...`
            : isTypingInput
              ? "Mendengarkan pertanyaan Anda..."
              : null;

    let idx = 0;
    let timerId: ReturnType<typeof setTimeout>;
    const tick = () => {
      const cur = cycle[idx % cycle.length];
      idx += 1;
      setFrame(cur.frame);
      setPoseCaption(fixedCaption ?? SINTA_POSE_LABELS[cur.frame] ?? "Siap membantu");
      timerId = setTimeout(tick, cur.ms);
    };
    timerId = setTimeout(tick, 0);
    return () => clearTimeout(timerId);
  }, [isStaff, isOpen, isSpeaking, greetingActive, isLoading, isTranscribing, isRecording, isTypingInput, asrLang, launcherHovered, reducedMotion]);

  // Pemutar animasi frame + suara Sinta (bank pre-baked maupun fallback live TTS)
  const playAnswer = useCallback(
    async (data: PlaybackData, allowAudio: boolean) => {
      stopPlayback();
      preloadSintaFrames(data.segments.map((s) => s.pose));
      setSpeakingMessageId(data.messageId);

      let audioSrc = data.audioUrl;
      let visemes = data.visemes;
      let durationMs = Math.max(1800, data.durationMs || 4500);
      let segments = data.segments;

      // Jika jawaban live (belum punya audio_url) dan suara live aktif, coba ambil live TTS ber-cache Redis
      if (allowAudio && liveTtsEnabled && !audioSrc && data.spokenText.trim()) {
        const cachedBlob = blobUrlsRef.current.get(data.messageId);
        if (cachedBlob) {
          audioSrc = cachedBlob;
        } else {
          const ctrl = new AbortController();
          ttsAbortRef.current = ctrl;
          try {
            const tts = await synthesizeSintaTts(
              { text: data.spokenText.slice(0, 600), emo: data.emo || "warm" },
              { signal: ctrl.signal }
            );
            if (!aliveRef.current || ctrl.signal.aborted) return;
            const blobUrl = base64ToAudioBlobUrl(tts.audio_base64, tts.content_type);
            blobUrlsRef.current.set(data.messageId, blobUrl);
            audioSrc = blobUrl;
            if (tts.visemes?.length) visemes = tts.visemes;
            if (tts.duration_ms > 0) {
              durationMs = tts.duration_ms;
              if (segments.length) {
                const totalChars = segments.reduce((sum, s) => sum + Math.max(1, s.text.length), 0);
                let cursorMs = 0;
                segments = segments.map((s, idx) => {
                  const start_ms = cursorMs;
                  const share = Math.max(1, Math.round((Math.max(1, s.text.length) / totalChars) * durationMs));
                  const end_ms = idx === segments.length - 1 ? durationMs : Math.min(durationMs, cursorMs + share);
                  cursorMs = end_ms;
                  return { ...s, start_ms, end_ms };
                });
              }
            }
          } catch {
            // Kuota habis / training aktif: matikan percobaan live TTS di sesi ini & lanjut animasi pose/viseme
            if (aliveRef.current && !ctrl.signal.aborted) setLiveTtsEnabled(false);
          } finally {
            if (ttsAbortRef.current === ctrl) ttsAbortRef.current = null;
          }
        }
      }

      if (!aliveRef.current) return;

      const runTimerAnimation = () => {
        if (typeof requestAnimationFrame !== "function") {
          setSpeakingMessageId(null);
          return;
        }
        const startTime = performance.now();
        const step = () => {
          if (!aliveRef.current) return;
          const elapsed = performance.now() - startTime;
          const resolved = resolveSpeakingFrame({
            elapsedMs: elapsed,
            segments,
            visemes,
            reducedMotion,
          });
          setFrame(resolved.frame);
          if (resolved.activeSegment) {
            setPoseCaption(SINTA_POSE_LABELS[resolved.activeSegment.pose] ?? "Menjelaskan");
          }
          if (elapsed < durationMs) {
            rafRef.current = requestAnimationFrame(step);
          } else {
            rafRef.current = null;
            setSpeakingMessageId(null);
          }
        };
        rafRef.current = requestAnimationFrame(step);
      };

      if (allowAudio && audioSrc && typeof Audio !== "undefined") {
        const audioUrls = audioSrc.split("|").filter(Boolean);
        const audio = new Audio();
        let audioIndex = 0;
        let currentStartMs = 0;
        audioRef.current = audio;
        const syncAudioFrame = () => {
          if (!aliveRef.current || audioRef.current !== audio) return;
          if (audio.ended || audio.paused) return;
          const elapsed = audio.currentTime * 1000 + currentStartMs;
          const resolved = resolveSpeakingFrame({ elapsedMs: elapsed, segments, visemes, reducedMotion });
          setFrame(resolved.frame);
          if (resolved.activeSegment) {
            setPoseCaption(SINTA_POSE_LABELS[resolved.activeSegment.pose] ?? "Menjelaskan");
          }
          rafRef.current = requestAnimationFrame(syncAudioFrame);
        };
        const playNext = async () => {
          if (!aliveRef.current || audioRef.current !== audio) return;
          if (audioIndex >= audioUrls.length) {
            audioRef.current = null;
            setSpeakingMessageId(null);
            return;
          }
          const clipIndex = audioIndex;
          audioIndex += 1;
          currentStartMs = audioUrls.length > 1 ? (segments[clipIndex]?.start_ms ?? 0) : 0;
          audio.src = audioUrls[clipIndex];
          try {
            await audio.play();
            if (aliveRef.current && audioRef.current === audio) {
              if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
              rafRef.current = requestAnimationFrame(syncAudioFrame);
            }
          } catch {
            audioRef.current = null;
            runTimerAnimation();
          }
        };
        audio.onended = () => {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
          void playNext();
        };
        audio.onerror = () => {
          audioRef.current = null;
          runTimerAnimation();
        };
        await playNext();
        return;
      }

      runTimerAnimation();
    },
    [liveTtsEnabled, reducedMotion, stopPlayback]
  );

  async function handleAsk(questionOverride?: string, entryId?: string) {
    const trimmed = (questionOverride ?? input).trim();
    if (!trimmed || trimmed.length > 1000 || askAbortRef.current) return;

    if (autoSendRef.current !== null) {
      clearTimeout(autoSendRef.current);
      autoSendRef.current = null;
    }
    setVoiceDraft(null);
    stopPlayback();
    setGreetingActive(false);
    setIsTypingInput(false);
    const controller = new AbortController();
    askAbortRef.current = controller;
    setPendingQuestion(trimmed);
    if (!questionOverride) setInput("");
    setError(null);

    try {
      const history = messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content.slice(0, 600),
      }));
      const answer = await askSinta(
        {
          question: trimmed,
          current_route: pathname,
          ...(entryId ? { entry_id: entryId } : {}),
          history,
        },
        { signal: controller.signal }
      );
      if (!aliveRef.current || controller.signal.aborted) return;

      msgSeqRef.current += 1;
      const userMsgId = `user-${msgSeqRef.current}`;
      msgSeqRef.current += 1;
      const assistantMsgId = `sinta-${msgSeqRef.current}`;
      setMessages((prev) => [
        ...prev,
        { id: userMsgId, role: "user", content: trimmed },
        { id: assistantMsgId, role: "assistant", content: answer.markdown, answer },
      ]);

      void playAnswer(
        {
          messageId: assistantMsgId,
          audioUrl: answer.audio_url,
          spokenText: answer.spoken_text,
          emo: answer.segments[0]?.emo ?? "warm",
          durationMs: answer.duration_ms,
          segments: answer.segments,
          visemes: answer.visemes,
        },
        soundEnabled
      );
    } catch (failure) {
      if (!aliveRef.current || controller.signal.aborted) return;
      if (!questionOverride) setInput(trimmed);
      setError(
        failure instanceof Error && failure.message.startsWith("Network error:")
          ? "Koneksi ke server sempat terputus. Silakan kirim ulang pertanyaan Anda."
          : failure instanceof Error
            ? failure.message
            : "Sinta belum dapat menjawab saat ini. Coba kirim kembali."
      );
    } finally {
      if (aliveRef.current && askAbortRef.current === controller) {
        askAbortRef.current = null;
        setPendingQuestion(null);
      }
    }
  }

  function handleStop() {
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    stopPlayback();
    if (pendingQuestion) {
      setInput(pendingQuestion);
      setPendingQuestion(null);
      setError("Permintaan dihentikan. Pertanyaan dikembalikan ke kolom pesan.");
    }
  }

  function handleToggleSound() {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (!next && audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      return next;
    });
  }

  async function handleStopRecording() {
    const session = micSessionRef.current;
    if (!session) return;
    micSessionRef.current = null;
    clearVoiceTimers();
    setIsRecording(false);
    setRecordSeconds(0);
    setIsTranscribing(true);
    setError(null);

    const ctrl = new AbortController();
    asrAbortRef.current = ctrl;
    try {
      const wavBlob = await session.stop();
      if (!aliveRef.current || ctrl.signal.aborted) return;
      const res = await transcribeSintaSpeech(wavBlob, asrLang, { signal: ctrl.signal });
      if (!aliveRef.current || ctrl.signal.aborted) return;
      const heard = res.text.trim();
      if (!heard) {
        setError("Suara belum terdengar jelas. Coba bicara lebih dekat ke mikrofon.");
        return;
      }
      setVoiceDraft({ text: heard, engine: res.engine, lang: asrLang });
      autoSendRef.current = setTimeout(() => {
        autoSendRef.current = null;
        if (!aliveRef.current) return;
        setVoiceDraft(null);
        void handleAsk(heard);
      }, 1800);
    } catch (failure) {
      if (!aliveRef.current || ctrl.signal.aborted) return;
      setError(
        failure instanceof Error
          ? failure.message
          : "Pengenalan suara belum tersedia saat ini. Coba ketik pertanyaan Anda."
      );
    } finally {
      if (aliveRef.current && asrAbortRef.current === ctrl) {
        asrAbortRef.current = null;
        setIsTranscribing(false);
      }
    }
  }

  async function handleToggleMic() {
    if (isRecording) {
      await handleStopRecording();
      return;
    }
    if (isLoading || isTranscribing) return;
    cancelMicAndAsr();
    stopPlayback();
    setGreetingActive(false);
    setError(null);
    try {
      const session = await startSintaMicRecorder();
      if (!aliveRef.current) {
        session.cancel();
        return;
      }
      micSessionRef.current = session;
      setIsRecording(true);
      setRecordSeconds(0);
      recordTickRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
      recordMaxRef.current = setTimeout(() => {
        void handleStopRecording();
      }, 20_000);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Izin mikrofon ditolak atau perangkat audio tidak ditemukan."
      );
    }
  }

  function handleClearChat() {
    stopPlayback();
    cancelMicAndAsr();
    setMessages([]);
    setInput("");
    setError(null);
  }

  if (!isStaff) return null;

  const displayFrame = !isSpeaking
    ? !isOpen
      ? launcherHovered
        ? 46
        : reducedMotion
          ? 1
          : frame
      : greetingActive && reducedMotion
        ? 46
        : reducedMotion
          ? isLoading || isTranscribing
            ? 41
            : isRecording || isTypingInput
              ? 50
              : 11
          : frame
    : frame;

  const displayIdleFrame = canRunIdleLoop && !(!isOpen && launcherHovered) ? idleFrame : null;
  const displayCaption = !isSpeaking
    ? !isOpen
      ? launcherHovered
        ? SINTA_POSE_LABELS[46]
        : reducedMotion
          ? "Siap membantu"
          : poseCaption
      : greetingActive && reducedMotion
        ? SINTA_POSE_LABELS[46]
        : reducedMotion
          ? isTranscribing
            ? "Mengubah suara jadi teks..."
            : isLoading
              ? "Mencari konteks yang tepat..."
              : isRecording
                ? `Mendengarkan suara (${asrLang === "id" ? "ID" : "US"})...`
                : isTypingInput
                  ? "Mendengarkan pertanyaan Anda..."
                  : "Tanya apa saja di halaman ini"
          : poseCaption
    : poseCaption;

  const characterMotionClass = isSpeaking
    ? "sinta-speaking-motion"
    : isOpen
      ? "sinta-active-idle-motion"
      : "sinta-standby-motion";

  return (
    <div
      className="fixed right-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 sm:right-6 md:right-10 md:bottom-8 lg:right-12 lg:bottom-9"
      data-slot="sinta-widget"
    >
      {!isOpen ? (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => {
            setIsOpen(true);
            setGreetingActive(true);
          }}
          onMouseEnter={() => setLauncherHovered(true)}
          onMouseLeave={() => setLauncherHovered(false)}
          onFocus={() => setLauncherHovered(true)}
          onBlur={() => setLauncherHovered(false)}
          aria-label="Aktifkan Tanya Sinta, asisten panduan website Monitor UNG"
          aria-expanded={false}
          className="group relative flex flex-col items-end focus-visible:outline-none"
        >
          <span className="pointer-events-none relative -mb-3 mr-1 block h-28 w-24 select-none sm:h-32 sm:w-28">
            <div aria-hidden="true" className="sinta-cloud absolute -bottom-1 left-1/2 z-0 h-4 w-24 -translate-x-1/2 sm:w-28" />
            <Image
              src={displayIdleFrame ? sintaIdleFrameSrc(displayIdleFrame) : sintaFrameSrc(displayFrame)}
              alt=""
              width={512}
              height={640}
              unoptimized
              className={cn(
                "relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_8px_18px_rgba(0,0,0,0.22)] transition-transform duration-200 group-hover:scale-105",
                characterMotionClass
              )}
            />
          </span>
          <span className="flex min-h-11 items-center gap-2 rounded-full border border-hairline bg-card/95 px-4 py-2 text-sm font-semibold text-ink shadow-[0_8px_24px_rgba(0,0,0,0.14)] backdrop-blur-sm transition-colors group-hover:border-primary group-hover:text-primary">
            <span className="size-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span>Tanya Sinta</span>
            <MessageCircleQuestion className="size-4 text-primary" aria-hidden="true" />
          </span>
        </button>
      ) : (
        <div className="flex items-end gap-4">
          <section
            role="dialog"
            aria-label="Tanya Sinta"
            className="flex max-h-[min(82dvh,680px)] w-[min(430px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-hairline bg-card shadow-[0_18px_48px_rgba(0,0,0,0.22)] md:w-[min(420px,calc(100vw-15.5rem))] lg:w-[430px]"
          >
            {/* Header & Panggung Karakter Sinta (di dalam header khusus mobile; desktop tampil di luar chat) */}
            <div className="relative flex items-end gap-3 border-b border-hairline bg-gradient-to-br from-primary/10 via-paper to-card px-4 pt-3 pb-2.5">
              <div className="relative h-36 w-30 shrink-0 select-none sm:h-40 sm:w-32 md:hidden">
                <div aria-hidden="true" className="sinta-cloud absolute -bottom-1 left-1/2 z-0 h-5 w-28 -translate-x-1/2 sm:w-32" />
                <Image
                  src={displayIdleFrame ? sintaIdleFrameSrc(displayIdleFrame) : sintaFrameSrc(displayFrame)}
                  alt={`Karakter Sinta — ${displayCaption}`}
                  width={512}
                  height={640}
                  unoptimized
                  className={cn(
                    "relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_6px_14px_rgba(0,0,0,0.18)]",
                    characterMotionClass
                  )}
                />
              </div>

            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 font-heading text-base font-bold text-ink">
                    <span>Tanya Sinta</span>
                    <Sparkles className="size-4 text-primary" aria-hidden="true" />
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    Halaman: <strong className="font-semibold text-ink">{pageTitle}</strong>
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={handleToggleSound}
                    aria-label={soundEnabled ? "Bisukan suara Sinta" : "Nyalakan suara Sinta"}
                    aria-pressed={soundEnabled}
                    title={soundEnabled ? "Suara aktif" : "Suara dibisukan"}
                    className="flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-ink"
                  >
                    {soundEnabled ? (
                      <Volume2 className="size-4 text-primary" aria-hidden="true" />
                    ) : (
                      <VolumeX className="size-4" aria-hidden="true" />
                    )}
                  </button>
                  {messages.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearChat}
                      aria-label="Bersihkan percakapan Sinta"
                      title="Percakapan baru"
                      className="flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-ink"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      stopPlayback();
                      cancelMicAndAsr();
                      setIsOpen(false);
                      setTimeout(() => launcherRef.current?.focus({ preventScroll: true }), 20);
                    }}
                    aria-label="Tutup jendela Tanya Sinta"
                    title="Perkecil ke pojok kanan bawah"
                    className="flex size-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-ink"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-hairline bg-card/90 px-2.5 py-1 text-xs text-muted-foreground">
                <span
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    isRecording
                      ? "bg-destructive"
                      : isSpeaking
                        ? "bg-primary"
                        : isLoading || isTranscribing
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                  )}
                  aria-hidden="true"
                />
                <span className="truncate" role="status" aria-live="polite">
                  {isRecording
                    ? `Merekam (${asrLang === "id" ? "ID" : "US"}) · 0:${String(recordSeconds).padStart(2, "0")}`
                    : isTranscribing
                      ? "Mengubah suara jadi teks..."
                      : isSpeaking
                        ? `Berbicara · ${displayCaption}`
                        : isLoading
                          ? "Memilih konteks halaman..."
                          : displayCaption}
                </span>
              </div>
            </div>
          </div>

          {/* Area Percakapan & Topik Cepat */}
          <div
            ref={logRef}
            tabIndex={0}
            role="region"
            aria-label="Percakapan Tanya Sinta"
            className="min-h-48 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-paper/60 p-3.5"
          >
            {messages.length === 0 && !isLoading && (
              <div className="space-y-3">
                <div className="rounded-xl border border-hairline bg-card p-3.5 text-sm leading-relaxed text-ink">
                  <p className="font-semibold">Halo! Ada tombol, kartu, grafik, atau badge yang ingin ditanyakan?</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Pilih topik cepat untuk halaman <strong>{pageTitle}</strong> di bawah, atau ketik pertanyaan Anda sendiri.
                  </p>
                </div>
                <div className="grid gap-2">
                  {catalog.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleAsk(item.title, item.id)}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-hairline bg-card px-3 py-2 text-left text-xs font-medium text-ink transition-colors hover:border-primary hover:bg-primary/5"
                    >
                      <span className="line-clamp-2">{item.title}</span>
                      <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {CATEGORY_LABELS[item.category] ?? item.category}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div role="log" aria-label="Pesan Tanya Sinta" aria-live="polite" aria-relevant="additions" className="space-y-3.5">
              {messages.map((message, idx) => (
                <article
                  key={message.id}
                  className={
                    message.role === "user"
                      ? "ml-auto max-w-[88%] rounded-2xl rounded-tr-sm border border-primary/20 bg-primary/10 px-3.5 py-2.5 text-sm text-ink"
                      : "rounded-2xl rounded-tl-sm border border-hairline bg-card p-3.5 text-sm text-ink shadow-xs"
                  }
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {message.role === "user" ? "Anda" : "Sinta"}
                    </span>
                    {message.answer && (
                      <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {message.answer.source === "bank" ? "Panduan terverifikasi" : "Jawaban dinamis"}
                      </span>
                    )}
                  </div>

                  {message.role === "user" ? (
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>
                  ) : (
                    <>
                      <Suspense fallback={<p className="text-xs text-muted-foreground">Menampilkan jawaban...</p>}>
                        <div className="ai-prose text-sm leading-relaxed">
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              a: ({ children, href }) => (
                                <a href={href} target="_blank" rel="noopener noreferrer">
                                  {children}
                                </a>
                              ),
                              h1: ({ children }) => <h4 className="font-semibold">{children}</h4>,
                              h2: ({ children }) => <h4 className="font-semibold">{children}</h4>,
                              h3: ({ children }) => <h4 className="font-semibold">{children}</h4>,
                            }}
                          >
                            {message.content}
                          </ReactMarkdown>
                        </div>
                      </Suspense>

                      {message.answer && (
                        <div className="mt-2.5 space-y-2 border-t border-hairline pt-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="min-h-9 gap-1.5 px-2.5 text-xs text-muted-foreground"
                              onClick={() => {
                                if (speakingMessageId === message.id) {
                                  stopPlayback();
                                } else {
                                  const ans = message.answer!;
                                  void playAnswer(
                                    {
                                      messageId: message.id,
                                      audioUrl: ans.audio_url,
                                      spokenText: ans.spoken_text,
                                      emo: ans.segments[0]?.emo ?? "warm",
                                      durationMs: ans.duration_ms,
                                      segments: ans.segments,
                                      visemes: ans.visemes,
                                    },
                                    soundEnabled
                                  );
                                }
                              }}
                            >
                              {speakingMessageId === message.id ? (
                                <>
                                  <Square className="size-3.5" aria-hidden="true" />
                                  Hentikan
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="size-3.5" aria-hidden="true" />
                                  Putar ulang
                                </>
                              )}
                            </Button>

                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`Salin jawaban ${Math.floor(idx / 2) + 1}`}
                              className="min-h-9 gap-1.5 px-2.5 text-xs text-muted-foreground"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(message.content);
                                  toast.success("Jawaban Sinta disalin");
                                } catch {
                                  toast.error("Gagal menyalin otomatis. Pilih teks secara manual.");
                                }
                              }}
                            >
                              <Copy className="size-3.5" aria-hidden="true" />
                              Salin
                            </Button>
                          </div>

                          {message.answer.related?.length > 0 && idx === messages.length - 1 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {message.answer.related.slice(0, 3).map((rel) => (
                                <button
                                  key={rel.id}
                                  type="button"
                                  disabled={isLoading}
                                  onClick={() => void handleAsk(rel.title, rel.id)}
                                  className="rounded-lg border border-hairline bg-paper px-2.5 py-1.5 text-left text-xs text-ink transition-colors hover:border-primary hover:bg-primary/5"
                                >
                                  {rel.title}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>

            {isLoading && (
              <div className="space-y-2.5">
                <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm border border-primary/20 bg-primary/10 px-3.5 py-2.5 text-sm">
                  {pendingQuestion}
                </div>
                <div role="status" className="flex items-center gap-2 rounded-xl border border-hairline bg-card px-3.5 py-3 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                  <span>Sinta sedang memilih konteks jawaban...</span>
                </div>
              </div>
            )}
          </div>

          {/* Input Pertanyaan + Kontrol Suara Vosk ASR (ID / US) */}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleAsk();
            }}
            className="border-t border-hairline bg-card p-3"
          >
            {error && (
              <div role="alert" className="mb-2.5 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-ink">
                {error}
              </div>
            )}

            {voiceDraft && (
              <div
                role="status"
                aria-live="polite"
                className="mb-2.5 rounded-xl border border-primary/30 bg-primary/5 p-2.5 text-xs text-ink"
              >
                <p className="font-semibold text-primary">
                  Suara terdeteksi (
                  {voiceDraft.engine === "sherpa-dolphin"
                    ? "Sherpa ID"
                    : voiceDraft.engine === "vosk"
                      ? "Vosk"
                      : "ASR"}{" "}
                  · {voiceDraft.lang === "id" ? "Indonesia" : "USA"}) — mengirim otomatis...
                </p>
                <p className="mt-1 break-words text-sm text-ink">&ldquo;{voiceDraft.text}&rdquo;</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const textToSend = voiceDraft.text;
                      setVoiceDraft(null);
                      void handleAsk(textToSend);
                    }}
                    className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground"
                  >
                    Kirim sekarang
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (autoSendRef.current !== null) {
                        clearTimeout(autoSendRef.current);
                        autoSendRef.current = null;
                      }
                      setInput(voiceDraft.text);
                      setVoiceDraft(null);
                      textareaRef.current?.focus({ preventScroll: true });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-hairline bg-card px-2.5 py-1 text-xs font-medium text-ink hover:bg-muted"
                  >
                    <Pencil className="size-3" aria-hidden="true" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (autoSendRef.current !== null) {
                        clearTimeout(autoSendRef.current);
                        autoSendRef.current = null;
                      }
                      setVoiceDraft(null);
                    }}
                    className="rounded-md border border-hairline bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-ink"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <div className="mb-2 flex items-center justify-between gap-2">
              <div
                role="group"
                aria-label="Bahasa pengenalan suara"
                className="inline-flex rounded-lg border border-hairline bg-paper p-0.5 text-xs"
              >
                <button
                  type="button"
                  disabled={isRecording || isTranscribing}
                  aria-pressed={asrLang === "id"}
                  onClick={() => setAsrLang("id")}
                  className={cn(
                    "min-h-8 rounded-md px-2.5 py-1 font-medium transition-colors",
                    asrLang === "id"
                      ? "bg-card text-ink shadow-xs"
                      : "text-muted-foreground hover:text-ink"
                  )}
                >
                  ID · Indonesia
                </button>
                <button
                  type="button"
                  disabled={isRecording || isTranscribing}
                  aria-pressed={asrLang === "en-us"}
                  onClick={() => setAsrLang("en-us")}
                  className={cn(
                    "min-h-8 rounded-md px-2.5 py-1 font-medium transition-colors",
                    asrLang === "en-us"
                      ? "bg-card text-ink shadow-xs"
                      : "text-muted-foreground hover:text-ink"
                  )}
                >
                  US · English
                </button>
              </div>
              <span
                className={cn(
                  "truncate text-[11px]",
                  trainingActive ? "font-medium text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                )}
              >
                {trainingActive
                  ? "Suara dijeda (training ML)"
                  : asrLang === "en-us"
                    ? asrAvail?.vosk_us_ready
                      ? "Vosk US aktif"
                      : "ASR US"
                    : asrAvail?.sherpa_id_ready
                      ? "Sherpa ID aktif"
                      : asrAvail?.vosk_id_ready
                        ? "Vosk ID aktif"
                        : "ASR ID"}
              </span>
            </div>

            <label htmlFor="sinta-question" className="sr-only">
              Tanyakan kegunaan fitur website ke Sinta
            </label>
            <div className="flex items-end gap-2">
              <Textarea
                id="sinta-question"
                ref={textareaRef}
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  setIsTypingInput(event.target.value.trim().length > 0);
                  if (typingTimerRef.current !== null) clearTimeout(typingTimerRef.current);
                  typingTimerRef.current = setTimeout(() => setIsTypingInput(false), 1800);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void handleAsk();
                  }
                }}
                readOnly={isLoading || isRecording || isTranscribing}
                maxLength={1000}
                rows={2}
                placeholder={
                  isRecording
                    ? `Sedang mendengarkan (${asrLang === "id" ? "Indonesia" : "English US"})...`
                    : `Tanya tentang tombol, grafik, badge, atau ${pageTitle}...`
                }
                className="max-h-28 min-h-11 flex-1 resize-none bg-paper px-3 py-2 text-sm"
              />
              <Button
                type="button"
                variant={isRecording ? "destructive" : "outline"}
                disabled={isLoading || isTranscribing || trainingActive}
                onClick={(event) => {
                  event.preventDefault();
                  void handleToggleMic();
                }}
                aria-label={
                  trainingActive
                    ? "Mikrofon dijeda selama pelatihan model ML berlangsung"
                    : isRecording
                      ? "Hentikan rekaman suara"
                      : `Bicara ke Sinta (${asrLang === "id" ? "Indonesia" : "English US"})`
                }
                aria-pressed={isRecording}
                title={
                  trainingActive
                    ? "Pengenalan suara dijeda sementara saat pelatihan model ML berlangsung"
                    : isRecording
                      ? "Klik untuk berhenti & transkrip"
                      : "Bicara lewat mikrofon"
                }
                className="min-h-11 min-w-11 shrink-0 px-2.5"
              >
                {isTranscribing ? (
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                ) : isRecording ? (
                  <MicOff className="size-4" aria-hidden="true" />
                ) : (
                  <Mic className="size-4" aria-hidden="true" />
                )}
              </Button>
              {isLoading ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={(event) => {
                    event.preventDefault();
                    handleStop();
                  }}
                  aria-label="Hentikan permintaan"
                  className="min-h-11 shrink-0 gap-1.5 px-3"
                >
                  <Square className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Hentikan</span>
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={!input.trim() || isRecording || isTranscribing}
                  aria-label="Kirim pertanyaan ke Sinta"
                  className="min-h-11 shrink-0 gap-1.5 px-3.5"
                >
                  <Send className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Kirim</span>
                </Button>
              )}
            </div>
            <p className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Enter kirim · Mikrofon ID/US · Esc tutup</span>
              <span>{input.length.toLocaleString("id-ID")} / 1.000</span>
            </p>
          </form>
          </section>

          {/* Desktop: Sinta berdiri di luar kotak chat, di sebelah kanan bawah */}
          <div
            data-slot="sinta-desktop-stage"
            aria-hidden="true"
            className="pointer-events-none relative hidden shrink-0 select-none md:block md:h-52 md:w-40 lg:h-60 lg:w-48"
          >
            <div className="sinta-cloud absolute -bottom-1 left-1/2 z-0 h-6 w-36 -translate-x-1/2 lg:w-44" />
            <Image
              src={displayIdleFrame ? sintaIdleFrameSrc(displayIdleFrame) : sintaFrameSrc(displayFrame)}
              alt=""
              width={512}
              height={640}
              unoptimized
              className={cn(
                "relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_10px_22px_rgba(0,0,0,0.22)]",
                characterMotionClass
              )}
            />
          </div>
        </div>
      )}
    </div>
  );
}
