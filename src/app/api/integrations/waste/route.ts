import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { effCost, refreshAvgCost } from "@/lib/cost";
import { getSettings } from "@/lib/settings";
import { businessDateKey } from "@/lib/bizday";

/**
 * BARANG DIBUANG (basi/rusak/tumpah/kedaluwarsa) dari aplikasi PUSAT. X-Integration-Key.
 * GET    ?from&to (hari usaha)  → daftar
 * POST   { packaging (NAMA bahan), qty, mode?: "buy"|"base", reason, note?, by?, businessDate? }
 *        → stok berkurang (boleh minus = tanda stok belum diinput), nilai = qty × harga bahan saat ini
 * DELETE ?id=                    → batalkan catatan, stok dikembalikan
 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REASONS = ["Basi", "Kedaluwarsa", "Rusak / tumpah", "Gagal buat", "Lainnya"];

export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const u = new URL(req.url);
  const from = u.searchParams.get("from") || "";
  const to = u.searchParams.get("to") || "";
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return NextResponse.json({ error: "from/to wajib YYYY-MM-DD" }, { status: 400 });
  const rows = await prisma.waste.findMany({ where: { businessDate: { gte: from, lte: to } }, orderBy: { createdAt: "desc" }, take: 500 });
  return NextResponse.json({ ok: true, waste: rows });
}

export async function POST(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const b = await req.json().catch(() => ({}));
  const pack = await prisma.packaging.findUnique({ where: { name: String(b.packaging || "") } });
  if (!pack) return NextResponse.json({ error: "Bahan tidak ada di kasir outlet ini" }, { status: 400 });
  const raw = Number(b.qty);
  if (!(raw > 0)) return NextResponse.json({ error: "Jumlah harus > 0" }, { status: 400 });
  const qty = Math.round(b.mode === "buy" ? raw * Math.max(1, pack.buyFactor) : raw);
  if (qty < 1) return NextResponse.json({ error: "Jumlah terlalu kecil" }, { status: 400 });
  const reason = REASONS.includes(String(b.reason)) ? String(b.reason) : "Lainnya";
  const s = await getSettings();
  const businessDate = DATE_RE.test(String(b.businessDate || "")) ? String(b.businessDate) : businessDateKey(new Date(), s.dayCutoffHour);
  await refreshAvgCost([pack.id]);
  const fresh = await prisma.packaging.findUniqueOrThrow({ where: { id: pack.id } });
  const unitCost = effCost(fresh);
  const by = String(b.by || "pusat").slice(0, 40);

  const w = await prisma.$transaction(async (tx) => {
    const cur = await tx.packaging.findUniqueOrThrow({ where: { id: pack.id } });
    const after = cur.stock - qty;
    await tx.packaging.update({ where: { id: pack.id }, data: { stock: after } });
    const w = await tx.waste.create({
      data: {
        businessDate,
        packagingName: pack.name,
        qty,
        unit: pack.unit,
        unitCost,
        value: Math.round(qty * unitCost),
        reason,
        note: b.note ? String(b.note).slice(0, 200) : null,
        userName: by,
      },
    });
    await tx.stockMovement.create({
      data: { packagingId: pack.id, type: "WASTE", delta: -qty, before: cur.stock, after, note: `Dibuang (${reason})${b.note ? `: ${String(b.note).slice(0, 80)}` : ""}`, userName: by, transactionId: w.id },
    });
    return w;
  });
  return NextResponse.json({ ok: true, waste: w, warning: unitCost <= 0 ? "Harga bahan ini belum ada (belum pernah dibelanjakan / belum diisi manual) — nilai buang Rp0" : null });
}

export async function DELETE(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const id = new URL(req.url).searchParams.get("id") || "";
  const w = await prisma.waste.findUnique({ where: { id } });
  if (!w) return NextResponse.json({ error: "Catatan tidak ditemukan" }, { status: 404 });
  await prisma.$transaction(async (tx) => {
    const p = await tx.packaging.findUnique({ where: { name: w.packagingName } });
    if (p) {
      await tx.packaging.update({ where: { id: p.id }, data: { stock: p.stock + w.qty } });
      await tx.stockMovement.create({
        data: { packagingId: p.id, type: "ADJUST", delta: w.qty, before: p.stock, after: p.stock + w.qty, note: "Batal catat buang", userName: "pusat", transactionId: w.id },
      });
    }
    await tx.waste.delete({ where: { id } });
  });
  return NextResponse.json({ ok: true });
}
