import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";

/** Kritik & saran untuk ditarik aplikasi PUSAT. GET ?after=<ISO> → masukan sesudah waktu itu (maks 200). */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const after = new Date(new URL(req.url).searchParams.get("after") || 0);
  const rows = await prisma.feedback.findMany({
    where: { createdAt: { gt: isNaN(after.getTime()) ? new Date(0) : after } },
    include: { table: { select: { token: true } } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  return NextResponse.json({
    ok: true,
    feedback: rows.map((f) => ({ id: f.id, token: f.table?.token || null, rating: f.rating, topic: f.topic, message: f.message, ipHash: f.ipHash, createdAt: f.createdAt.toISOString() })),
  });
}
