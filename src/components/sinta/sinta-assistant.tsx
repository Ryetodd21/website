"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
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
import {
  isBrowserSpeechSupported,
  startBrowserSpeechRecognition,
  startSintaMicRecorder,
  type SintaBrowserSpeechSession,
  type SintaMicSession,
} from "@/lib/sinta-audio";
import { useUserProfile } from "@/lib/user-profile";
import { STAFF_ROLES } from "@/components/auth/role-gate";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  CORE_PRELOAD_FRAMES,
  getSegmentCandidateFrames,
  getSegmentSpeakingStyles,
  preloadSintaFrames,
  resolveSpeakingFrame,
  SINTA_POSE_LABELS,
  type SintaSpeakingStyle,
} from "@/lib/sinta-frames";
import {
  preloadIdleSheets,
  preloadSpeakingSheets,
  SintaStage,
} from "@/components/sinta/sinta-stage";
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

function nowMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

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
  const [browserSttSupported, setBrowserSttSupported] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [voiceDraft, setVoiceDraft] = useState<{ text: string; engine: string; lang: SintaAsrLang } | null>(null);
  const [messages, setMessages] = useState<SintaMessage[]>([]);
  const [input, setInput] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [frame, setFrame] = useState<number>(1);
  const [speakingStyle, setSpeakingStyle] = useState<SintaSpeakingStyle>("warm");
  const [poseCaption, setPoseCaption] = useState<string>("Siap membantu");
  const [greetingActive, setGreetingActive] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isTypingInput, setIsTypingInput] = useState(false);

  const aliveRef = useRef(true);
  const askAbortRef = useRef<AbortController | null>(null);
  const asrAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  /// Generasi pemutaran jawaban. Dinaikkan `stopPlayback()` agar kelanjutan async
  /// `playAnswer` (TTS/audio/timer) yang sudah usang tidak menyalakan ulang animasi.
  const playbackSeqRef = useRef(0);
  const micSessionRef = useRef<SintaMicSession | null>(null);
  const browserSpeechRef = useRef<SintaBrowserSpeechSession | null>(null);
  const recordTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordMaxRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSendRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /// Generasi sesi mikrofon/ASR. Dinaikkan saat batal/tutup agar `getUserMedia`
  /// yang selesai terlambat tidak memasang sesi rekaman pada panel yang sudah ditutup.
  const voiceSeqRef = useRef(0);
  /// Menahan klik ganda tombol mikrofon selama `getUserMedia` belum resolve,
  /// agar tidak ada dua sesi rekaman/stream mikrofon yang hidup bersamaan.
  const micStartingRef = useRef(false);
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

  const stopPlayback = useCallback(() => {
    playbackSeqRef.current += 1;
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

  // Deteksi dukungan Web Speech API di client agar SSR/hydration identik
  useEffect(() => {
    if (typeof window === "undefined") return;
    queueMicrotask(() => {
      if (aliveRef.current) {
        setBrowserSttSupported(isBrowserSpeechSupported());
      }
    });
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
    voiceSeqRef.current += 1;
    micStartingRef.current = false;
    clearVoiceTimers();
    browserSpeechRef.current?.cancel();
    browserSpeechRef.current = null;
    micSessionRef.current?.cancel();
    micSessionRef.current = null;
    asrAbortRef.current?.abort();
    asrAbortRef.current = null;
    setIsRecording(false);
    setIsTranscribing(false);
    setRecordSeconds(0);
    setLiveTranscript("");
    setVoiceDraft(null);
  }, [clearVoiceTimers]);

  // Menutup panel harus membatalkan pekerjaan yang masih berjalan: request `ask`
  // yang tiba belakangan tidak boleh menambah pesan/bersuara saat panel tertutup.
  const closePanel = useCallback(() => {
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    setPendingQuestion(null);
    stopPlayback();
    cancelMicAndAsr();
    setIsOpen(false);
    setTimeout(() => launcherRef.current?.focus({ preventScroll: true }), 20);
  }, [cancelMicAndAsr, stopPlayback]);

  // Lifecycle cleanup total saat unmount
  useEffect(() => {
    aliveRef.current = true;
    const blobMap = blobUrlsRef.current;
    return () => {
      aliveRef.current = false;
      askAbortRef.current?.abort();
      asrAbortRef.current?.abort();
      ttsAbortRef.current?.abort();
      browserSpeechRef.current?.cancel();
      browserSpeechRef.current = null;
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

  // Preload sprite sheet idle saat mount (staf) & frame fallback bila reducedMotion aktif
  useEffect(() => {
    if (!isStaff) return;
    preloadIdleSheets();
    if (reducedMotion) {
      preloadSintaFrames([1, 10, 11, 46]);
    }
  }, [isStaff, reducedMotion]);

  // Saat panel dibuka, preload sprite sheet bicara 24 FPS bertahap (0 byte ekstra saat launcher tertutup)
  useEffect(() => {
    if (!isStaff || !isOpen) return;
    preloadSpeakingSheets();
  }, [isStaff, isOpen]);

  // Frame fallback untuk mode kurangi-gerak; dipisah agar perubahan preferensi
  // tidak memicu ulang permintaan katalog ke server.
  useEffect(() => {
    if (!isStaff || !isOpen || !reducedMotion) return;
    preloadSintaFrames(CORE_PRELOAD_FRAMES);
  }, [isStaff, isOpen, reducedMotion]);

  // Katalog topik halaman aktif (hanya saat panel terbuka)
  useEffect(() => {
    if (!isStaff || !isOpen) return;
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
    return () => {
      controller.abort();
    };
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
        closePanel();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [isOpen, closePanel]);

  // Auto-scroll percakapan internal
  useEffect(() => {
    if (!isOpen) return;
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "instant" });
  }, [isOpen, messages, pendingQuestion]);

  // Sapaan singkat begitu Sinta diaktifkan
  useEffect(() => {
    if (!isOpen || !greetingActive) return;
    const t = setTimeout(() => setGreetingActive(false), 1200);
    return () => clearTimeout(t);
  }, [isOpen, greetingActive]);

  // Pemutar animasi gaya + suara Sinta (bank pre-baked maupun fallback live TTS)
  const playAnswer = useCallback(
    async (data: PlaybackData, allowAudio: boolean) => {
      stopPlayback();
      const playbackSeq = playbackSeqRef.current;
      const firstStyles = data.segments[0] ? getSegmentSpeakingStyles(data.segments[0]) : ["warm" as const];
      const initialStyle = firstStyles[0] ?? "warm";
      setSpeakingStyle(initialStyle);
      preloadSpeakingSheets(initialStyle);
      if (reducedMotion) {
        preloadSintaFrames(data.segments.flatMap((s) => getSegmentCandidateFrames(s)));
      }
      setSpeakingMessageId(data.messageId);
      const speechSeed = Math.floor(Math.random() * 1_000_000);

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
            if (!aliveRef.current || ctrl.signal.aborted || playbackSeqRef.current !== playbackSeq) return;
            const blobUrl = base64ToAudioBlobUrl(tts.audio_base64, tts.content_type);
            // Ganti URL lama untuk pesan yang sama (mis. putar ulang setelah
            // TTS gagal sebagian) agar blob sebelumnya tidak menumpuk di memori.
            const previousUrl = blobUrlsRef.current.get(data.messageId);
            if (previousUrl) URL.revokeObjectURL(previousUrl);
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

      if (!aliveRef.current || playbackSeqRef.current !== playbackSeq) return;

      let lastStyle: SintaSpeakingStyle | "" = "";
      let lastFallbackFrame = -1;
      let lastCaption = "";
      const applySpokenFrameAt = (elapsedMs: number) => {
        const resolved = resolveSpeakingFrame({
          elapsedMs,
          segments,
          visemes,
          reducedMotion,
          seed: speechSeed,
        });
        const nextStyle = resolved.speakingClip?.style;
        if (nextStyle && nextStyle !== lastStyle) {
          lastStyle = nextStyle;
          setSpeakingStyle(nextStyle);
        }
        if (resolved.frame !== lastFallbackFrame) {
          lastFallbackFrame = resolved.frame;
          setFrame(resolved.frame);
        }
        if (resolved.activeSegment) {
          const nextCaption =
            SINTA_POSE_LABELS[resolved.frame] ??
            SINTA_POSE_LABELS[resolved.activeSegment.pose] ??
            "Menjelaskan";
          if (nextCaption !== lastCaption) {
            lastCaption = nextCaption;
            setPoseCaption(nextCaption);
          }
        }
      };

      const runTimerAnimation = () => {
        if (typeof requestAnimationFrame !== "function") {
          setSpeakingMessageId(null);
          return;
        }
        const startTime = nowMs();
        const step = () => {
          if (!aliveRef.current || playbackSeqRef.current !== playbackSeq) return;
          const elapsed = nowMs() - startTime;
          applySpokenFrameAt(elapsed);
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
        let playedMs = 0;
        audioRef.current = audio;
        const syncAudioFrame = () => {
          if (!aliveRef.current || audioRef.current !== audio) return;
          if (audio.ended || audio.paused) return;
          applySpokenFrameAt(audio.currentTime * 1000 + playedMs);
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
          audio.src = audioUrls[clipIndex];
          try {
            await audio.play();
            if (aliveRef.current && audioRef.current === audio) {
              if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
              rafRef.current = requestAnimationFrame(syncAudioFrame);
            }
          } catch {
            // Pemutaran dihentikan (`stopPlayback`/panggilan ulang) tidak boleh
            // menghidupkan animasi timer untuk jawaban yang sudah usang.
            if (audioRef.current !== audio) return;
            audioRef.current = null;
            runTimerAnimation();
          }
        };
        audio.onended = () => {
          if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            playedMs += Math.round(audio.duration * 1000);
          } else {
            playedMs += Math.round(audio.currentTime * 1000);
          }
          void playNext();
        };
        audio.onerror = () => {
          if (audioRef.current !== audio) return;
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
    // Mikrofon/ASR yang masih berjalan tidak boleh tumpang tindih dengan request
    // teks (jawaban + suara akan berebut `speakingMessageId` dan fokus input).
    // Cek lewat ref (bukan state) agar closure timer auto-kirim tidak basi.
    if (micStartingRef.current || micSessionRef.current || browserSpeechRef.current || asrAbortRef.current) {
      return;
    }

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
    const next = !soundEnabled;
    setSoundEnabled(next);
    // Membisukan saat Sinta sedang bersuara harus menghentikan pemutaran &
    // animasi; membiarkan audio dijeda membuat status "Berbicara" tersangkut.
    if (!next) stopPlayback();
  }

  function scheduleVoiceDraftAutoSend(heard: string, engine: string, lang: SintaAsrLang) {
    setVoiceDraft({ text: heard, engine, lang });
    autoSendRef.current = setTimeout(() => {
      autoSendRef.current = null;
      if (!aliveRef.current) return;
      setVoiceDraft(null);
      // Jika masih ada pertanyaan lain / mikrofon yang berjalan, jangan buang
      // hasil ASR: kembalikan ke kolom pesan agar pengguna bisa mengirimnya nanti.
      const busy =
        Boolean(askAbortRef.current) ||
        micStartingRef.current ||
        micSessionRef.current !== null ||
        browserSpeechRef.current !== null ||
        asrAbortRef.current !== null;
      if (busy || heard.length > 1000) {
        setInput(heard.slice(0, 1000));
        return;
      }
      void handleAsk(heard);
    }, 1800);
  }

  async function startServerWavRecording() {
    if (trainingActive) {
      setError("Pengenalan suara server dijeda selama pelatihan model ML berlangsung.");
      return;
    }
    const seq = voiceSeqRef.current;
    micStartingRef.current = true;
    try {
      const session = await startSintaMicRecorder();
      // `getUserMedia` bisa selesai setelah panel ditutup / rekaman dibatalkan;
      // sesi lama tidak boleh memasang mikrofon pada UI yang sudah berubah.
      if (!aliveRef.current || voiceSeqRef.current !== seq) {
        session.cancel();
        return;
      }
      clearVoiceTimers();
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
      // Panel ditutup / rekaman dibatalkan saat izin mikrofon masih diproses:
      // jangan tampilkan galat pada panel yang sudah tidak relevan.
      if (aliveRef.current && voiceSeqRef.current === seq) {
        setError(
          failure instanceof Error
            ? failure.message
            : "Izin mikrofon ditolak atau perangkat audio tidak ditemukan."
        );
      }
    } finally {
      // Hanya sesi yang masih generasi sama yang boleh melepas kunci; sesi
      // usang yang resolve terlambat tidak boleh membuka jalan bagi sesi ketiga.
      if (voiceSeqRef.current === seq) micStartingRef.current = false;
    }
  }

  async function handleStopRecording() {
    if (browserSpeechRef.current) {
      browserSpeechRef.current.stop();
      return;
    }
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
      scheduleVoiceDraftAutoSend(heard, res.engine, asrLang);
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
    // `browserSpeechRef` ikut dicek agar klik kedua pada tick yang sama tetap
    // menghentikan sesi yang sudah dimulai, bukan memulai sesi baru.
    if (isRecording || browserSpeechRef.current) {
      await handleStopRecording();
      return;
    }
    // `isRecording` baru true setelah `getUserMedia` resolve; kunci ini mencegah
    // klik kedua membuat sesi/stream mikrofon kedua yang saling menimpa.
    if (
      micStartingRef.current ||
      micSessionRef.current ||
      isLoading ||
      isTranscribing
    ) {
      return;
    }
    cancelMicAndAsr();
    stopPlayback();
    setGreetingActive(false);
    setError(null);

    if (browserSttSupported) {
      try {
        const langAtStart = asrLang;
        const speechSession = startBrowserSpeechRecognition({
          lang: langAtStart,
          onInterim(text) {
            if (!aliveRef.current || browserSpeechRef.current !== speechSession) return;
            setLiveTranscript(text);
          },
          onFinal(text) {
            if (!aliveRef.current || browserSpeechRef.current !== speechSession) return;
            browserSpeechRef.current = null;
            clearVoiceTimers();
            setIsRecording(false);
            setRecordSeconds(0);
            setLiveTranscript("");
            if (!text) {
              setError("Suara belum terdengar jelas. Coba bicara lebih dekat ke mikrofon.");
              return;
            }
            scheduleVoiceDraftAutoSend(text, "browser-speech", langAtStart);
          },
          onError(code, msg) {
            if (!aliveRef.current || browserSpeechRef.current !== speechSession) return;
            browserSpeechRef.current = null;
            clearVoiceTimers();
            setIsRecording(false);
            setRecordSeconds(0);
            setLiveTranscript("");
            if ((code === "network" || code === "service-not-allowed") && !trainingActive) {
              void startServerWavRecording();
              return;
            }
            setError(msg);
          },
        });
        browserSpeechRef.current = speechSession;
        setIsRecording(true);
        setRecordSeconds(0);
        setLiveTranscript("");
        recordTickRef.current = setInterval(() => {
          setRecordSeconds((s) => s + 1);
        }, 1000);
        recordMaxRef.current = setTimeout(() => {
          speechSession.stop();
        }, 20_000);
        return;
      } catch {
        // Browser menolak membuat sesi SpeechRecognition -> fallback ke rekaman WAV server
      }
    }

    await startServerWavRecording();
  }

  function handleClearChat() {
    // Request yang masih berjalan harus dibatalkan: tanpa ini jawaban yang tiba
    // setelah percakapan dibersihkan akan menempel lagi ke riwayat kosong.
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    setPendingQuestion(null);
    if (typingTimerRef.current !== null) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    setIsTypingInput(false);
    stopPlayback();
    cancelMicAndAsr();
    const blobMap = blobUrlsRef.current;
    blobMap.forEach((url) => URL.revokeObjectURL(url));
    blobMap.clear();
    setMessages([]);
    setInput("");
    setError(null);
  }

  if (!isStaff) return null;

  const displayFrame = !isSpeaking
    ? !isOpen
      ? launcherHovered
        ? 46
        : 1
      : greetingActive
        ? 46
        : isLoading || isTranscribing
          ? 41
          : isRecording || isTypingInput
            ? 50
            : 11
    : frame;

  const displayCaption = !isSpeaking
    ? !isOpen
      ? launcherHovered
        ? SINTA_POSE_LABELS[46]
        : "Siap membantu"
      : greetingActive
        ? SINTA_POSE_LABELS[46]
        : isTranscribing
          ? "Mengubah suara jadi teks..."
          : isLoading
            ? "Mencari konteks yang tepat..."
            : isRecording
              ? `Mendengarkan suara (${asrLang === "id" ? "ID" : "US"})...`
              : isTypingInput
                ? "Mendengarkan pertanyaan Anda..."
                : "Tanya apa saja di halaman ini"
    : poseCaption;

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
            <SintaStage
              active={isStaff}
              wantSpeaking={isSpeaking}
              desiredStyle={speakingStyle}
              reducedMotion={reducedMotion}
              fallbackFrame={displayFrame}
              alt=""
              className="relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_8px_18px_rgba(0,0,0,0.22)]"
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
                <SintaStage
                  active={isStaff}
                  wantSpeaking={isSpeaking}
                  desiredStyle={speakingStyle}
                  reducedMotion={reducedMotion}
                  fallbackFrame={displayFrame}
                  alt={`Karakter Sinta — ${displayCaption}`}
                  className="relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_6px_14px_rgba(0,0,0,0.18)]"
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
                    onClick={closePanel}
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
                  {voiceDraft.engine === "browser-speech"
                    ? "STT Browser"
                    : voiceDraft.engine === "sherpa-dolphin"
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
                      // Batalkan timer auto-kirim: tanpa ini pertanyaan yang sama
                      // terkirim dua kali (klik manual + timer 1,8 dtk).
                      if (autoSendRef.current !== null) {
                        clearTimeout(autoSendRef.current);
                        autoSendRef.current = null;
                      }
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

            {isRecording && liveTranscript && (
              <div
                role="status"
                aria-live="polite"
                className="mb-2.5 rounded-xl border border-hairline bg-paper px-3 py-2 text-xs text-ink"
              >
                <span className="font-medium text-primary">Mendengarkan: </span>
                <span>{liveTranscript}</span>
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
                  !browserSttSupported && trainingActive
                    ? "font-medium text-amber-600 dark:text-amber-400"
                    : "text-muted-foreground"
                )}
              >
                {browserSttSupported
                  ? `STT Browser (${asrLang === "en-us" ? "US" : "ID"})`
                  : trainingActive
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
                disabled={isLoading || isTranscribing || (trainingActive && !browserSttSupported)}
                onClick={(event) => {
                  event.preventDefault();
                  void handleToggleMic();
                }}
                aria-label={
                  trainingActive && !browserSttSupported
                    ? "Mikrofon dijeda selama pelatihan model ML berlangsung"
                    : isRecording
                      ? "Hentikan rekaman suara"
                      : `Bicara ke Sinta (${asrLang === "id" ? "Indonesia" : "English US"})`
                }
                aria-pressed={isRecording}
                title={
                  trainingActive && !browserSttSupported
                    ? "Pengenalan suara dijeda sementara saat pelatihan model ML berlangsung"
                    : isRecording
                      ? "Klik untuk berhenti & kirim"
                      : browserSttSupported
                        ? "Bicara langsung lewat STT browser"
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
            <SintaStage
              active={isStaff}
              wantSpeaking={isSpeaking}
              desiredStyle={speakingStyle}
              reducedMotion={reducedMotion}
              fallbackFrame={displayFrame}
              alt=""
              className="relative z-10 h-full w-full object-contain object-bottom drop-shadow-[0_10px_22px_rgba(0,0,0,0.22)]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
