import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { buildOrder, clientHash, nextOrderCode, orderEnabled } from "@/lib/table-order";

/**
 * PUBLIK: pesan dari meja (QR). POST { token, name, note, items:[{menuId, optionIds[], qty, note}], website }
 * Harga dihitung ulang di server. Anti-iseng: maks 4 pesanan / 15 menit per perangkat,
 * maks 3 pesanan BARU yang belum diterima per meja.
 */
const recent = new Map<string, number[]>();

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  if (b.website) return NextResponse.json({ ok: true, id: "x" });
  const table = await prisma.diningTable.findUnique({ where: { token: String(b.token || "") } });
  if (!table || !table.active || !(await orderEnabled())) return NextResponse.json({ error: "Pesan dari meja belum aktif" }, { status: 404 });

  const name = String(b.name || "").trim().slice(0, 30);
  if (table.number === 0 && !name) return NextResponse.json({ error: "Isi nama panggilan dulu ya, biar kami bisa panggil" }, { status: 400 });
  const built = await buildOrder(b.items);
  if ("error" in built) return NextResponse.json({ error: built.error }, { status: 400 });

  const ipHash = clientHash(req);
  const now = Date.now();
  const hits = (recent.get(ipHash) || []).filter((t) => now - t < 15 * 60_000);
  if (hits.length >= 4) return NextResponse.json({ error: "Pesananmu sudah banyak, tunggu sebentar atau pesan langsung ke kasir ya" }, { status: 429 });
  const waiting = await prisma.tableOrder.count({ where: { tableId: table.id, status: "BARU" } });
  if (waiting >= 3) return NextResponse.json({ error: "Masih ada pesanan meja ini yang belum diterima kasir, tunggu sebentar ya" }, { status: 429 });
  recent.set(ipHash, [...hits, now]);

  const o = await prisma.tableOrder.create({
    data: { code: await nextOrderCode(), tableId: table.id, name, note: String(b.note || "").trim().slice(0, 200), items: built.items, total: built.total, ipHash },
  });
  return NextResponse.json({ ok: true, id: o.id, code: o.code });
}
