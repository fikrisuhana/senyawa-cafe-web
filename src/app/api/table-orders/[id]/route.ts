import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";
import { orderDto } from "@/lib/table-order";

/**
 * Kasir: POST { action: accept | reject | done, reason?, by? }
 *  - accept: cuma dari BARU (atomik → dua tablet tak bisa menerima pesanan yang sama),
 *  - reject: dari BARU/DITERIMA (alasan tampil ke pelanggan),
 *  - done  : DITERIMA → SELESAI (sudah dibayar di kasir).
 */
const FLOW: Record<string, { from: string[]; to: string }> = {
  accept: { from: ["BARU"], to: "DITERIMA" },
  reject: { from: ["BARU", "DITERIMA"], to: "DITOLAK" },
  done: { from: ["DITERIMA"], to: "SELESAI" },
};

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const f = FLOW[String(b.action)];
  if (!f) return NextResponse.json({ error: "Aksi tidak dikenal" }, { status: 400 });
  const by = String(b.by || user.name || "").slice(0, 40);
  const r = await prisma.tableOrder.updateMany({
    where: { id, status: { in: f.from } },
    data: {
      status: f.to,
      ...(b.action === "accept" ? { acceptedBy: by } : {}),
      ...(b.action === "reject" ? { reason: String(b.reason || "Maaf, pesanan tidak bisa diproses").slice(0, 120) } : {}),
    },
  });
  const o = await prisma.tableOrder.findUnique({ where: { id }, include: { table: { select: { number: true, label: true, token: true } } } });
  if (!o) return NextResponse.json({ error: "Pesanan tidak ditemukan" }, { status: 404 });
  if (!r.count) return NextResponse.json({ error: `Pesanan sudah ${o.status.toLowerCase()}`, order: orderDto(o) }, { status: 409 });
  return NextResponse.json({ ok: true, order: orderDto(o) });
}
