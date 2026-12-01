import { createHash } from "crypto";
import { prisma } from "./db";
import { businessDateRange, todayKey } from "./bizday";
import { getSettings } from "./settings";

/** Menu untuk halaman pesan pelanggan (aktif saja, harga dari server). */
export type PublicMenu = {
  id: string;
  name: string;
  category: string;
  price: number;
  groups: { id: string; name: string; type: string; required: boolean; options: { id: string; name: string; priceDelta: number }[] }[];
};

export async function publicMenu(): Promise<PublicMenu[]> {
  const rows = await prisma.menuItem.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { variantGroups: { orderBy: { sortOrder: "asc" }, include: { options: { orderBy: { sortOrder: "asc" } } } } },
  });
  return rows.map((m) => ({
    id: m.id,
    name: m.name,
    category: m.category,
    price: m.price,
    groups: m.variantGroups
      .filter((g) => g.options.length)
      .map((g) => ({
        id: g.id,
        name: g.name,
        type: g.type,
        required: g.required,
        options: g.options.map((o) => ({ id: o.id, name: o.name, priceDelta: o.priceDelta })),
      })),
  }));
}

export type OrderItem = { menuId: string; name: string; variants: string[]; extra: number; unitPrice: number; qty: number; note: string };

/**
 * Hitung ulang pesanan dari kiriman pelanggan pakai harga SERVER (harga dari browser diabaikan).
 * Balik { items, total } atau { error }.
 */
export async function buildOrder(raw: unknown): Promise<{ items: OrderItem[]; total: number } | { error: string }> {
  const list = Array.isArray(raw) ? raw.slice(0, 40) : [];
  if (!list.length) return { error: "Keranjang masih kosong" };
  const menu = new Map((await publicMenu()).map((m) => [m.id, m]));
  const items: OrderItem[] = [];
  for (const r of list as Record<string, unknown>[]) {
    const m = menu.get(String(r?.menuId || ""));
    if (!m) return { error: "Ada menu yang sudah tidak tersedia, muat ulang halaman ya" };
    const qty = Math.round(Number(r?.qty) || 0);
    if (qty < 1 || qty > 20) return { error: `Jumlah ${m.name} tidak valid` };
    const picked = new Set((Array.isArray(r?.optionIds) ? r.optionIds : []).map(String));
    const variants: string[] = [];
    let extra = 0;
    for (const g of m.groups) {
      const sel = g.options.filter((o) => picked.has(o.id));
      if (g.type !== "MULTI" && sel.length > 1) return { error: `${m.name}: pilih satu ${g.name}` };
      if (g.required && !sel.length) return { error: `${m.name}: ${g.name} wajib dipilih` };
      for (const o of sel) {
        variants.push(o.name);
        extra += o.priceDelta;
      }
    }
    items.push({ menuId: m.id, name: m.name, variants, extra, unitPrice: m.price + extra, qty, note: String(r?.note || "").trim().slice(0, 120) });
  }
  return { items, total: items.reduce((s, i) => s + i.unitPrice * i.qty, 0) };
}

/** Nomor antrean harian (per hari usaha): "01", "02", … */
export async function nextOrderCode(): Promise<string> {
  const s = await getSettings();
  const { start, end } = businessDateRange(todayKey(s.dayCutoffHour), s.dayCutoffHour);
  const n = await prisma.tableOrder.count({ where: { createdAt: { gte: start, lt: end } } });
  return String(n + 1).padStart(2, "0");
}

/** Hash perangkat pelanggan (IP+UA, IP tak disimpan polos) — untuk batas kiriman. */
export function clientHash(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  return createHash("sha256").update(`${ip}|${req.headers.get("user-agent") || ""}|${process.env.JWT_SECRET || ""}`).digest("hex").slice(0, 24);
}

/** Mode QR meja: "off" | "menu" (lihat menu saja, pesan ke kasir) | "order" (bisa pesan dari meja). */
export type OrderMode = "off" | "menu" | "order";
export function toOrderMode(v: unknown): OrderMode {
  return v === "1" || v === "order" || v === true ? "order" : v === "menu" ? "menu" : "off";
}
export async function orderMode(): Promise<OrderMode> {
  const on = await prisma.setting.findUnique({ where: { key: "orderOn" } });
  return toOrderMode(on?.value);
}
export async function orderEnabled(): Promise<boolean> {
  return (await orderMode()) === "order";
}

/** Tagihan QRIS pesanan meja yang sudah LUNAS (terdeteksi HP master / ditandai kasir) → tandai pesanan lunas. */
export async function syncOrderPayments() {
  const rows = await prisma.tableOrder.findMany({ where: { intentId: { not: null }, paidAt: null }, select: { id: true, intentId: true } });
  if (!rows.length) return;
  const paid = await prisma.paymentIntent.findMany({ where: { id: { in: rows.map((r) => r.intentId!) }, status: "PAID" } });
  for (const it of paid) {
    const o = rows.find((r) => r.intentId === it.id);
    if (o) await prisma.tableOrder.update({ where: { id: o.id }, data: { paidAt: it.paidAt || new Date(), paidVia: `QRIS-${it.paidVia || "?"}`, payMethod: "QRIS" } });
  }
}

/** Pesanan BARU yang 3 jam tak diterima kasir → BATAL otomatis (dipanggil saat daftar dibaca). */
export async function expireOldOrders() {
  await prisma.tableOrder.updateMany({
    where: { status: "BARU", createdAt: { lt: new Date(Date.now() - 3 * 3600_000) } },
    data: { status: "BATAL", reason: "Kedaluwarsa — 3 jam tidak diterima kasir" },
  });
}

/** Bentuk pesanan untuk kasir (HP/web) & pusat. */
export function orderDto(o: {
  id: string;
  code: string;
  name: string;
  note: string;
  items: unknown;
  total: number;
  status: string;
  reason: string;
  acceptedBy: string;
  payMethod?: string;
  paidAt?: Date | null;
  paidVia?: string;
  createdAt: Date;
  updatedAt: Date;
  table?: { number: number; label: string; token: string } | null;
}) {
  return {
    id: o.id,
    code: o.code,
    name: o.name,
    note: o.note,
    items: o.items as OrderItem[],
    total: o.total,
    status: o.status,
    reason: o.reason,
    acceptedBy: o.acceptedBy,
    payMethod: o.payMethod || "",
    paid: !!o.paidAt,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    paidVia: o.paidVia || "",
    tableNumber: o.table?.number ?? null,
    tableLabel: o.table ? o.table.label || (o.table.number === 0 ? "QR Umum" : `Meja ${o.table.number}`) : "—",
    token: o.table?.token ?? null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}
