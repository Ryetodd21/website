import type { Metadata } from "next";
import { LandingView } from "./_components/landing-view";

const title = "Monitor UNG · Waktu layar dan jadwal kuliah";
const description = "Bandingkan waktu layar harian dengan pemakaian ponsel saat kuliah. Mahasiswa melihat ringkasan di Android; dosen membaca riwayat per kelas untuk bimbingan akademik.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    title,
    description,
    type: "website",
  },
};

export default function HomePage() {
  return <LandingView />;
}
