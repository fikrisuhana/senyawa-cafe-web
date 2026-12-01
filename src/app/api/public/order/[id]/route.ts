import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { createIntent, expireOldIntents, masterStatus } from "@/lib/gopay";
import { syncOrderPayments } from "@/lib/table-order";
import { qrisWithAmount } from "@/lib/qris";
import { getSettings } from "@/lib/settings";

/**
 * PUBLIK (id = cuid, cuma diketahui HP pelanggan).
 * GET  → status pesanan + pilihan bayar (+ tagihan QRIS kalau bayar online).
 * POST { action: "pay_kasir" | "pay_qris" }
 *   pay_kasir → pelanggan bayar di kasir (cuma dicatat);
 *   pay_qris  → buat/ambil tagihan QRIS bernominal (PaymentIntent sumber MEJA) — lunas terdeteksi
 *               HP master GoPay; transaksi di kasir nanti tercatat metode QRIS.
 */
const OPEN = ["BARU", "DITERIMA"];

async function view(id: string) {
  await expireOldIntents();
  await syncOrderPayments();
  const o = await prisma.tableOrder.findUnique({ where: { id } });
  if (!o) return null;
  const it = o.intentId ? await prisma.paymentIntent.findUnique({ where: { id: o.intentId } }) : null;
  let qris: { payload: string | null; amount: number; status: string; expiresAt: Date } | null = null;
  if (it && !o.paidAt) {
    const s = await getSettings();
    qris = { payload: it.status === "PENDING" && s.qrisStatic ? qrisWithAmount(s.qrisStatic, it.amount) : null, amount: it.amount, status: it.status, expiresAt: it.expiresAt };
  }
  return {
    ok: true,
    code: o.code,
    status: o.status,
    reason: o.reason,
    total: o.total,
    items: o.items,
    name: o.name,
    createdAt: o.createdAt,
    payMethod: o.payMethod,
    paid: !!o.paidAt,
    paidAmount: it?.status === "PAID" ? it.amount : null,
    qris,
  };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await view(id);
  if (!v) return NextResponse.json({ error: "Pesanan tidak ditemukan" }, { status: 404 });
  return NextResponse.json(v);
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const o = await prisma.tableOrder.findUnique({ where: { id } });
  if (!o) return NextResponse.json({ error: "Pesanan tidak ditemukan" }, { status: 404 });
  if (!OPEN.includes(o.status) || o.paidAt) return NextResponse.json({ error: "Pesanan ini sudah selesai / dibatalkan" }, { status: 409 });

  if (b.action === "pay_kasir") {
    await prisma.tableOrder.update({ where: { id }, data: { payMethod: "KASIR" } });
  } else if (b.action === "pay_qris") {
    const s = await getSettings();
    if (!s.qrisStatic) return NextResponse.json({ error: "Bayar online belum tersedia, bayar di kasir ya" }, { status: 400 });
    await expireOldIntents();
    const cur = o.intentId ? await prisma.paymentIntent.findUnique({ where: { id: o.intentId } }) : null;
    if (!cur || cur.status === "EXPIRED" || cur.status === "CANCELLED") {
      const table = o.tableId ? await prisma.diningTable.findUnique({ where: { id: o.tableId } }) : null;
      const label = `${table ? (table.number === 0 ? "QR Umum" : table.label || `Meja ${table.number}`) : "Meja"} #${o.code}${o.name ? ` ${o.name}` : ""}`;
      const { intent } = await createIntent({ amount: o.total, label, source: "MEJA", createdBy: "Pelanggan" });
      await prisma.tableOrder.update({ where: { id }, data: { payMethod: "QRIS", intentId: intent.id } });
    } else if (o.payMethod !== "QRIS") {
      await prisma.tableOrder.update({ where: { id }, data: { payMethod: "QRIS" } });
    }
  } else {
    return NextResponse.json({ error: "Aksi tidak dikenal" }, { status: 400 });
  }
  return NextResponse.json({ ...(await view(id)), ...(b.action === "pay_qris" ? await masterStatus() : {}) });
}
