import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { effCost, recipeCost, refreshAvgCost } from "@/lib/cost";

/**
 * HARGA BAHAN & MODE HPP dari/ke aplikasi PUSAT (timetable). X-Integration-Key.
 * GET → bahan (stok, harga rata-rata otomatis, harga manual, harga dipakai) + menu (mode HPP, HPP manual,
 *       HPP otomatis dari resep tanpa opsi varian, jumlah bahan resep yang belum punya harga).
 * PUT { packagings?: [{ name, costManual: number|null }], menus?: [{ name, costMode: "AUTO"|"MANUAL" }] }
 *     → cuma nama yang dikirim yang diubah.
 */
export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  await refreshAvgCost();
  const [packs, menus] = await Promise.all([
    prisma.packaging.findMany({ orderBy: { name: "asc" } }),
    prisma.menuItem.findMany({ include: { stocks: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  const price = new Map(packs.map((p) => [p.id, effCost(p)]));
  return NextResponse.json({
    ok: true,
    packagings: packs.map((p) => ({
      name: p.name,
      unit: p.unit,
      buyUnit: p.buyUnit,
      buyFactor: p.buyFactor,
      stock: p.stock,
      avgCost: p.avgCost,
      costManual: p.costManual,
      cost: effCost(p),
    })),
    menus: menus.map((m) => {
      const r = recipeCost(m.stocks, [], price);
      return { name: m.name, active: m.active, costMode: m.costMode, cost: m.cost, autoCost: r.cost, missing: r.missing, recipe: m.stocks.length };
    }),
  });
}

export async function PUT(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const b = await req.json().catch(() => ({}));
  let packs = 0;
  let menus = 0;
  for (const p of Array.isArray(b.packagings) ? b.packagings : []) {
    const name = String(p?.name || "").trim();
    const v = p?.costManual === null || p?.costManual === "" || p?.costManual === undefined ? null : Number(p.costManual);
    if (!name || (v !== null && !(v >= 0 && isFinite(v)))) continue;
    const cur = await prisma.packaging.findUnique({ where: { name }, select: { costManual: true } });
    if (!cur || cur.costManual === v) continue;
    await prisma.packaging.update({ where: { name }, data: { costManual: v } });
    packs++;
  }
  for (const m of Array.isArray(b.menus) ? b.menus : []) {
    const name = String(m?.name || "").trim();
    const costMode = m?.costMode === "AUTO" ? "AUTO" : "MANUAL";
    if (!name) continue;
    menus += (await prisma.menuItem.updateMany({ where: { name, NOT: { costMode } }, data: { costMode } })).count;
  }
  return NextResponse.json({ ok: true, packagings: packs, menus });
}
