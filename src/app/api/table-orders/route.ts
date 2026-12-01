import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";
import { expireOldOrders, orderDto, orderEnabled, syncOrderPayments } from "@/lib/table-order";
import { expireOldIntents } from "@/lib/gopay";

/**
 * Kasir (HP/web, login): pesanan dari meja.
 * GET ?status=BARU (default) → yang belum diterima
 *     ?status=open           → BARU + DITERIMA (12 jam) — HP tahu mana yang sudah LUNAS online (QRIS)
 *     ?status=all&hours=12   → semua
 */
export async function GET(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  await expireOldOrders();
  await expireOldIntents();
  await syncOrderPayments();
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status") || "BARU";
  const hours = Math.min(72, Math.max(1, Number(sp.get("hours")) || 12));
  const since = { gte: new Date(Date.now() - hours * 3600_000) };
  const rows = await prisma.tableOrder.findMany({
    where: status === "all" ? { createdAt: since } : status === "open" ? { status: { in: ["BARU", "DITERIMA"] }, createdAt: since } : { status },
    include: { table: { select: { number: true, label: true, token: true } } },
    orderBy: { createdAt: "asc" },
    take: 150,
  });
  return NextResponse.json({ ok: true, on: await orderEnabled(), orders: rows.map(orderDto) });
}
