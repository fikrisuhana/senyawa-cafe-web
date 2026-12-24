import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { integrationAuth } from "@/lib/integration";
import { bucketOf, payParts } from "@/lib/payments";
import { getSettings } from "@/lib/settings";

/**
 * Daftar transaksi + isi struknya untuk PUSAT (aplikasi timetable). X-Integration-Key. Cuma baca.
 * GET ?from=YYYY-MM-DD&to=YYYY-MM-DD (hari usaha) [&pay=tunai|qris|transfer|lain][&voucher=][&item=][&q=][&before=ISO][&limit=]
 *   voucher / item : nama persis (sama dengan yang tampil di /report)
 *   q              : cari kode struk, kode order, pelanggan, kasir, atau nama menu
 *   before         : muat yang lebih lama (waktu jual ≤ before; baris di batas bisa terkirim lagi → pusat buang yang dobel)
 * Transaksi VOID ikut terdaftar (bertanda status), tapi count & sum TIDAK menghitungnya — sama dengan /report.
 * sum = uang masuk; kalau disaring per metode, cuma porsi metode itu (split bayar).
 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BUCKETS = ["tunai", "qris", "transfer", "lain"];

export async function GET(req: Request) {
  const auth = integrationAuth(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const p = new URL(req.url).searchParams;
  const from = p.get("from") || "";
  const to = p.get("to") || "";
  if (!DATE_RE.test(from) || !DATE_RE.test(to)) return NextResponse.json({ error: "from/to wajib YYYY-MM-DD" }, { status: 400 });
  const before = p.get("before") ? new Date(p.get("before")!) : null;
  if (before && isNaN(before.getTime())) return NextResponse.json({ error: "before tidak valid" }, { status: 400 });
  const limit = Math.min(200, Math.max(1, Math.floor(Number(p.get("limit")) || 50)));
  const pay = p.get("pay") || "";
  if (pay && !BUCKETS.includes(pay)) return NextResponse.json({ error: "pay tidak valid" }, { status: 400 });
  const voucher = p.get("voucher") || "";
  const item = p.get("item") || "";
  const q = (p.get("q") || "").trim().slice(0, 60);

  const and: Prisma.TransactionWhereInput[] = [{ businessDate: { gte: from, lte: to } }];
  if (voucher) and.push({ voucherName: voucher });
  if (item) and.push({ items: { some: { name: item } } });
  if (q) {
    const has = { contains: q, mode: "insensitive" as const };
    and.push({ OR: [{ code: has }, { orderCode: has }, { customerName: has }, { cashierName: has }, { items: { some: { name: has } } }] });
  }

  // Baris ringkas dulu: metode bayar (termasuk split) disaring dengan aturan yang sama seperti laporan.
  const lean = await prisma.transaction.findMany({
    where: { AND: and },
    select: { id: true, createdAt: true, status: true, total: true, payment: true, payments: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const portion = (t: (typeof lean)[number]) =>
    pay ? payParts(t).reduce((s, x) => s + (bucketOf(x.method) === pay ? x.amount : 0), 0) : t.total;
  const match = pay ? lean.filter((t) => payParts(t).some((x) => bucketOf(x.method) === pay)) : lean;
  const active = match.filter((t) => t.status !== "VOID");
  const ids = match.filter((t) => !before || t.createdAt <= before).slice(0, limit).map((t) => t.id);

  const [rows, settings] = await Promise.all([
    prisma.transaction.findMany({ where: { id: { in: ids } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], include: { items: true } }),
    getSettings(),
  ]);

  return NextResponse.json({
    ok: true,
    count: active.length,
    voidCount: match.length - active.length,
    sum: active.reduce((s, t) => s + portion(t), 0),
    store: { name: settings.storeName, header: settings.receiptHeader || "", footer: settings.receiptFooter || "" },
    transactions: rows.map((t) => ({
      id: t.id,
      code: t.code,
      orderCode: t.orderCode,
      businessDate: t.businessDate,
      createdAt: t.createdAt.toISOString(),
      shift: t.shift,
      cashierName: t.cashierName,
      customerName: t.customerName,
      orderType: t.orderType,
      note: t.note,
      status: t.status,
      voidedAt: t.voidedAt?.toISOString() ?? null,
      voidedBy: t.voidedBy,
      voidReason: t.voidReason,
      gross: t.grossTotal || t.total + t.discount,
      discount: t.discount,
      voucherName: t.voucherName,
      total: t.total,
      change: t.change,
      payments: payParts(t),
      items: t.items.map((it) => ({
        name: it.name,
        variants: it.variants,
        note: it.note,
        qty: it.qty,
        price: it.price,
        subtotal: it.subtotal,
        discount: (it as { discount?: number }).discount ?? 0, // potongan per menu: cuma ada di cabang Kaligondang
      })),
    })),
  });
}
