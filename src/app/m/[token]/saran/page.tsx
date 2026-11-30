import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import FeedbackForm from "@/components/FeedbackForm";
import MejaShell from "@/components/MejaShell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kritik & saran", robots: { index: false } };

/** PUBLIK: kritik & saran (dari halaman pilihan QR meja). */
export default async function SaranPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [table, on] = await Promise.all([prisma.diningTable.findUnique({ where: { token } }), prisma.setting.findUnique({ where: { key: "feedbackOn" } })]);
  const ok = !!(table?.active && on?.value === "1");
  return (
    <MejaShell back={`/m/${token}`} footer="Tanpa nama, tanpa nomor — masukanmu langsung dibaca pengelola.">
      {ok ? (
        <FeedbackForm token={token} />
      ) : (
        <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">Kritik & saran belum aktif. Sampaikan langsung ke kasir ya 🙏</div>
      )}
    </MejaShell>
  );
}
