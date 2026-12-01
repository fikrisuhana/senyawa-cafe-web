import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/db";
import FeedbackForm from "@/components/FeedbackForm";
import MejaShell from "@/components/MejaShell";
import { toOrderMode } from "@/lib/table-order";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ruang Senyawa", robots: { index: false } };

/**
 * PUBLIK: halaman saat pelanggan scan QR di meja (domain outlet).
 * Pesan dari meja aktif → pilih "Pesan" atau "Kritik & saran"; kalau tidak → langsung form kritik & saran.
 */
export default async function MejaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [table, sets] = await Promise.all([
    prisma.diningTable.findUnique({ where: { token } }),
    prisma.setting.findMany({ where: { key: { in: ["feedbackOn", "orderOn"] } } }),
  ]);
  const val = (k: string) => sets.find((s) => s.key === k)?.value;
  const active = !!table?.active;
  const fb = active && val("feedbackOn") === "1";
  const mode = active ? toOrderMode(val("orderOn")) : "off";

  if (mode !== "off")
    return (
      <MejaShell footer={mode === "order" ? "Pesan & kritik dari QR ini langsung sampai ke kasir." : "Kritik & saran dari QR ini langsung dibaca pengelola."}>
        <div className="mt-8">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Halo! Mau ngapain nih?</h1>
          <p className="mt-1 text-sm text-stone-500">{mode === "order" ? "Pesan dari meja tanpa antre, bayar QRIS atau di kasir." : "Intip menu dulu, pesannya langsung ke kasir ya."}</p>
        </div>
        <div className="mt-6 space-y-3">
          <Link href={`/m/${token}/pesan`} className="flex items-center gap-4 rounded-3xl bg-emerald-900 p-5 text-white shadow-lg shadow-emerald-900/20 active:scale-[.98]">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-3xl">☕</span>
            <span className="flex-1">
              <span className="block text-xl font-bold">{mode === "order" ? "Pesan dari meja" : "Lihat menu"}</span>
              <span className="block text-sm text-emerald-100/80">{mode === "order" ? "Lihat menu & kirim pesanan ke kasir" : "Menu & harga hari ini"}</span>
            </span>
            <span className="text-2xl text-emerald-200">›</span>
          </Link>
          {fb && (
            <Link href={`/m/${token}/saran`} className="flex items-center gap-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm active:scale-[.98]">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-3xl">💬</span>
              <span className="flex-1">
                <span className="block text-lg font-bold">Kritik & saran</span>
                <span className="block text-sm text-stone-500">Anonim, langsung dibaca pengelola</span>
              </span>
              <span className="text-2xl text-stone-300">›</span>
            </Link>
          )}
        </div>
      </MejaShell>
    );

  return (
    <MejaShell footer="Tanpa nama, tanpa nomor — masukanmu langsung dibaca pengelola.">
      {fb ? (
        <FeedbackForm token={token} />
      ) : (
        <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">QR ini belum aktif. Silakan sampaikan langsung ke kasir ya 🙏</div>
      )}
    </MejaShell>
  );
}
