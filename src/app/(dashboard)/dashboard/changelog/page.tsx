import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ChangelogList } from "./_components/changelog-list";
import { LATEST_CHANGE_DATE } from "./_components/_data";

export const metadata: Metadata = {
  title: "Changelog · Monitor UNG",
  robots: { index: false, follow: false },
};

export default async function ChangelogPage() {
  const token = (await cookies()).get("access_token")?.value;
  if (!token) redirect("/login");

  // AuthGuard controls the shell; authorize here before sending any release notes.
  const api = process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
  const res = await fetch(new URL("/api/auth/me", api), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 401) redirect("/login");
  if (res.status === 403) notFound();
  if (!res.ok) throw new Error("Sesi belum dapat diperiksa.");
  const { role } = await res.json();
  if (role !== "admin" && role !== "dosen") notFound();

  return (
    <div className="mx-auto max-w-5xl pb-10">
      <header className="mb-10 border-b border-hairline pb-6">
        <p className="eyebrow-sm text-muted-foreground">Ruang kerja staf · {LATEST_CHANGE_DATE}</p>
        <h1 className="display-sans mt-3 text-3xl text-ink sm:text-5xl">Changelog</h1>
        <p className="mt-4 max-w-prose text-ink/75">Pilih catatan untuk melihat perubahan pada tiap komponen Monitor UNG. Label “Belum dirilis” menandai perubahan yang sudah diuji secara lokal, tetapi belum tersedia di layanan publik atau APK yang dibagikan.</p>
      </header>
      <ChangelogList />
    </div>
  );
}
