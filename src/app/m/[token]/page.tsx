import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import FeedbackForm from "@/components/FeedbackForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kritik & saran", robots: { index: false } };

/** PUBLIK: halaman saat pelanggan scan QR di meja (domain outlet). */
export default async function MejaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [table, on, s] = await Promise.all([
    prisma.diningTable.findUnique({ where: { token } }),
    prisma.setting.findUnique({ where: { key: "feedbackOn" } }),
    getSettings(),
  ]);
  const ok = !!(table?.active && on?.value === "1");
  return (
    <main className="min-h-screen bg-[#f6f2ea] text-stone-900">
      <div className="mx-auto flex min-h-screen max-w-md flex-col px-5 py-8">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 overflow-hidden rounded-2xl bg-emerald-900 shadow-md">
            {s.logoImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={s.logoImage} alt="logo" className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-xl font-bold text-[#f6f2ea]">Sē</span>
            )}
          </div>
          <p className="text-lg font-bold tracking-tight">{s.storeName}</p>
        </div>
        {ok ? (
          <FeedbackForm token={token} />
        ) : (
          <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">QR ini belum aktif. Silakan sampaikan langsung ke kasir ya 🙏</div>
        )}
        <p className="mt-auto pt-10 text-center text-[11px] text-stone-400">Tanpa nama, tanpa nomor — masukanmu langsung dibaca pengelola.</p>
      </div>
    </main>
  );
}
