import type { Transaction, TransactionItem } from "@prisma/client";
import { payParts } from "@/lib/payments";

/** Bentuk transaksi + isi struk yang dikirim ke pusat (timetable): /integrations/transactions & /integrations/voids. */
export function exportTrx(t: Transaction & { items: TransactionItem[] }) {
  return {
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
  };
}
