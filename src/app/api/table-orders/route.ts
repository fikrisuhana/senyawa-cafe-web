import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";
import { expireOldOrders, orderDto, orderEnabled } from "@/lib/table-order";

/**
 * Kasir (HP/web, login): pesanan dari meja.
 * GET ?status=BARU (default) | ?status=all&hours=12 → daftar pesanan + flag `on`.
 */
export async function GET(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  await expireOldOrders();
  const sp = new URL(req.url).searchParams;
  const status = sp.get("status") || "BARU";
  const hours = Math.min(72, Math.max(1, Number(sp.get("hours")) || 12));
  const rows = await prisma.tableOrder.findMany({
    where: status === "all" ? { createdAt: { gte: new Date(Date.now() - hours * 3600_000) } } : { status },
    include: { table: { select: { number: true, label: true, token: true } } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return NextResponse.json({ ok: true, on: await orderEnabled(), orders: rows.map(orderDto) });
}
