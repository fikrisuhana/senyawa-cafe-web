import { prisma } from "./db";

/**
 * HARGA BAHAN & HPP.
 *  - avgCost bahan = RATA-RATA TERTIMBANG belanja yang menambah stok bahan itu, 90 hari terakhir
 *    (Σ total belanja ÷ Σ jumlah satuan dasar yang masuk). Tak ada belanja 90 hari → semua riwayat.
 *  - costManual (diatur pusat) menimpa avgCost.
 *  - Menu costMode AUTO → HPP per porsi = Σ resep × harga bahan (+ bahan opsi varian terpilih),
 *    dihitung SAAT transaksi lalu dikunci di transaksi (laporan lama tak berubah kalau harga naik).
 */
const WINDOW_DAYS = 90;

export const effCost = (p: { avgCost: number; costManual: number | null }) => (p.costManual != null ? p.costManual : p.avgCost);

/** Hitung ulang avgCost bahan tertentu (atau semua) dari riwayat belanja. */
export async function refreshAvgCost(packagingIds?: string[]) {
  const packs = await prisma.packaging.findMany({ where: packagingIds ? { id: { in: packagingIds } } : {}, select: { id: true, avgCost: true } });
  if (!packs.length) return;
  const moves = await prisma.stockMovement.findMany({
    where: { type: "RESTOCK", packagingId: { in: packs.map((p) => p.id) }, transactionId: { not: null }, delta: { gt: 0 } },
    select: { packagingId: true, delta: true, transactionId: true, createdAt: true },
  });
  const purchases = await prisma.purchase.findMany({ where: { id: { in: moves.map((m) => m.transactionId!) } }, select: { id: true, total: true } });
  const total = new Map(purchases.map((p) => [p.id, p.total]));
  const since = Date.now() - WINDOW_DAYS * 86400_000;
  for (const p of packs) {
    const mine = moves.filter((m) => m.packagingId === p.id && total.has(m.transactionId!) && (total.get(m.transactionId!) || 0) > 0);
    const recent = mine.filter((m) => m.createdAt.getTime() >= since);
    const use = recent.length ? recent : mine;
    const qty = use.reduce((s, m) => s + m.delta, 0);
    const avg = qty > 0 ? use.reduce((s, m) => s + (total.get(m.transactionId!) || 0), 0) / qty : 0;
    if (Math.abs(avg - p.avgCost) > 1e-6) await prisma.packaging.update({ where: { id: p.id }, data: { avgCost: avg } });
  }
}

/** Bahan yang ikut di sebuah belanja → hitung ulang harganya (dipanggil setelah belanja dibuat/dihapus). */
export async function refreshAvgCostForPurchase(purchaseId: string) {
  const m = await prisma.stockMovement.findMany({ where: { transactionId: purchaseId, type: "RESTOCK" }, select: { packagingId: true } });
  if (m.length) await refreshAvgCost([...new Set(m.map((x) => x.packagingId))]);
}

/** HPP per porsi dari resep (+ opsi varian terpilih). Balik { cost, missing } (missing = bahan tanpa harga). */
export function recipeCost(
  stocks: { packagingId: string; qty: number }[],
  optionStocks: { packagingId: string; qty: number }[],
  price: Map<string, number>,
): { cost: number; missing: number } {
  let cost = 0;
  let missing = 0;
  for (const s of [...stocks, ...optionStocks]) {
    const c = price.get(s.packagingId) || 0;
    if (c <= 0) missing++;
    cost += s.qty * c;
  }
  return { cost: Math.round(cost), missing };
}

export async function priceMap(): Promise<Map<string, number>> {
  const packs = await prisma.packaging.findMany({ select: { id: true, avgCost: true, costManual: true } });
  return new Map(packs.map((p) => [p.id, effCost(p)]));
}
