import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { exportTrx } from "@/lib/trx-export";

/**
 * Transaksi yang DIBATALKAN setelah waktu tertentu, urut waktu batal — ditarik pusat (timetable) tiap ±15 detik
 * untuk notifikasi Telegram. X-Integration-Key. Cuma baca.
 * GET ?after=ISO → { voids: [...] } (maks 50)
 */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const after = new Date(new URL(req.url).searchParams.get("after") || "");
  if (isNaN(after.getTime())) return NextResponse.json({ error: "after wajib (ISO)" }, { status: 400 });
  const rows = await prisma.transaction.findMany({
    where: { status: "VOID", voidedAt: { gt: after } },
    orderBy: { voidedAt: "asc" },
    take: 50,
    include: { items: true },
  });
  return NextResponse.json({ ok: true, voids: rows.map(exportTrx) });
}
