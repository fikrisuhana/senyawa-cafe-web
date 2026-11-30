import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import MejaShell from "@/components/MejaShell";
import OrderClient from "@/components/OrderClient";
import { orderMode, publicMenu } from "@/lib/table-order";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Menu", robots: { index: false } };

/**
 * PUBLIK: menu dari QR meja.
 * Mode "order" → keranjang & kirim pesanan ke kasir; mode "menu" → lihat menu saja (pesan di kasir).
 */
export default async function PesanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [table, mode] = await Promise.all([prisma.diningTable.findUnique({ where: { token } }), orderMode()]);
  if (!table?.active || mode === "off")
    return (
      <MejaShell back={`/m/${token}`}>
        <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-6 text-center text-sm text-stone-600">Menu belum tersedia lewat QR. Tanya langsung ke kasir ya 🙏</div>
      </MejaShell>
    );
  return (
    <MejaShell back={`/m/${token}`}>
      <OrderClient token={token} needName={table.number === 0} menu={await publicMenu()} viewOnly={mode === "menu"} />
    </MejaShell>
  );
}
