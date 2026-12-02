import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";

export const metadata: Metadata = {
  title: "Pengembang dan kontributor · Monitor UNG",
  description: "Kenali pengembang Monitor UNG dan kontributor yang membantu lewat bimbingan, alat pengembangan, dan pengujian.",
};

const contributors = [
  ["dsshapr", "Mengenalkan Linux serta membantu penelusuran masalah pada server dan jaringan."],
  ["syrauff", "Mengenalkan lingkungan pengembangan web dan pembelajaran mesin yang menjadi dasar sistem ini."],
  ["rajdeep-3305", "Membuat perangkat RubyX yang digunakan dalam pengembangan dan pengujian Android."],
  ["ramdanolii14", "Membantu menyiapkan lingkungan pengembangan Android dan menguji aplikasi dalam berbagai skenario."],
  ["rifqi1146", "Menyediakan referensi untuk alur percakapan dan penyesuaian model pada fitur asisten AI."],
  ["tiann", "Mempermudah penelusuran masalah aplikasi melalui akses root pada perangkat Android."],
  ["DP-Hridayan", "Membuat Ashellyou, alat bantu untuk menelusuri masalah selama pengembangan sistem."],
] as const;

export default function ContributorsPage() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <PublicHeader />
      <main className="mx-auto max-w-5xl px-6 pt-28 pb-20 sm:px-8 sm:pt-36">
        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-ink/70 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden="true" /> Beranda
        </Link>
        <h1 className="display-sans mt-4 max-w-3xl text-4xl leading-tight sm:text-6xl">Pengembang dan kontributor</h1>
        <section aria-labelledby="pengembang" className="mt-10 grid gap-6 border-y border-hairline py-10 sm:grid-cols-[10rem_1fr]">
          <Image src="https://avatars.githubusercontent.com/u/126993715?v=4" alt="" width={160} height={160} className="team-avatar aspect-square w-28 object-cover sm:w-40" />
          <div>
            <p className="eyebrow-sm">Pengembang · Universitas Negeri Gorontalo</p>
            <h2 id="pengembang" className="display-sans mt-2 text-3xl sm:text-4xl">Muhammad Hary Bayu Risky</h2>
            <p className="mt-3 max-w-prose leading-relaxed text-ink/80">Mengembangkan Monitor UNG, dari aplikasi Android mahasiswa hingga dashboard yang digunakan dosen untuk pendampingan akademik.</p>
            <a href="https://github.com/Ryetodd21" className="editorial-ghost mt-3">GitHub @Ryetodd21 <ArrowUpRight className="size-4" aria-hidden="true" /></a>
          </div>
        </section>
        <section aria-labelledby="kontributor" className="mt-12">
          <h2 id="kontributor" className="display-sans text-3xl sm:text-4xl">Kontributor</h2>
          <p className="mt-3 text-ink/80">Terima kasih atas bimbingan, alat pengembangan, dan waktu yang diberikan untuk menguji Monitor UNG.</p>
          <ul className="mt-6 grid gap-x-10 sm:grid-cols-2">
            {contributors.map(([handle, contribution]) => (
              <li key={handle} className="flex gap-4 border-t border-hairline py-6">
                <Image src={`https://avatars.githubusercontent.com/${handle}?v=4`} alt="" width={48} height={48} className="size-12 shrink-0 rounded-full object-cover" />
                <div>
                  <a href={`https://github.com/${handle}`} className="inline-flex min-h-11 items-center gap-1 font-mono text-sm text-primary hover:underline" aria-label={`Profil GitHub @${handle}`}>
                    @{handle} <ArrowUpRight className="size-4" aria-hidden="true" />
                  </a>
                  <p className="text-sm leading-relaxed text-ink/80">{contribution}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
