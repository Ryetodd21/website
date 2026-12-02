import type { LogStreamEvent } from "@/lib/api";
import { LOGS_BUFFER_SIZE } from "@/lib/limits";

function legacyKey(event: LogStreamEvent): string | null {
  const { type, student_id, schedule_id, log_date, recorded_at } = event;
  if (!student_id) return null;
  // Old publishers omit the schedule entirely. Only explicit null denotes a
  // daily row without a class. Never guess which class owns an ambiguous update.
  if (type === "app_log" && log_date && schedule_id !== undefined) {
    return JSON.stringify([type, student_id, log_date.slice(0, 10), schedule_id]);
  }
  if (type === "location_log" && recorded_at && event.latitude != null && event.longitude != null) {
    // REST returns UTC; legacy publishers may serialize that instant with a
    // different offset or no UTC suffix. Preserve sub-millisecond precision.
    const zoned = /(?:Z|[+-]\d\d:\d\d)$/i.test(recorded_at) ? recorded_at : `${recorded_at}Z`;
    const ms = Date.parse(zoned);
    if (!Number.isFinite(ms)) return null;
    const micros = (recorded_at.match(/\.(\d+)/)?.[1] ?? "").padEnd(6, "0").slice(3, 6);
    return JSON.stringify([type, student_id, ms, micros, event.latitude, event.longitude]);
  }
  return null;
}

export function logKey(event: LogStreamEvent): string | null {
  return event.log_id ? JSON.stringify([event.type, event.log_id]) : legacyKey(event);
}

export type FeedRow = LogStreamEvent & { key: string };

// Both inputs are newest first. WS values win over a late REST snapshot;
// REST can still supply names and NIM missing from a live frame.
export function mergeLogs(newer: FeedRow[], older: FeedRow[]): FeedRow[] {
  const input = [...newer, ...older];
  // During rollout one transport may already carry DB IDs. Match a legacy
  // key only when it identifies exactly one of those IDs, never two schedules.
  const aliases = new Map<string, string | null>();
  for (const row of input) {
    if (!row.log_id) continue;
    const legacy = legacyKey(row);
    if (legacy) aliases.set(legacy, !aliases.has(legacy) || aliases.get(legacy) === row.key ? row.key : null);
  }
  const rows = new Map<string, FeedRow>();
  for (const row of input) {
    const key = row.log_id ? row.key : aliases.get(row.key) ?? row.key;
    const seen = rows.get(key);
    if (seen) rows.set(key, { ...row, ...seen, key, log_id: seen.log_id ?? row.log_id });
    else rows.set(key, key === row.key ? row : { ...row, key });
  }
  return [...rows.values()].slice(0, LOGS_BUFFER_SIZE);
}

export function historyRows(events: LogStreamEvent[]): FeedRow[] {
  return events.map((event, i) => ({ ...event, key: logKey(event) ?? `history:${i}` }));
}
