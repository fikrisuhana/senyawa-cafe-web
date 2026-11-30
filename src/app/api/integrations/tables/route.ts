import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";

/**
 * QR meja dari aplikasi PUSAT (timetable) — X-Integration-Key.
 * PUT { feedbackOn, tables: [{ token, number, label, active }] } → samakan daftar meja
 *     (token tak dikirim lagi = nonaktif; tak dihapus supaya riwayat masukan aman).
 */
export async function PUT(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const b = await req.json().catch(() => ({}));
  const list = (Array.isArray(b.tables) ? b.tables : [])
    .map((t: Record<string, unknown>) => ({
      token: String(t?.token || "").trim(),
      number: Math.max(0, Math.round(Number(t?.number) || 0)),
      label: String(t?.label || "").slice(0, 30),
      active: t?.active !== false,
    }))
    .filter((t: { token: string }) => /^[A-Za-z0-9_-]{6,40}$/.test(t.token));
  for (const t of list) await prisma.diningTable.upsert({ where: { token: t.token }, create: t, update: { number: t.number, label: t.label, active: t.active } });
  await prisma.diningTable.updateMany({ where: { token: { notIn: list.map((t: { token: string }) => t.token) } }, data: { active: false } });
  await prisma.setting.upsert({
    where: { key: "feedbackOn" },
    create: { key: "feedbackOn", value: b.feedbackOn ? "1" : "0" },
    update: { value: b.feedbackOn ? "1" : "0" },
  });
  return NextResponse.json({ ok: true, tables: list.length });
}
