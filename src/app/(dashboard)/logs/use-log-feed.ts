import { useEffect, useEffectEvent, useRef, useState } from "react";
import { apiFetch, getAcademicScopeHeaders, getLogHistory, RedirectError, subscribeLogsStreamWebSocket, type LogStreamEvent, type Student } from "@/lib/api";
import { eventInAcademicScope, useAcademicFilter } from "@/lib/academic-filter";
import { LOG_HISTORY_FETCH_SIZE, LOG_STUDENT_LIMIT } from "@/lib/limits";
import { historyRows, logKey, mergeLogs, type FeedRow } from "./log-feed";

export function useLogFeed() {
  const { prodiList } = useAcademicFilter();
  const [rows, setRows] = useState<FeedRow[]>([]);
  const [students, setStudents] = useState<Map<string, Student>>(new Map());
  const [connected, setConnected] = useState(false);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const controls = useRef<{ clear(): void; retry(): void } | null>(null);
  const inScope = useEffectEvent((event: LogStreamEvent, jurusan: string, prodi: string) =>
    eventInAcademicScope(event, jurusan, prodi, prodiList));

  useEffect(() => {
    function selectedScope() {
      const { jurusanId, prodiId } = getAcademicScopeHeaders();
      return { jurusanId: jurusanId ?? "all", prodiId: prodiId ?? "all" };
    }
    let scope = selectedScope();
    let history: AbortController | undefined, directory: AbortController | undefined;
    let refreshQueued = false, stopped = false;
    // Keep only events since this request began. They override its snapshot,
    // even if the snapshot is empty or arrives after several live updates.
    let duringLoad: FeedRow[] = [];
    async function loadHistory() {
      if (history) { refreshQueued = true; return; }
      const request = new AbortController();
      history = request;
      duringLoad = [];
      setPending(true);
      setError("");
      try {
        const events = await getLogHistory(LOG_HISTORY_FETCH_SIZE, request.signal);
        if (request.signal.aborted) return;
        setRows(mergeLogs(duringLoad, historyRows(events)));
      } catch (e) {
        if (!request.signal.aborted && !(e instanceof RedirectError)) setError("Riwayat log gagal dimuat.");
      } finally {
        if (!request.signal.aborted) {
          history = undefined;
          setPending(false);
          if (refreshQueued) { refreshQueued = false; void loadHistory(); }
        }
      }
    }
    function clear() {
      history?.abort();
      history = undefined;
      refreshQueued = false;
      duringLoad = [];
      setRows([]);
      setPending(false);
      setError("");
    }
    function loadScope() {
      clear();
      directory?.abort();
      const request = new AbortController();
      directory = request;
      setStudents(new Map());
      void apiFetch<{ items: Student[] }>(`/api/students?page_size=${LOG_STUDENT_LIMIT}`, { signal: request.signal })
        .then(({ items }) => { if (!request.signal.aborted) setStudents(new Map(items.map(s => [s.id, s]))); })
        .catch(() => {}); // Optional: REST rows also contain names and NIM.
      void loadHistory();
    }
    function changed() {
      // Provider installs headers before dispatch, before React commits the new selection.
      const next = selectedScope();
      if (next.jurusanId === scope.jurusanId && next.prodiId === scope.prodiId) return;
      scope = next;
      loadScope();
    }
    loadScope();
    window.addEventListener("academic-filter-changed", changed);
    controls.current = { clear, retry: loadHistory };
    const unsubscribe = subscribeLogsStreamWebSocket(event => {
      if (stopped) return;
      if (event.event === "connected" || event.event === "disconnected") {
        setConnected(event.event === "connected");
        return;
      }
      if (event.type !== "app_log" && event.type !== "location_log") return;
      if ((scope.jurusanId !== "all" || scope.prodiId !== "all") && !event.program_studi_id) {
        void loadHistory(); // Unscoped legacy event: let the scoped REST endpoint decide.
        return;
      }
      if (!inScope(event, scope.jurusanId, scope.prodiId)) return;
      const key = logKey(event);
      if (!key) { void loadHistory(); return; }
      const row = { ...event, key };
      if (history) duringLoad = mergeLogs([row], duringLoad);
      setRows(previous => mergeLogs([row], previous));
    });
    return () => {
      stopped = true;
      history?.abort();
      directory?.abort();
      unsubscribe();
      controls.current = null;
      window.removeEventListener("academic-filter-changed", changed);
    };
  }, []);

  return { rows, students, connected, pending, error, clear: () => controls.current?.clear(), retry: () => controls.current?.retry() };
}
