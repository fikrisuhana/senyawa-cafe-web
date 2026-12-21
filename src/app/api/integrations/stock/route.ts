import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { syncCatalogToSheet, syncOpsToSheet } from "@/lib/gsheet";

/**
 * HITUNG STOK dari aplikasi PUSAT (timetable). X-Integration-Key.
 * GET  → stok semua bahan saat ini.
 * POST { items: [{ packaging (NAMA bahan), stock }], by? } → stok disamakan dengan jumlah sebenarnya
 *      (satuan dasar). Semua baris tersimpan atau tidak sama sekali. Tidak mencatat pengeluaran.
 */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const packs = await prisma.packaging.findMany({ orderBy: { name: "asc" }, select: { name: true, unit: true, buyUnit: true, buyFactor: true, stock: true } });
  return NextResponse.json({ ok: true, packagings: packs });
}

export async function POST(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const b = await req.json().catch(() => null);
  const want = new Map<string, number>();
  for (const it of Array.isArray(b?.items) ? (b.items as { packaging?: unknown; stock?: unknown }[]) : []) {
    const name = String(it?.packaging || "").trim();
    const stock = typeof it?.stock === "number" ? Math.round(it.stock) : NaN;
    if (!name || !(stock >= 0 && stock <= 1_000_000_000)) return NextResponse.json({ error: `Jumlah stok tidak valid: ${name || "(tanpa nama)"}` }, { status: 400 });
    want.set(name, stock);
  }
  if (!want.size || want.size > 500) return NextResponse.json({ error: "Tidak ada bahan yang dikirim" }, { status: 400 });
  const by = String(b.by || "pusat").slice(0, 40);
  try {
    const changed = await prisma.$transaction(async (tx) => {
      const packs = await tx.packaging.findMany({ where: { name: { in: [...want.keys()] } } });
      const missing = [...want.keys()].filter((n) => !packs.some((p) => p.name === n));
      if (missing.length) throw new Error(`Bahan tidak ada di kasir outlet ini: ${missing.slice(0, 5).join(", ")}`);
      const out: { name: string; before: number; after: number }[] = [];
      for (const p of packs) {
        const after = want.get(p.name)!;
        if (after === p.stock) continue;
        await tx.packaging.update({ where: { id: p.id }, data: { stock: after } });
        await tx.stockMovement.create({
          data: { packagingId: p.id, type: "ADJUST", delta: after - p.stock, before: p.stock, after, note: "Hitung stok dari timetable", userName: by },
        });
        out.push({ name: p.name, before: p.stock, after });
      }
      return out;
    });
    if (changed.length) {
      void syncCatalogToSheet();
      void syncOpsToSheet();
    }
    return NextResponse.json({ ok: true, changed });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message.slice(0, 200) }, { status: 400 });
  }
}
