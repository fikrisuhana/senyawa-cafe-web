/**
 * Hitung potongan voucher. menuNames kosong = potong total nota.
 * Isi menuNames = cuma menu itu yang dipotong:
 *   persen → persen dari harga baris (termasuk tambahan varian)
 *   rupiah → per porsi (qty), paling banyak sebesar harga baris
 * Aturannya SAMA dengan aplikasi HP (lib/services/voucher_calc.dart) — ubah dua-duanya.
 */
export type VoucherRule = { type: string; value: number; menuNames?: string[] | null };
export type VoucherLine = { name: string; qty: number; subtotal: number };

export function voucherDiscount(v: VoucherRule, lines: VoucherLine[]): { total: number; perLine: number[]; matched: boolean } {
  const gross = lines.reduce((s, l) => s + l.subtotal, 0);
  const menus = v.menuNames || [];
  if (!menus.length) {
    const d = v.type === "PERCENT" ? Math.round((gross * v.value) / 100) : v.value;
    return { total: Math.min(Math.max(0, d), gross), perLine: lines.map(() => 0), matched: true };
  }
  const want = new Set(menus);
  const perLine = lines.map((l) => {
    if (!want.has(l.name)) return 0;
    const d = v.type === "PERCENT" ? Math.round((l.subtotal * v.value) / 100) : v.value * l.qty;
    return Math.min(Math.max(0, d), l.subtotal);
  });
  return { total: perLine.reduce((s, d) => s + d, 0), perLine, matched: lines.some((l) => want.has(l.name)) };
}

export const voucherMenusLabel = (menus: string[]) => (menus.length > 3 ? `${menus.slice(0, 3).join(", ")} +${menus.length - 3} lagi` : menus.join(", "));
