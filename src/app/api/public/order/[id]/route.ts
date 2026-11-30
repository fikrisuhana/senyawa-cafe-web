import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

/** PUBLIK: status pesanan (id = cuid, cuma diketahui HP pelanggan). POST {action:"cancel"} selagi BARU. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const o = await prisma.tableOrder.findUnique({ where: { id } });
  if (!o) return NextResponse.json({ error: "Pesanan tidak ditemukan" }, { status: 404 });
  return NextResponse.json({ ok: true, code: o.code, status: o.status, reason: o.reason, total: o.total, items: o.items, name: o.name, createdAt: o.createdAt });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  if (b.action !== "cancel") return NextResponse.json({ error: "Aksi tidak dikenal" }, { status: 400 });
  const r = await prisma.tableOrder.updateMany({ where: { id, status: "BARU" }, data: { status: "BATAL", reason: "Dibatalkan pelanggan" } });
  if (!r.count) return NextResponse.json({ error: "Pesanan sudah diterima kasir, bilang langsung ke kasir ya" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
