"use client";
import { useState } from "react";
import {
  Smartphone,
  CheckCircle2,
  Clock,
  XCircle,
  MapPin,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard, SectionHeader, MetricCard, PageHeader } from "@/components/metrics";
import { DownloadButton } from "@/components/ui/download-button";
import { FilterChipBar } from "@/components/ui/filter-chip-bar";
import { SortableHeader, useSort } from "@/components/ui/sortable-header";
import { useLogFeed } from "./use-log-feed";
import { DataState } from "@/components/ui/data-state";

interface LiveLog {
  id: string;
  student_id: string;
  student_name: string;
  nim: string;
  date: string;
  timestamp: number;
  time: string;
  type: "App Usage" | "Lokasi" | "App Usage + Lokasi";
  screenTime: string;
  screenTimeMinutes: number;
  sosmed: string;
  sosmedMinutes: number;
  game: string;
  gameMinutes: number;
  unlock: number;
  lokasi: string;
  status: "processed";
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}j ${m}m` : `${m}m`;
}

function formatDate(isoString: string): string {
  return new Date(isoString).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Makassar",
  });
}

function formatTime(isoString: string): string {
  return new Date(isoString).toLocaleTimeString("id-ID", {
    hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar",
  }) + " WITA";
}

export default function LogsPage() {
  const feed = useLogFeed();
  const { connected } = feed;
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const { key: sortKey, dir: sortDir, toggle: toggleSort, sorted: sortRows } = useSort<LiveLog>("timestamp", "desc");
  const logs: LiveLog[] = feed.rows.map(ev => {
    const app = ev.type === "app_log";
    const ts = app ? ev.log_date?.slice(0, 10) : ev.recorded_at;
    const student = feed.students.get(ev.student_id ?? "");
    const screenMins = app ? (ev.total_screen_time_minutes ?? 0) : -1;
    const sosmedMins = app ? (ev.social_media_time_minutes ?? 0) : -1;
    const gameMins = app ? (ev.game_time_minutes ?? 0) : -1;
    return {
      id: ev.key, student_id: ev.student_id ?? "",
      student_name: ev.student_name || student?.full_name || ev.student_id?.slice(0, 8) || "?",
      nim: ev.nim || student?.nim || "kosong",
      timestamp: ts ? Date.parse(ts) : 0, date: ts ? formatDate(ts) : "",
      time: !app && ts ? formatTime(ts) : "", type: app ? "App Usage" : "Lokasi",
      screenTime: app ? formatDuration(screenMins) : "",
      screenTimeMinutes: screenMins,
      sosmed: app ? formatDuration(sosmedMins) : "",
      sosmedMinutes: sosmedMins,
      game: app ? formatDuration(gameMins) : "",
      gameMinutes: gameMins,
      unlock: ev.unlock_count ?? 0, lokasi: app ? "kosong" : ev.is_on_campus ? "Di kampus" : "Di luar kampus",
      status: "processed",
    };
  });
  const last = logs[0];
  const stats = { total: logs.length, processed: logs.length, pending: 0, failed: 0, lastSync: last?.time || last?.date || "kosong" };

  const filtered = logs.filter((log) => {
    const matchSearch =
      !search ||
      log.student_name.toLowerCase().includes(search.toLowerCase()) ||
      log.nim.includes(search);
    const matchType = typeFilter === "all" || log.type.includes(typeFilter);
    return matchSearch && matchType;
  });

  const syncProgress = stats.total > 0 ? (stats.processed / stats.total) * 100 : 0;

  return (
    <div className="space-y-5 py-4">
      {/* ─── Welcome Header ─── */}
      <PageHeader
        title="Ringkasan Harian Mahasiswa"
        subtitle="Penggunaan aplikasi per mahasiswa, tanggal, dan jadwal; lokasi per pengamatan."
        connected={connected}
        statusBadge={{
          type: connected ? "active" : "warning",
          label: connected ? "Sistem Aktif" : "Menunggu Broker",
        }}
        rightActions={
          <>
            <DownloadButton
              filename="ringkasan-harian"
              data={filtered.map((l) => ({
                tanggal: l.date,
                waktu: l.time,
                nim: l.nim,
                nama: l.student_name,
                tipe: l.type,
                screen_time: l.screenTime,
                sosmed: l.sosmed,
                game: l.game,
                unlock: l.unlock,
                lokasi: l.lokasi,
                status: l.status,
              }))}
              columns={[
                { key: "tanggal", label: "Tanggal" },
                { key: "waktu", label: "Waktu" },
                { key: "nim", label: "NIM" },
                { key: "nama", label: "Nama" },
                { key: "tipe", label: "Tipe" },
                { key: "screen_time", label: "Waktu Layar" },
                { key: "sosmed", label: "Sosmed" },
                { key: "game", label: "Game" },
                { key: "unlock", label: "Unlock" },
                { key: "lokasi", label: "Lokasi" },
                { key: "status", label: "Status" },
              ]}
              title="Ringkasan Harian Mahasiswa"
              label="Export"
            />
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs rounded-none border-hairline bg-transparent hover:border-ink hover:bg-transparent"
              onClick={feed.clear}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Clear
            </Button>
          </>
        }
      />

      {/* ─── Metric Strip ─── */}
      <section className="border-t border-hairline">
        <div className="grid gap-px grid-cols-2 lg:grid-cols-4 w-full max-w-full bg-hairline">
            <MetricCard
              icon={Smartphone}
              label="Total Log"
              value={stats.total.toLocaleString()}
              sub="Baris unik dalam tampilan ini"
              badge={connected ? "Live" : "Siaga"}
              number="01"
              delay={0}
            />
            <MetricCard
              icon={CheckCircle2}
              label="Diproses"
              value={stats.processed.toLocaleString()}
              sub={`${syncProgress.toFixed(1)}% dari total`}
              badge="Sukses"
              number="02"
              delay={80}
            />
            <MetricCard
              icon={Clock}
              label="Pending"
              value={stats.pending.toLocaleString()}
              sub="Menunggu antrian"
              badge={stats.pending > 0 ? "Antri" : "Kosong"}
              number="03"
              delay={160}
            />
            <MetricCard
              icon={XCircle}
              label="Sinkronisasi"
              value={stats.lastSync !== "kosong" ? stats.lastSync : "kosong"}
              sub="Update terakhir"
              badge={stats.failed > 0 ? `${stats.failed} Gagal` : "Normal"}
              number="04"
              delay={240}
            />
        </div>
      </section>

      {/* ─── Sync Progress + Log Table ─── */}
      <section className="border-t border-hairline">
        <div className="space-y-px bg-hairline">
          {/* Sync Progress */}
          {stats.total > 0 && (
            <div className="bg-paper">
              <GlassCard>
                <SectionHeader
                  title="Progress Sinkronisasi"
                  sub={`Sinkronisasi terakhir: ${stats.lastSync}`}
                  right={
                    <Badge variant="outline" className="text-xs font-mono">
                      {syncProgress.toFixed(1)}%
                    </Badge>
                  }
                />
                <div className="px-5 py-5 space-y-2">
                  <Progress value={syncProgress} className="h-2" />
                  <div className="flex justify-between text-[10px] text-ink/55">
                    <span>{stats.processed} diproses ({syncProgress.toFixed(1)}%)</span>
                    <span>{stats.pending} pending · {stats.failed} gagal</span>
                  </div>
                </div>
              </GlassCard>
            </div>
          )}

          {/* Filters & Table */}
          <div className="bg-paper">
            <GlassCard>
              <SectionHeader
                title="Ringkasan Harian"
                sub={`${filtered.length} baris cocok · ${logs.length} dimuat`}
                right={
                  <Badge variant="outline" className="text-xs gap-1">
                    {connected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                    {connected ? "Stream Aktif" : "Offline"}
                  </Badge>
                }
              />
              <div className="px-5 py-5">
                <div className="flex flex-wrap items-center gap-3 mb-4">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/55" />
                    <Input
                      placeholder="Cari nama atau NIM..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-9 h-9"
                    />
                  </div>
                  <FilterChipBar
                    label="Tipe"
                    chips={[
                      { id: "App Usage", label: "Penggunaan App", accent: "oklch(0.577 0.245 27.325)" },
                      { id: "Lokasi", label: "Lokasi", accent: "oklch(0.55 0.14 175)" },
                    ]}
                    active={typeFilter !== "all" ? [typeFilter] : []}
                    onToggle={(id) => setTypeFilter((prev) => (prev === id ? "all" : id))}
                    onClear={() => setTypeFilter("all")}
                  />
                </div>

                <DataState pending={feed.pending && logs.length === 0} error={feed.error} onRetry={feed.retry} />
                {filtered.length === 0 ? (!feed.pending && !feed.error && (
                  <div className="py-8">
                    <EmptyState
                      illustration="no-connection"
                      title="Tidak ada log yang cocok"
                      description="Belum ada log untuk pilihan ini. Coba ubah filter atau pencarian."
                    />
                  </div>
                )) : (
                  <div className="overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>
                            <SortableHeader label="Mahasiswa" sortKey="student_name" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} />
                          </TableHead>
                          <TableHead>
                            <SortableHeader label="Tanggal & Waktu" sortKey="timestamp" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} />
                          </TableHead>
                          <TableHead>
                            <SortableHeader label="Tipe" sortKey="type" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} />
                          </TableHead>
                          <TableHead className="text-right">
                            <SortableHeader label="Screen Time" sortKey="screenTimeMinutes" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} align="right" />
                          </TableHead>
                          <TableHead className="text-right">
                            <SortableHeader label="Sosmed" sortKey="sosmedMinutes" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} align="right" />
                          </TableHead>
                          <TableHead className="text-right">
                            <SortableHeader label="Game" sortKey="gameMinutes" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} align="right" />
                          </TableHead>
                          <TableHead className="text-right">
                            <SortableHeader label="Unlock" sortKey="unlock" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} align="right" />
                          </TableHead>
                          <TableHead>
                            <SortableHeader label="Lokasi" sortKey="lokasi" currentKey={sortKey} currentDir={sortDir} onSort={toggleSort} />
                          </TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortRows(filtered).map((log) => (
                          <TableRow key={log.id} className="hover:bg-ink/[0.025] border-b divider-soft">
                            <TableCell>
                              <div>
                                <p className="text-sm font-medium">{log.student_name}</p>
                                <p className="text-xs text-ink/55">{log.nim}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div>
                                <p className="text-sm">{log.date}</p>
                                <p className="text-xs text-ink/55">{log.time || "kosong"}</p>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-xs gap-1">
                                {log.type === "App Usage" ? <Smartphone className="h-3 w-3" /> : <MapPin className="h-3 w-3" />}
                                {log.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono text-sm">{log.screenTime}</TableCell>
                            <TableCell className="text-right text-sm text-ink/55">{log.sosmed}</TableCell>
                            <TableCell className="text-right text-sm text-ink/55">{log.game}</TableCell>
                            <TableCell className="text-right text-sm">{log.unlock > 0 ? `${log.unlock}x` : "kosong"}</TableCell>
                            <TableCell>
                              <div className="flex items-center gap-1 text-xs">
                                <MapPin className="h-3 w-3 text-ink/55" />
                                {log.lokasi}
                              </div>
                            </TableCell>
                            <TableCell>
                              <span className="eyebrow-sm text-success">
                                Diproses
                              </span>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            </GlassCard>
          </div>
        </div>
      </section>
    </div>
  );
}
