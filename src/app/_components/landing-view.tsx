"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ArrowUp,
  Lock,
  Shield,
  Cloud,
  Bell,
  MapPin,
  BarChart3,
  MessageSquare,
  Activity,
  PieChart,
} from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { useInView } from "@/lib/use-in-view";
import { useVersion } from "@/lib/use-version";
import { useInstitution } from "@/lib/institution";

// ─── Constants ───────────────────────────────────────────────────────────

/**
 * SAIC-pattern nav split:
 * - Topik = direct anchor links (no dropdown) — left side of nav row
 * - Akun / Bantuan = dropdown groups with chevron — right side of nav row
 * Direct links scroll within the landing page; dropdowns link to internal routes.
 */
const TOPIC_LINKS = [
  { label: "Tentang", href: "#tentang" },
  { label: "Sistem", href: "#sistem" },
  { label: "Cara Kerja", href: "#cara-kerja" },
] as const;

const UNG_LOGO = "/ung-logo.webp";

const TENETS = [
  {
    title: "Pahami izin di ponsel",
    body: "Akses penggunaan membantu aplikasi menghitung waktu layar. Izin lokasi memberi perkiraan posisi ponsel saat pengecekan jadwal kuliah.",
  },
  {
    title: "Bedakan satu hari dan satu kelas",
    body: "Waktu layar harian sudah mencakup pemakaian saat kuliah. Jika ponsel dipakai 20 menit selama kelas, menit itu tidak perlu ditambahkan lagi ke total harian.",
  },
  {
    title: "Periksa data yang tersedia",
    body: "Riwayat yang masih kosong bisa berarti ponsel belum mengirim catatan. Periksa status sinkronisasi sebelum menyimpulkan tidak ada pemakaian.",
  },
  {
    title: "Beri ruang untuk cerita mahasiswa",
    body: "Membaca bahan kuliah dan membalas pesan sama-sama menambah waktu layar. Mahasiswa dapat menjelaskan kegiatan di balik angka itu saat bimbingan.",
  },
] as const;

const PILLARS = [
  {
    index: "01",
    indexColor: "text-success",
    role: "Mahasiswa · Aplikasi Android",
    title: "Lihat pemakaian per kelas",
    body: "Cocokkan jadwal di Android dengan kuliah yang Anda ikuti. Buka ringkasan untuk membandingkan pemakaian ponsel selama dan di luar jam kelas.",
    highlights: ["Jadwal saya", "Waktu layar", "Riwayat sinkronisasi"],
  },
  {
    index: "02",
    indexColor: "text-ink",
    role: "Dosen · Dashboard web",
    title: "Siapkan bahan bimbingan",
    body: "Tinjau riwayat mahasiswa di jurusan Anda. Pilih program studi dan periode laporan untuk melihat kapan pola pemakaian berubah, lalu bahas perubahan itu bersama mahasiswa.",
    highlights: ["Pemantauan", "Laporan", "Tanya Sinta"],
  },
  {
    index: "03",
    indexColor: "text-info",
    role: "Admin · Pengelolaan sistem",
    title: "Kelola akun dan jadwal",
    body: "Tinjau pendaftaran, tetapkan program studi, dan kelola jadwal kuliah. Data ini menentukan jadwal yang muncul di aplikasi mahasiswa dan lingkup data yang dapat dilihat dosen.",
    highlights: ["Persetujuan akun", "Data akademik", "Model analisis"],
  },
] as const;

const STEPS = [
  { num: "01", title: "Daftarkan akun", body: "Pilih peran mahasiswa atau dosen saat mendaftar. Setelah admin menyetujui akun, mahasiswa masuk di Android dan dosen masuk ke dashboard web." },
  { num: "02", title: "Periksa jadwal dan izin", body: "Di Android, cocokkan hari dan jam kuliah dengan jadwal Anda. Jika ada kelas yang belum tercantum, ajukan jadwal dari aplikasi. Tinjau izin sebelum memulai pencatatan." },
  { num: "03", title: "Buka ringkasan harian", body: "Lihat durasi layar dan berapa kali ponsel dibuka kuncinya. Penggunaan selama dua kelas pada hari yang sama dicatat terpisah, mengikuti jam kuliah WITA." },
  { num: "04", title: "Periksa status kirim", body: "Saat ponsel tidak terhubung, catatan tetap tersimpan di perangkat. Setelah kembali daring, mahasiswa bisa menjalankan sinkronisasi manual atau menunggu jadwal kirim otomatis." },
  { num: "05", title: "Bawa satu temuan ke bimbingan", body: "Pilih satu kelas atau periode yang menarik di laporan. Bandingkan catatan itu dengan pengalaman mahasiswa, lalu sepakati hal yang ingin dicoba pada pertemuan berikutnya." },
] as const;

const FEATURES = [
  { kind: "stream" as const,    title: "Riwayat per kelas", desc: "Di dashboard, catatan diperbarui saat data masuk. Sinkronisasi ulang memperbarui catatan kelas yang sama; kelas lain tetap punya baris sendiri." },
  { kind: "cluster" as const,   title: "Pola penggunaan", desc: "PCA dan K-Means native di Rust mengelompokkan pola yang mirip. Nomor kelompok bukan peringkat; skor distraksi dihitung terpisah." },
  { kind: "trend" as const,     title: "Laporan per periode", desc: "Bandingkan minggu kuliah, pilih program studi yang ingin ditinjau, lalu unduh laporan untuk dibahas saat bimbingan." },
  { kind: "ai" as const,        title: "Tanya Sinta", desc: "Asisten pemandu interaktif berbasis teks dan suara (ID/EN) di pojok kanan bawah dashboard staf untuk menjelaskan fungsi halaman, grafik, kartu, badge, dan tombol." },
  { kind: "lock" as const,      title: "Akses sesuai peran", desc: "Mahasiswa melihat catatan sendiri di Android. Dosen meninjau mahasiswa di jurusannya, sedangkan admin mengelola akses akun." },
  { kind: "cloud" as const,     title: "Catatan luring", desc: "Di aplikasi, status tertunda berarti catatan masih menunggu konfirmasi server. Mahasiswa dapat memeriksa statusnya di riwayat sinkronisasi." },
  { kind: "pin" as const,       title: "Lokasi saat kuliah", desc: "Jika izin lokasi tersedia, aplikasi memeriksa perkiraan posisi ponsel terhadap area kampus. Hasil ini bukan bukti kehadiran di ruang kelas." },
  { kind: "bell" as const,      title: "Pengingat jadwal", desc: "Mahasiswa dapat melihat jadwal berikutnya dan menerima pengingat kuliah di ponsel setelah mengizinkan notifikasi." },
] as const;

// (FOOTER_NAV is reserved for future use; nav links are currently inlined
// inside FooterNavColumn below.)

// ─── Animation + layout primitives ──────────────────────────────────────

function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const { ref, inView } = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      style={{ animationDelay: `${delay}ms` }}
      className={`${inView ? "in-view" : "opacity-0"} ${className}`}
    >
      {children}
    </div>
  );
}

function Container({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`max-w-6xl mx-auto px-6 sm:px-8 ${className}`}>{children}</div>;
}

function Section({
  children,
  id,
  bg = "",
  className = "",
}: {
  children: React.ReactNode;
  id?: string;
  bg?: string;
  className?: string;
}) {
  return (
    <section id={id} className={`${bg} py-20 sm:py-28 ${className}`}>
      {children}
    </section>
  );
}

/**
 * EyebrowLabel — small uppercase label with a leading colored dot. SAIC pattern.
 */
function EyebrowLabel({
  children,
  color = "text-success",
}: {
  children: React.ReactNode;
  color?: string;
}) {
  return (
    <span className={`eyebrow inline-flex items-center ${color}`}>
      <span className="eyebrow-dot" aria-hidden="true" />
      {children}
    </span>
  );
}

// ─── Inline SVG illustrations (line-only, ink-tinted) ────────────────────

function StudyIllustration() {
  return (
    <figure className="mx-auto w-full max-w-[360px]">
      <svg
        viewBox="0 0 360 280"
        className="w-full h-auto text-ink"
        aria-hidden="true"
      >
        {/* Bingkai pelat editorial datar + tanda registrasi sudut */}
        <rect
          x="14"
          y="14"
          width="332"
          height="252"
          rx="1.5"
          fill="var(--paper)"
          stroke="var(--hairline)"
          strokeWidth="1"
        />
        <path
          d="M14 22V14h8M338 14h8v8M14 258v8h8M338 266h8v-8"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1"
        />

        {/* Header pelat: nomor figur + zona waktu */}
        <circle cx="28" cy="30" r="2.5" fill="var(--primary)" />
        <text
          x="36"
          y="33"
          fontFamily="var(--font-jetbrains-mono), monospace"
          fontSize="7.5"
          fontWeight="600"
          letterSpacing="1.1"
          fill="currentColor"
          opacity="0.72"
        >
          FIG. 01 · KONTEKS KULIAH
        </text>
        <text
          x="336"
          y="33"
          textAnchor="end"
          fontFamily="var(--font-jetbrains-mono), monospace"
          fontSize="7"
          letterSpacing="0.9"
          fill="currentColor"
          opacity="0.55"
        >
          WITA · UTC+8
        </text>
        <line x1="24" y1="44" x2="336" y2="44" stroke="var(--hairline)" strokeWidth="1" />

        {/* Panel kiri atas: lini masa pemakaian layar vs pita jadwal kuliah */}
        <rect
          x="24"
          y="56"
          width="204"
          height="126"
          rx="1.5"
          fill="none"
          stroke="var(--hairline)"
          strokeWidth="1"
        />
        <text
          x="32"
          y="69"
          fontFamily="var(--font-jetbrains-mono), monospace"
          fontSize="6.5"
          letterSpacing="0.8"
          fill="currentColor"
          opacity="0.6"
        >
          LAYAR VS JADWAL
        </text>
        {/* Pita vertikal sesi kuliah */}
        <rect
          x="108"
          y="74"
          width="66"
          height="88"
          fill="var(--primary)"
          opacity="0.09"
        />
        <line
          x1="108"
          y1="74"
          x2="108"
          y2="162"
          stroke="var(--primary)"
          strokeWidth="1"
          strokeDasharray="2 3"
          opacity="0.55"
        />
        <line
          x1="174"
          y1="74"
          x2="174"
          y2="162"
          stroke="var(--primary)"
          strokeWidth="1"
          strokeDasharray="2 3"
          opacity="0.55"
        />
        <text
          x="141"
          y="84"
          textAnchor="middle"
          fontFamily="var(--font-jetbrains-mono), monospace"
          fontSize="6"
          fontWeight="600"
          letterSpacing="0.7"
          fill="var(--primary)"
        >
          SESI KULIAH
        </text>
        {/* Gridline horizontal */}
        <line x1="34" y1="100" x2="218" y2="100" stroke="var(--hairline)" strokeWidth="1" strokeDasharray="2 4" />
        <line x1="34" y1="126" x2="218" y2="126" stroke="var(--hairline)" strokeWidth="1" strokeDasharray="2 4" />
        <line x1="34" y1="152" x2="218" y2="152" stroke="var(--hairline)" strokeWidth="1" />
        {/* Kurva layar dasar + segmen sorotan saat sesi kuliah */}
        <polyline
          points="36,142 64,128 92,135 108,118"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points="108,118 128,104 152,110 174,121"
          fill="none"
          stroke="var(--primary)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points="174,121 196,130 216,112"
          fill="none"
          stroke="var(--ink)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="108" cy="118" r="2.75" fill="var(--paper)" stroke="var(--primary)" strokeWidth="1.5" />
        <circle cx="128" cy="104" r="2.75" fill="var(--paper)" stroke="var(--primary)" strokeWidth="1.5" />
        <circle cx="174" cy="121" r="2.75" fill="var(--paper)" stroke="var(--primary)" strokeWidth="1.5" />
        {/* Label sumbu waktu mono */}
        <text x="42" y="172" textAnchor="middle" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6" fill="currentColor" opacity="0.55">08:00</text>
        <text x="108" y="172" textAnchor="middle" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6" fill="currentColor" opacity="0.72">10:00</text>
        <text x="174" y="172" textAnchor="middle" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6" fill="currentColor" opacity="0.72">12:00</text>
        <text x="212" y="172" textAnchor="middle" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6" fill="currentColor" opacity="0.55">15:00</text>

        {/* Panel kanan atas: ruang proyeksi PCA & K-Means (Okabe-Ito) */}
        <rect
          x="240"
          y="56"
          width="96"
          height="126"
          rx="1.5"
          fill="none"
          stroke="var(--hairline)"
          strokeWidth="1"
        />
        <text
          x="248"
          y="69"
          fontFamily="var(--font-jetbrains-mono), monospace"
          fontSize="6.5"
          letterSpacing="0.8"
          fill="currentColor"
          opacity="0.6"
        >
          PCA · K-MEANS
        </text>
        <line x1="288" y1="80" x2="288" y2="168" stroke="var(--hairline)" strokeWidth="1" />
        <line x1="248" y1="124" x2="328" y2="124" stroke="var(--hairline)" strokeWidth="1" />
        {/* Klaster rendah/terkontrol (success teal) */}
        <circle cx="262" cy="144" r="2.5" fill="var(--success)" />
        <circle cx="271" cy="152" r="2" fill="var(--success)" opacity="0.85" />
        <circle cx="264" cy="156" r="2" fill="var(--success)" opacity="0.7" />
        {/* Klaster seimbang (info blue) */}
        <circle cx="281" cy="108" r="2.5" fill="var(--info)" />
        <circle cx="290" cy="116" r="2" fill="var(--info)" opacity="0.85" />
        <circle cx="275" cy="118" r="2" fill="var(--info)" opacity="0.7" />
        {/* Klaster sorotan (primary red) */}
        <circle cx="310" cy="96" r="8" fill="none" stroke="var(--primary)" strokeWidth="1" opacity="0.38" />
        <circle cx="310" cy="96" r="3" fill="var(--primary)" />
        <circle cx="318" cy="104" r="2" fill="var(--primary)" opacity="0.8" />
        <circle cx="303" cy="89" r="2" fill="var(--primary)" opacity="0.7" />

        {/* Strip alur bawah: 01 Android -> 02 Rust API -> 03 Bimbingan */}
        <line x1="24" y1="194" x2="336" y2="194" stroke="var(--hairline)" strokeWidth="1" />

        <rect x="24" y="206" width="90" height="44" rx="1.5" fill="var(--paper)" stroke="var(--hairline)" strokeWidth="1" />
        <circle cx="34" cy="221" r="2" fill="var(--success)" />
        <text x="41" y="223" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6.5" fontWeight="600" fill="currentColor" opacity="0.6">01</text>
        <text x="34" y="238" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="7.5" fontWeight="600" letterSpacing="0.5" fill="currentColor">ANDROID</text>

        <path d="M118 228h12m-3-3l3 3-3 3" fill="none" stroke="var(--ink)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />

        <rect x="135" y="206" width="90" height="44" rx="1.5" fill="var(--paper)" stroke="var(--primary)" strokeWidth="1" strokeOpacity="0.45" />
        <circle cx="145" cy="221" r="2" fill="var(--primary)" />
        <text x="152" y="223" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6.5" fontWeight="600" fill="var(--primary)">02</text>
        <text x="145" y="238" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="7.5" fontWeight="600" letterSpacing="0.5" fill="currentColor">RUST API</text>

        <path d="M229 228h12m-3-3l3 3-3 3" fill="none" stroke="var(--ink)" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />

        <rect x="246" y="206" width="90" height="44" rx="1.5" fill="var(--paper)" stroke="var(--hairline)" strokeWidth="1" />
        <circle cx="256" cy="221" r="2" fill="var(--info)" />
        <text x="263" y="223" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="6.5" fontWeight="600" fill="currentColor" opacity="0.6">03</text>
        <text x="256" y="238" fontFamily="var(--font-jetbrains-mono), monospace" fontSize="7.5" fontWeight="600" letterSpacing="0.5" fill="currentColor">BIMBINGAN</text>
      </svg>
      <figcaption className="mt-3 text-center text-xs text-ink/65">Fig. 01 — Pemetaan waktu layar, jadwal kuliah WITA, dan klaster PCA.</figcaption>
    </figure>
  );
}

/**
 * Pipeline connector — horizontal line with 5 numbered nodes for the
 * Cara Kerja section. Uses <foreignObject>-free SVG so it can be inlined
 * inside dark theme on tinted backgrounds without clipping issues.
 */
function PipelineConnector() {
  // Compute positions for 5 evenly spaced nodes along the line.
  const positions = [40, 130, 220, 310, 400];
  return (
    <svg
      viewBox="0 0 440 70"
      className="w-full h-auto max-w-[640px] mx-auto text-primary reveal-draw"
      aria-hidden="true"
    >
      <line
        x1={positions[0]}
        y1="35"
        x2={positions[positions.length - 1]}
        y2="35"
        stroke="currentColor"
        strokeWidth="1.25"
        opacity="0.5"
      />
      {positions.map((x, i) => (
        <g key={i} className="text-ink">
          <circle
            cx={x}
            cy="35"
            r="14"
            fill="var(--paper)"
            stroke="currentColor"
            strokeWidth="1.25"
          />
          <text
            x={x}
            y="35"
            dominantBaseline="central"
            textAnchor="middle"
            fontFamily="var(--font-fraunces), serif"
            fontSize="11"
            fontWeight="600"
            fill="currentColor"
          >
            {String(i + 1).padStart(2, "0")}
          </text>
        </g>
      ))}
    </svg>
  );
}

/**
 * Feature icon — picks a Lucide SVG via switch on `kind`.
 * 24x24, currentColor stroke so it inherits section tint.
 */
function FeatureIcon({ kind }: { kind: (typeof FEATURES)[number]["kind"] }) {
  const props = { className: "w-7 h-7", strokeWidth: 1.5, "aria-hidden": true } as const;
  switch (kind) {
    case "stream":  return <Activity {...props} />;
    case "cluster": return <PieChart {...props} />;
    case "trend":   return <BarChart3 {...props} />;
    case "ai":      return <MessageSquare {...props} />;
    case "lock":    return <Lock {...props} />;
    case "cloud":   return <Cloud {...props} />;
    case "pin":     return <MapPin {...props} />;
    case "bell":    return <Bell {...props} />;
  }
}

// ─── Marquee strip — SAIC-pattern horizontal ticker ─────────────────────

const MARQUEE_ITEMS = [
  "Waktu layar harian",
  "Jadwal kuliah",
  "Pemakaian per kelas",
  "Riwayat sinkronisasi",
  "Laporan program studi",
  "Bimbingan akademik",
] as const;

function MarqueeStrip() {
  // Duplicate items so the slide loop is seamless (-50% returns to start).
  const doubled = [...MARQUEE_ITEMS, ...MARQUEE_ITEMS];
  return (
    <div className="bg-ink py-6 sm:py-7 border-y border-paper/10">
      <Container>
        <div className="marquee" aria-label="Topik Monitor UNG">
          <div className="marquee-track">
            {doubled.map((item, i) => (
              <span key={i} aria-hidden={i >= MARQUEE_ITEMS.length || undefined} className="marquee-item text-paper/85">
                <span>{item}</span>
                <span className="marquee-dot text-warning" aria-hidden="true" />
              </span>
            ))}
          </div>
        </div>
      </Container>
    </div>
  );
}

// ─── Landing-specific: scroll-to-top bullet (always-visible sticky at bottom-left) ─

function ScrollToTop() {
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Kembali ke atas"
      title="Kembali ke atas"
      className="scroll-top-bullet"
    >
      <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
    </button>
  );
}


// ─── Hero (paper bg, asymmetric editorial) ───────────────────────────────

function Hero() {
  const { profile: institution } = useInstitution();
  return (
    <section className="pt-32 sm:pt-44 pb-20 sm:pb-32 relative overflow-hidden">
      {/* Editorial Softened: subtle radial warmth from top-left */}
      <span
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background: "radial-gradient(ellipse 70% 50% at 15% 0%, oklch(0.577 0.245 27.325 / 0.015) 0%, transparent 100%)",
        }}
      />

      <Container>
        <Reveal className="mb-10">
          <div className="flex items-center gap-3">
            <span className="h-px w-12 bg-ink" />
            <span className="eyebrow">
              Riset &amp; Akademik · {institution.universityName || "Universitas Negeri Gorontalo"}
            </span>
          </div>
        </Reveal>

        <div className="grid sm:grid-cols-12 gap-10 items-end">
          <Reveal delay={80} className="sm:col-span-8">
            <h1 aria-label="Monitor UNG" className="display-sans-black flex flex-col uppercase text-[clamp(3rem,10vw,8.5rem)] text-ink leading-[0.95]">
              <CyclingWord
                words={["Monitor", "Imato"]}
                interval={2000}
              />
              <span>UNG</span>
            </h1>
          </Reveal>

          <Reveal delay={200} className="sm:col-span-4">
            <StudyIllustration />
          </Reveal>
        </div>

        <div className="grid sm:grid-cols-12 gap-6 mt-14">
          <Reveal delay={260} className="sm:col-span-7">
            <p className="text-base sm:text-lg text-ink/75 leading-relaxed max-w-xl">
              Berapa banyak waktu layar Anda yang bertepatan dengan jam kuliah?
              Monitor UNG membantu mahasiswa melihatnya di Android. Dosen dapat
              memakai riwayat per kelas sebagai bahan bimbingan akademik.
            </p>
          </Reveal>

          <Reveal delay={320} className="sm:col-span-5">
            <div className="flex flex-col sm:items-end gap-3">
              <Link href="/login" className="editorial-cta">
                Masuk dashboard staf
                <ArrowUpRight className="h-4 w-4" />
              </Link>
              <Link href="/register" className="editorial-ghost">
                Daftar sebagai mahasiswa atau dosen
              </Link>
            </div>
          </Reveal>
        </div>

        <Reveal delay={400}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-8 gap-y-10 mt-20 sm:mt-28 pt-10 border-t border-hairline">
            {[
              { value: "Android", label: "Aplikasi mahasiswa", size: "text-3xl sm:text-4xl" },
              { value: "Web", label: "Dashboard dosen & admin", size: "text-4xl sm:text-5xl" },
              { value: "PCA", label: "Analisis bersama K-Means", size: "text-4xl sm:text-5xl" },
              { value: "WITA", label: "Waktu kegiatan akademik", size: "text-4xl sm:text-5xl" },
            ].map((m) => (
              <div key={m.label}>
                <p className={`display ${m.size} text-ink leading-[0.85]`}>{m.value}</p>
                <p className="eyebrow-sm mt-3 text-ink/65">{m.label}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </Container>
    </section>
  );
}

// ─── Manifesto / Tentang (amber-tint) ───────────────────────────────────

function Manifesto() {
  return (
    <Section id="tentang" bg="bg-section-amber">
      <Container>
        <Reveal>
          <EyebrowLabel color="text-success">Tentang</EyebrowLabel>
        </Reveal>

        <Reveal delay={80}>
          <h2 className="display-sans text-4xl sm:text-5xl lg:text-6xl text-ink mt-6 leading-[0.95] max-w-4xl">
            Waktu layar perlu <span className="display-italic">konteks kuliah.</span>
          </h2>
        </Reveal>

        <Reveal delay={180} className="max-w-3xl mt-10">
          <p className="text-base sm:text-lg text-ink/80 leading-relaxed">
            Dua mahasiswa bisa punya waktu layar harian yang sama. Yang satu banyak
            memakai ponsel sebelum kelas, yang lain saat praktikum. Jadwal membantu
            membedakan kapan pemakaian terjadi. Untuk memahami alasannya, tanyakan
            kepada mahasiswa.
          </p>
        </Reveal>

        {/* 2×2 tenets grid (replaces the previous vertical list) */}
        <div className="grid md:grid-cols-2 mt-16 sm:mt-24">
          {TENETS.map((t, i) => {
            return (
              <Reveal
                key={t.title}
                delay={i * 60}
                className={`tenet-card p-8 sm:p-10 lg:p-12 border-hairline ${
                  i < 2 ? "border-b" : ""
                } ${i % 2 === 0 ? "md:border-r" : ""}`}
              >
                <div className="flex items-start justify-between gap-6 mb-6">
                  <span className={`eyebrow-sm ${i === 1 ? "text-ink" : i === 2 ? "text-info" : i === 3 ? "text-warning" : "text-success"}`}>
                    Prinsip {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="display-sans text-2xl sm:text-3xl text-ink leading-tight">
                  {t.title}
                </h3>
                <p className="text-base text-ink/80 leading-relaxed mt-5">
                  {t.body}
                </p>
              </Reveal>
            );
          })}
        </div>

        {/* Pull quote — serif italic, set on the same warm field */}
        <Reveal delay={300}>
          <div className="mt-16 sm:mt-24 max-w-3xl">
            <p className="display-italic text-3xl sm:text-4xl lg:text-5xl text-ink leading-[1.05]">
              &ldquo;Saat ponsel paling sering dipakai di kelas ini, apa yang sedang Anda kerjakan?&rdquo;
            </p>
            <p className="eyebrow-sm mt-6 text-ink/55">
              Contoh pertanyaan saat bimbingan
            </p>
          </div>
        </Reveal>
      </Container>
    </Section>
  );
}

// ─── Architecture / Sistem (brand tint) ──────────────────────────────────

function Architecture() {
  return (
    <Section id="sistem" bg="bg-section-brand">
      <Container>
        <Reveal>
          <EyebrowLabel color="text-ink">Untuk Pengguna</EyebrowLabel>
        </Reveal>

        <Reveal delay={80}>
          <h2 className="display-sans text-4xl sm:text-5xl lg:text-6xl text-ink mt-6 leading-[0.95] max-w-4xl">
            Siapa memakai Monitor UNG?
          </h2>
        </Reveal>

        <Reveal delay={180} className="max-w-3xl mt-8">
          <p className="text-base sm:text-lg text-ink/80 leading-relaxed">
            Mulailah dari peran Anda. Mahasiswa menggunakan aplikasi Android
            sehari-hari. Dosen dan admin mengakses dashboard melalui browser.
          </p>
        </Reveal>

        <div className="grid md:grid-cols-3 mt-16 sm:mt-20 border-t border-hairline">
          {PILLARS.map((p, i) => {
            return (
              <Reveal
                key={p.index}
                delay={120 + i * 80}
                className={`pillar-card p-8 sm:p-10 lg:p-12 border-hairline md:border-b-0 border-b last:border-b-0 ${
                  i < 2 ? "md:border-r" : ""
                }`}
              >
                <span className={`eyebrow-sm ${p.indexColor} block`}>
                  Peran {p.index}
                </span>
                <p className="eyebrow mt-2">{p.role}</p>
                <h3 className="display-sans text-2xl sm:text-3xl text-ink mt-3 leading-tight">
                  {p.title}
                </h3>
                <p className="text-base text-ink/80 leading-relaxed mt-5">
                  {p.body}
                </p>
                <div className="mt-8 pt-6 border-t border-hairline">
                  <p className="eyebrow-sm mb-3">Ruang kerja</p>
                  <div className="flex flex-wrap gap-2">
                    {p.highlights.map((t) => (
                      <span key={t} className="tag-pill text-ink/70">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </Container>
    </Section>
  );
}

// ─── Cara Kerja (teal-tint) ─────────────────────────────────────────────

function HowItWorks() {
  return (
    <Section id="cara-kerja" bg="bg-section-teal">
      <Container>
        <Reveal>
          <EyebrowLabel color="text-success">Cara Kerja</EyebrowLabel>
        </Reveal>

        <Reveal delay={80}>
          <h2 className="display-sans text-4xl sm:text-5xl lg:text-6xl text-ink mt-6 leading-[0.95] max-w-4xl">
            Dari persetujuan hingga pendampingan.
          </h2>
        </Reveal>

        <Reveal delay={200} className="mt-16 sm:mt-20">
          <PipelineConnector />
        </Reveal>

        {/* Step list — 2 columns on wide screens for density */}
        <div className="grid md:grid-cols-2 gap-x-12 gap-y-0 mt-12">
          {STEPS.map((s, i) => (
            <Reveal
              key={s.num}
              delay={i * 50}
              className="step-item py-8 border-t border-hairline flex gap-6"
            >
              <span className="step-node text-success shrink-0">{s.num}</span>
              <div>
                <h3 className="display-sans text-xl sm:text-2xl text-ink leading-tight">
                  {s.title}
                </h3>
                <p className="text-base text-ink/80 leading-relaxed mt-3">
                  {s.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </Section>
  );
}

// ─── Fitur (fuchsia-tint, 2x4 grid cards) ───────────────────────────────

function Features() {
  return (
    <Section id="fitur" bg="bg-section-fuchsia">
      <Container>
        <Reveal>
          <EyebrowLabel color="text-warning">Fitur</EyebrowLabel>
        </Reveal>

        <Reveal delay={80}>
          <h2 className="display-sans text-4xl sm:text-5xl lg:text-6xl text-ink mt-6 leading-[0.95] max-w-4xl">
            Apa yang bisa dibaca dari catatan kuliah?
          </h2>
        </Reveal>

        <Reveal delay={180} className="max-w-3xl mt-8">
          <p className="text-base sm:text-lg text-ink/80 leading-relaxed">
            Mulai dari riwayat satu kelas. Untuk melihat apakah pola yang sama
            muncul pada minggu lain, buka laporan dan pilih periodenya.
          </p>
        </Reveal>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 mt-16 sm:mt-20 border-t border-hairline">
          {FEATURES.map((f, i) => (
            <Reveal
              key={f.title}
              delay={i * 50}
              className="feature-card p-6 sm:p-8 border-hairline border-b lg:border-b-0 sm:[&:nth-child(2n)]:border-r lg:[&:nth-child(2n)]:border-r-0 lg:[&:nth-child(4n-3)]:border-r [&:nth-last-child(-n+2)]:sm:border-b-0 [&:nth-last-child(-n+4)]:lg:border-b-0"
            >
              <div className="flex items-center justify-between mb-6">
                <span className="text-ink feature-card-icon">{f.kind ? <FeatureIcon kind={f.kind} /> : null}</span>
                <span className="eyebrow-sm text-ink/55">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              <h3 className="display-sans text-xl text-ink leading-tight">
                {f.title}
              </h3>
              <p className="text-sm text-ink/80 leading-relaxed mt-3">
                {f.desc}
              </p>
            </Reveal>
          ))}
        </div>
      </Container>
    </Section>
  );
}

// ─── Tech Stack (paper — visual rest between tints) ─────────────────────

function TechStack() {
  // Tiap tech punya tautan ke dokumentasi / situs resminya. `home` dipakai
  // untuk kategori abstrak (RBAC, dll) yang tidak punya satu halaman
  // dokumentasi, tetap ditautkan ke repo bila tersedia, atau ke anchor
  // kosong sebagai fallback.
  const groups: { label: string; items: { name: string; url: string }[] }[] = [
    {
      label: "Backend",
      items: [
        { name: "Rust",           url: "https://www.rust-lang.org/" },
        { name: "Axum",           url: "https://docs.rs/axum/latest/axum/" },
        { name: "Tokio",          url: "https://tokio.rs/" },
        { name: "sqlx",           url: "https://docs.rs/sqlx/latest/sqlx/" },
        { name: "PostgreSQL",     url: "https://www.postgresql.org/docs/" },
        { name: "Redis",          url: "https://redis.io/docs/" },
        { name: "MQTT Mosquitto", url: "https://mosquitto.org/documentation/" },
        { name: "WebSocket",      url: "https://developer.mozilla.org/docs/Web/API/WebSockets_API" },
      ],
    },
    {
      label: "Frontend",
      items: [
        { name: "Next.js",       url: "https://nextjs.org/docs" },
        { name: "React 19",      url: "https://react.dev/" },
        { name: "TypeScript",    url: "https://www.typescriptlang.org/docs/" },
        { name: "Tailwind v4",   url: "https://tailwindcss.com/docs" },
        { name: "Recharts",      url: "https://recharts.org/en-US/" },
        { name: "Leaflet",       url: "https://leafletjs.com/reference.html" },
      ],
    },
    {
      label: "Mobile",
      items: [
        { name: "Kotlin",            url: "https://kotlinlang.org/docs/home.html" },
        { name: "Jetpack Compose",   url: "https://developer.android.com/develop/ui/compose" },
        { name: "Hilt",              url: "https://developer.android.com/training/dependency-injection/hilt-android" },
        { name: "Room",              url: "https://developer.android.com/training/data-storage/room" },
        { name: "SQLCipher",         url: "https://www.zetetic.net/sqlcipher/sqlcipher-for-android/" },
        { name: "WorkManager",       url: "https://developer.android.com/topic/libraries/architecture/workmanager" },
      ],
    },
    {
      label: "ML & Data",
      items: [
        { name: "Rust Native ML",      url: "https://www.rust-lang.org/" },
        { name: "PCA",                 url: "https://en.wikipedia.org/wiki/Principal_component_analysis" },
        { name: "K-Means",             url: "https://en.wikipedia.org/wiki/K-means_clustering" },
        { name: "Silhouette",          url: "https://en.wikipedia.org/wiki/Silhouette_(clustering)" },
        { name: "Feature Engineering", url: "https://en.wikipedia.org/wiki/Feature_engineering" },
      ],
    },
    {
      label: "Asisten & Suara",
      items: [
        { name: "Sherpa-ONNX",    url: "https://k2-fsa.github.io/sherpa/onnx/" },
        { name: "Vosk ASR",       url: "https://alphacephei.com/vosk/" },
        { name: "ElevenLabs TTS", url: "https://elevenlabs.io/docs" },
        { name: "Groq LLM",       url: "https://console.groq.com/docs" },
      ],
    },
    {
      label: "Security",
      items: [
        { name: "JWT HttpOnly",     url: "https://owasp.org/www-community/HttpOnly" },
        { name: "bcrypt",           url: "https://en.wikipedia.org/wiki/Bcrypt" },
        { name: "Redis Rate Limit", url: "https://redis.io/docs/" },
        { name: "RBAC",             url: "https://en.wikipedia.org/wiki/Role-based_access_control" },
        { name: "Biometric",        url: "https://developer.android.com/training/sign-in/biometric-auth" },
      ],
    },
  ];
  return (
    <Section id="teknologi">
      <Container>
        <Reveal>
          <EyebrowLabel color="text-ink">Teknologi Pendukung</EyebrowLabel>
        </Reveal>

        <Reveal delay={80}>
          <h2 className="display-sans text-3xl sm:text-4xl lg:text-5xl text-ink mt-6 leading-[0.95] max-w-3xl">
            Teknologi di balik sistem.
          </h2>
        </Reveal>

        <Reveal delay={140}>
          <p className="text-base sm:text-lg text-ink/65 leading-relaxed mt-6 max-w-2xl">
            Seluruh layanan backend dan pipeline analisis berjalan native di
            Rust tanpa runtime Python. Setiap komponen punya tautan ke
            dokumentasi resminya.
          </p>
        </Reveal>

        <div className="mt-12 sm:mt-16 border-t border-hairline">
          {groups.map((g, gi) => (
            <Reveal
              key={g.label}
              delay={gi * 40}
              className="py-6 sm:py-8 border-b border-hairline"
            >
              <div className="grid sm:grid-cols-12 gap-6 items-center">
                <span className="eyebrow-sm sm:col-span-3 text-ink/55">{g.label}</span>
                <div className="sm:col-span-9 flex flex-wrap gap-2">
                  {g.items.map((it) => (
                    <a
                      key={it.name}
                      href={it.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tag-pill text-ink/70 hover:text-ink hover:border-primary hover:bg-primary/[0.04] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
                    >
                      {it.name}
                      <ArrowUpRight className="h-3 w-3 opacity-50" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </Container>
    </Section>
  );
}

function LandingFooter() {
  // Footer sits on bg-section-ink (hardcoded dark slab). Use the
  // Wave 3 fix #11: read version from /api/status (hoisted here from
  // LandingView so the Footer can use the value too).
  const version = useVersion("");
  const { profile: institution } = useInstitution();
  const instName = institution.universityName || "Universitas Negeri Gorontalo";
  // text-on-section-ink/* utilities instead of text-paper/* — in dark mode
  // --paper flips to dark and paper-text collapses to invisible.
  return (
    <footer className="bg-section-ink">
      <Container className="py-20 sm:py-28">
        <div className="grid sm:grid-cols-12 gap-10">
          {/* Brand + address block */}
          <div className="sm:col-span-5">
            <div className="flex items-center gap-3 mb-6">
              <Image
                src={UNG_LOGO}
                alt="UNG"
                width={32}
                height={32}
                className="h-8 w-8 object-contain"
              />
              <span className="display-sans-uc text-base text-on-section-ink tracking-[0.12em]">Monitor UNG</span>
            </div>
            <p className="text-sm text-on-section-ink/70 leading-relaxed max-w-md">
              Catatan waktu layar dan jadwal kuliah untuk mendukung bimbingan
              akademik di {instName}.
            </p>
            <address className="not-italic mt-8 text-xs text-on-section-ink/55 font-mono leading-relaxed">
              {instName}
              <br />
              Jl. Jend. Sudirman No.6, Kota Gorontalo
              <br />
              Provinsi Gorontalo, Indonesia 96128
            </address>
          </div>

          {/* 3-col nav dense */}
          <div className="sm:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2">
            <div>
              <span className="eyebrow-sm text-on-section-ink/45">Sistem</span>
              {TOPIC_LINKS.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  className="footer-nav-row text-on-section-ink/80 hover:text-on-section-ink"
                >
                  {l.label}
                </a>
              ))}
            </div>
            <div>
              <span className="eyebrow-sm text-on-section-ink/45">Akun</span>
              <Link href="/login" className="footer-nav-row text-on-section-ink/80">
                Masuk Sistem
              </Link>
              <Link href="/register" className="footer-nav-row text-on-section-ink/80">
                Daftar
              </Link>
              <Link href="/privacy" className="footer-nav-row text-on-section-ink/80">
                Kebijakan Privasi
              </Link>
            </div>
            <div>
              <span className="eyebrow-sm text-on-section-ink/45">Lainnya</span>
              <Link
                href="/kontributor"
                className="footer-nav-row text-on-section-ink/80 hover:text-on-section-ink"
              >
                Pengembang dan kontributor
              </Link>
              <a
                href="https://saic.edu"
                target="_blank"
                rel="noopener noreferrer"
                className="footer-nav-row text-on-section-ink/80"
              >
                Referensi Desain
              </a>
            </div>
          </div>
        </div>

        {/* Baris 2: lisensi + source code + privasi + build */}
        <div className="mt-8 pt-4 border-t border-on-section-ink/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs text-on-section-ink/55">
              <Shield className="h-3.5 w-3.5 shrink-0" />
              Akademik &amp; Riset Internal
            </span>
            <span className="text-on-section-ink/20">·</span>
            <Link
              href="/privacy"
              className="inline-flex items-center gap-1.5 text-xs text-on-section-ink/55 hover:text-on-section-ink transition-colors"
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              Kebijakan Privasi
            </Link>
            {version && <>
              <span className="text-on-section-ink/20">·</span>
              <span className="text-xs text-on-section-ink/55 font-mono">Server {version}</span>
            </>}
          </div>
        </div>

        {/* Baris 3: copyright + build by */}
        <div className="mt-6 pb-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-xs text-on-section-ink/55">
            © 2026 {instName} · Sistem Monitoring Distraksi
          </p>
        </div>
      </Container>
    </footer>
  );
}

// ─── Root view ───────────────────────────────────────────────────────────

export function LandingView() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <PublicHeader />
      <main>
        <Hero />
        <MarqueeStrip />
        <Manifesto />
        <Architecture />
        <HowItWorks />
        <Features />
        <TechStack />
      </main>
      <LandingFooter />
      <ScrollToTop />
    </div>
  );
}

// ─── Cycling word: gentian bahasa daerah Indonesia ───────────────────────

interface CyclingWordProps {
  words: string[];
  interval?: number;
  className?: string;
}

// Keep both title lines fixed while the local-language accent changes.
function CyclingWord({ words, interval = 2000, className }: CyclingWordProps) {
  const [i, setI] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || words.length < 2) return;
    const id = setInterval(() => {
      setI((p) => (p + 1) % words.length);
    }, interval);
    return () => clearInterval(id);
  }, [words.length, interval]);

  const isImato = words[i] === "Imato";

  return (
    <span className={`relative block pb-6 ${className ?? ""}`} aria-hidden="true">
      <span
        key={i}
        className={isImato ? "inline-block cycle-imato animate-cycle-fade" : "inline-block animate-cycle-fade"}
      >
        {words[i]}
      </span>
      {isImato ? (
        <span className="cycle-imato-label" aria-hidden="true">
          Gorontalo
        </span>
      ) : (
        <span className="cycle-imato-label-slot" aria-hidden="true">
          Gorontalo
        </span>
      )}
    </span>
  );
}

// ─── end of CyclingWord ───────────────────────────────────────────────────
