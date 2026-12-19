import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";
import { appendTransactionToSheet, updateTrxFieldsInSheet } from "@/lib/gsheet";
import { getSettings } from "@/lib/settings";
import { businessDateKey } from "@/lib/bizday";
import { resolveSale } from "@/lib/saledate";
import { voucherDiscount, voucherMenusLabel } from "@/lib/voucher";
import { SPLIT, parseSplit, payParts, type PayPart } from "@/lib/payments";
import { priceMap, recipeCost } from "@/lib/cost";

type InItem = { id: string; qty: number; optionIds?: string[]; note?: string };

// GET /api/transactions?date=YYYY-MM-DD&days=N
// Tarik transaksi (businessDate date-(N-1) .. date, default hari ini & 1 hari)
// + item-nya — dipakai HP untuk RESTORE setelah logout/hapus data: rekap HP
// baca DB lokal, jadi penjualan yang sudah ada di server harus bisa turun lagi.
export async function GET(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });

  const url = new URL(req.url);
  const days = Math.min(7, Math.max(1, Number(url.searchParams.get("days")) || 1));
  let endDate = url.searchParams.get("date");
  if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    const settings = await getSettings();
    endDate = businessDateKey(new Date(), settings.dayCutoffHour);
  }
  const end = new Date(`${endDate}T00:00:00`);
  const from = new Date(end);
  from.setDate(from.getDate() - (days - 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  const fromDate = `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}`;

  const rows = await prisma.transaction.findMany({
    where: { businessDate: { gte: fromDate, lte: endDate } },
    orderBy: { createdAt: "asc" },
    include: { items: true },
  });

  return NextResponse.json({
    ok: true,
    from: fromDate,
    to: endDate,
    transactions: rows.map((t) => ({
      id: t.id,
      code: t.code,
      clientId: t.clientId,
      cashierName: t.cashierName,
      createdAt: t.createdAt.toISOString(),
      businessDate: t.businessDate,
      shift: t.shift,
      payment: t.payment,
      payments: t.payments ?? null, // rincian SPLIT (HP ikut update kalau admin koreksi)
      customerName: t.customerName,
      orderCode: t.orderCode,
      orderType: t.orderType,
      subtotal: t.grossTotal,
      discount: t.discount,
      voucherName: t.voucherName,
      total: t.total,
      costTotal: t.costTotal,
      paid: t.paid,
      change: t.change,
      status: t.status,
      items: t.items.map((i) => ({
        name: i.name,
        category: i.category,
        price: i.price,
        cost: i.cost,
        qty: i.qty,
        subtotal: i.subtotal,
        variants: i.variants,
        note: i.note,
        discount: i.discount,
      })),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const items: InItem[] = Array.isArray(body.items) ? body.items : [];
  const paid = Number(body.paid) || 0;
  // Normalisasi ke UPPERCASE biar konsisten (TUNAI/QRIS/TRANSFER) — cocok dgn rumus Sheet.
  // SPLIT = 2 metode sekaligus (rincian di body.payments, divalidasi setelah total ketemu).
  const isSplit = Array.isArray(body.payments) && body.payments.length >= 2;
  const payment = isSplit ? SPLIT : String(body.payment || "TUNAI").toUpperCase();
  const orderType = body.orderType === "TAKEAWAY" ? "TAKEAWAY" : "DINEIN";
  const note = body.note ? String(body.note) : null;
  const customerName = body.customerName ? String(body.customerName).slice(0, 60) : null;
  const orderCode = body.orderCode ? String(body.orderCode).slice(0, 20) : null;
  const voucherId: string | null = body.voucherId || null;
  const manualDiscount = Math.max(0, Math.round(Number(body.manualDiscount) || 0));
  // UUID dari aplikasi HP → anti-dobel saat sinkron ulang (idempotent).
  const clientId: string | null = body.clientId ? String(body.clientId) : null;

  if (items.length === 0)
    return NextResponse.json({ error: "Keranjang kosong" }, { status: 400 });

  // Idempotency: kalau transaksi dgn clientId ini sudah pernah masuk, balikin yang lama.
  if (clientId) {
    const dup = await prisma.transaction.findUnique({ where: { clientId } });
    if (dup) return NextResponse.json({ ok: true, id: dup.id, code: dup.code, businessDate: dup.businessDate, duplicate: true });
  }

  const settings = await getSettings();
  const now = new Date();
  // Waktu jual ASLI dari HP (offline-first): pakai `createdAt` klien kalau valid,
  // fallback ke jam server (jualan online real-time). Biar transaksi yang baru
  // kesync belakangan tetap masuk ke shift & hari usaha yang benar.
  const soldAtRaw = body.createdAt ? new Date(String(body.createdAt)) : now;
  const soldAt = isNaN(soldAtRaw.getTime()) ? now : soldAtRaw;
  // Hari usaha & shift dari jam JUAL asli; lewat jam tutup + sudah Tutup Kasir → hari berikutnya.
  const { businessDate, shift } = await resolveSale(soldAt, settings, body.businessDate);

  // Harga bahan (per satuan dasar) untuk menu ber-HPP otomatis.
  const prices = await priceMap();
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Ambil menu + semua bahan/stok + varian
      const menus = await tx.menuItem.findMany({
        where: { id: { in: items.map((i) => i.id) } },
        include: {
          stocks: true,
          variantGroups: { include: { options: { include: { stocks: true } } } },
        },
      });
      const menuMap = new Map(menus.map((m) => [m.id, m]));

      let gross = 0;
      let costTotal = 0;
      const txItems: {
        name: string; category: string; price: number; cost: number; qty: number;
        subtotal: number; variants: string | null; note: string | null; discount?: number;
      }[] = [];
      // Akumulasi kebutuhan kemasan
      const packNeed = new Map<string, number>();

      for (const it of items) {
        const m = menuMap.get(it.id);
        const qty = Math.max(1, Math.floor(it.qty));
        if (!m || !m.active) throw new Error("Menu tidak tersedia");

        // Varian terpilih: validasi milik menu ini, hitung tambahan harga.
        const validOptions = new Map(
          m.variantGroups.flatMap((g) => g.options).map((o) => [o.id, o])
        );
        const chosen = (it.optionIds || [])
          .map((oid) => validOptions.get(oid))
          .filter((o): o is NonNullable<typeof o> => !!o);
        const delta = chosen.reduce((s, o) => s + o.priceDelta, 0);
        const unitPrice = m.price + delta;
        const variantLabel = chosen.length ? chosen.map((o) => o.name).join(", ") : null;

        gross += unitPrice * qty;
        // HPP: MANUAL = isian menu; AUTO = resep × harga bahan SAAT INI (dikunci di transaksi ini).
        const unitCost =
          m.costMode === "AUTO"
            ? recipeCost(m.stocks, chosen.flatMap((o) => ((o as any).stocks || []) as { packagingId: string; qty: number }[]), prices).cost
            : m.cost;
        costTotal += unitCost * qty;
        txItems.push({
          name: m.name,
          category: m.category,
          price: unitPrice,
          cost: unitCost,
          qty,
          subtotal: unitPrice * qty,
          variants: variantLabel,
          note: it.note ? String(it.note).slice(0, 200) : null,
        });
        // Stok base menu
        for (const s of m.stocks) {
          packNeed.set(s.packagingId, (packNeed.get(s.packagingId) || 0) + s.qty * qty);
        }
        // Stok dari opsi varian terpilih (mis. Dingin → cup plastik)
        for (const o of chosen) {
          for (const os of (o as any).stocks || []) {
            packNeed.set(os.packagingId, (packNeed.get(os.packagingId) || 0) + os.qty * qty);
          }
        }
      }

      // Diskon: dari voucher (dihitung ulang di server) atau diskon manual.
      let discount = 0;
      let voucherName: string | null = null;
      let usedVoucherId: string | null = null;
      if (voucherId) {
        const v = await tx.voucher.findUnique({ where: { id: voucherId } });
        if (!v || !v.active) throw new Error("Voucher tidak aktif");
        const now = new Date();
        if (v.validFrom && now < v.validFrom) throw new Error(`Voucher ${v.name} belum berlaku`);
        if (v.validUntil && now > v.validUntil) throw new Error(`Voucher ${v.name} sudah kadaluarsa`);
        if (v.maxUses != null && v.usedCount >= v.maxUses)
          throw new Error(`Voucher ${v.name} sudah habis kuota`);
        const r = voucherDiscount(v, txItems);
        if (!r.matched) throw new Error(`Voucher ${v.name} cuma untuk ${voucherMenusLabel(v.menuNames)}`);
        discount = r.total;
        r.perLine.forEach((d, i) => (txItems[i].discount = d));
        voucherName = v.name;
        usedVoucherId = v.id;
      } else if (manualDiscount > 0) {
        discount = manualDiscount;
        voucherName = "Diskon manual";
      }
      discount = Math.min(Math.max(0, discount), gross);
      const total = gross - discount;

      // Split: jumlah porsi WAJIB = total. Tanpa porsi tunai (mis. QRIS+Transfer)
      // semua digital & pas → tak ada kembalian. `paid` = total + kembalian tunai.
      let payments: PayPart[] | null = null;
      let paidFinal = paid;
      if (isSplit) {
        payments = parseSplit(body.payments, total, { cashAbsorbs: true });
        if (!payments.some((p) => p.method === "TUNAI")) paidFinal = total;
      }
      if (paidFinal < total) throw new Error("Uang bayar kurang");

      const code = "TRX" + Date.now().toString(36).toUpperCase();
      const trx = await tx.transaction.create({
        data: {
          code,
          clientId,
          cashierId: user.id,
          // Dari HP: nama karyawan yang dipilih (bar bawah POS), bukan nama akun.
          cashierName: String(body.cashierName || user.name).slice(0, 60),
          grossTotal: gross,
          discount,
          voucherName,
          voucherId: usedVoucherId,
          total,
          costTotal,
          paid: paidFinal,
          change: paidFinal - total,
          payment,
          payments: payments ?? undefined,
          orderType,
          note,
          customerName,
          orderCode,
          businessDate,
          shift,
          items: { create: txItems },
        },
      });

      // Validasi + potong stok bahan (ditautkan ke transaksi utk pembatalan)
      for (const [packagingId, need] of packNeed) {
        const p = await tx.packaging.findUnique({ where: { id: packagingId } });
        if (!p) continue;
        // Cabang Kaligondang: stok kurang TIDAK menolak transaksi (kasir HP sudah
        // diperingatkan & memilih lanjut; admin mungkin lupa input stok). Stok
        // boleh MINUS sebagai tanda harus diinput — kalau ditolak, transaksi HP
        // nyangkut selamanya di antrean sinkron.
        const after = p.stock - need;
        await tx.packaging.update({ where: { id: p.id }, data: { stock: after } });
        await tx.stockMovement.create({
          data: {
            packagingId: p.id,
            type: "SALE",
            delta: -need,
            before: p.stock,
            after,
            userName: user.name,
            transactionId: trx.id,
          },
        });
      }

      if (usedVoucherId) {
        await tx.voucher.update({
          where: { id: usedVoucherId },
          data: { usedCount: { increment: 1 } },
        });
      }

      return trx;
    });

    // Auto-ekspor ke Google Sheet (non-blocking; kalau tak dikonfigurasi → no-op).
    appendTransactionToSheet(result.id).catch(() => {});

    return NextResponse.json({ ok: true, code: result.code, id: result.id, businessDate: result.businessDate });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Gagal menyimpan transaksi" },
      { status: 400 }
    );
  }
}

// PUT — ADMIN koreksi transaksi: ganti kasir &/atau metode bayar (mis. kecatat
// TUNAI padahal QRIS), termasuk jadi SPLIT via `payments: [{method, amount}×2]`.
// Metode non-tunai / split → kembalian di-nol-in (paid = total). HP ikut ter-update
// saat sinkron berikutnya (restore mengoreksi baris yang sudah tersinkron).
export async function PUT(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  if (user.role !== "ADMIN") return NextResponse.json({ error: "Khusus admin" }, { status: 403 });

  const b = await req.json().catch(() => ({}));
  const id = b.id ? String(b.id) : "";
  if (!id) return NextResponse.json({ error: "id transaksi wajib" }, { status: 400 });

  const trx = await prisma.transaction.findUnique({ where: { id } });
  if (!trx) return NextResponse.json({ error: "Transaksi tidak ditemukan" }, { status: 404 });

  const data: Prisma.TransactionUpdateInput = {};
  if (b.cashierName !== undefined) {
    const c = String(b.cashierName).trim().slice(0, 60);
    if (c) data.cashierName = c;
  }
  if (Array.isArray(b.payments) && b.payments.length) {
    // Koreksi jadi SPLIT (2 metode, jumlah = total). Koreksi admin = catatan
    // pembukuan → anggap pas (kembalian tunai sudah terjadi di kasir).
    try {
      data.payments = parseSplit(b.payments, trx.total);
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
    data.payment = SPLIT;
    data.change = 0;
    data.paid = trx.total;
  } else if (b.payment !== undefined) {
    const pay = String(b.payment).toUpperCase().slice(0, 20);
    if (pay && pay !== SPLIT) {
      data.payment = pay;
      data.payments = Prisma.DbNull; // balik ke 1 metode → buang rincian split lama
      // Non-tunai bayar pas → tak ada kembalian.
      if (pay !== "TUNAI") {
        data.change = 0;
        data.paid = trx.total;
      }
    }
  }
  if (Object.keys(data).length === 0)
    return NextResponse.json({ error: "Tidak ada perubahan" }, { status: 400 });

  const upd = await prisma.transaction.update({ where: { id }, data });
  // Mirror ke Google Sheet (kasir D, metode F, rincian bayar O/P/Q).
  void updateTrxFieldsInSheet(upd.code, {
    cashierName: data.cashierName as string | undefined,
    payment: data.payment !== undefined ? upd.payment : undefined,
    parts: data.payment !== undefined ? payParts(upd) : undefined,
  });
  return NextResponse.json({ ok: true, id: upd.id });
}
