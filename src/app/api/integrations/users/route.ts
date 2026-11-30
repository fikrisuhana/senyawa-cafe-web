import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { DELETE as adminDelete, POST as adminPost, PUT as adminPut } from "@/app/api/admin/users/route";

/**
 * Akun login kasir outlet ini, dikelola dari aplikasi PUSAT (timetable) — X-Integration-Key.
 * GET → daftar akun (tanpa password). POST/PUT/DELETE diteruskan ke handler Users web kasir
 * (validasi sama persis: role ADMIN/KASIR/BELANJA, username unik, akun bertransaksi tak bisa dihapus).
 */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const users = await prisma.user.findMany({
    orderBy: [{ active: "desc" }, { role: "asc" }, { username: "asc" }],
    select: { id: true, username: true, name: true, role: true, active: true, createdAt: true, _count: { select: { transactions: true } } },
  });
  return NextResponse.json({
    ok: true,
    users: users.map((u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: u.active, createdAt: u.createdAt.toISOString(), trx: u._count.transactions })),
  });
}

async function forward(req: Request, fn: (r: Request) => Promise<Response>) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = req.method === "DELETE" ? undefined : await req.text();
  return fn(new Request(req.url, { method: req.method, headers: { "Content-Type": "application/json" }, body }));
}

export const POST = (req: Request) => forward(req, adminPost);
export const PUT = (req: Request) => forward(req, adminPut);
export const DELETE = (req: Request) => forward(req, adminDelete);
