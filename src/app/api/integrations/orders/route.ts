import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { expireOldOrders, orderDto, syncOrderPayments } from "@/lib/table-order";

/** Pesanan meja untuk aplikasi PUSAT. GET ?after=<ISO updatedAt> → yang berubah sesudahnya (maks 300). */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  await expireOldOrders();
  await syncOrderPayments();
  const after = new Date(new URL(req.url).searchParams.get("after") || 0);
  const rows = await prisma.tableOrder.findMany({
    where: { updatedAt: { gt: isNaN(after.getTime()) ? new Date(0) : after } },
    include: { table: { select: { number: true, label: true, token: true } } },
    orderBy: { updatedAt: "asc" },
    take: 300,
  });
  return NextResponse.json({ ok: true, orders: rows.map(orderDto) });
}
