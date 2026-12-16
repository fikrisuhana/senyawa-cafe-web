import { prisma } from "./db";
import { businessDateKey } from "./bizday";
import type { Settings } from "./settings";
import { buildSchedule, naturalKey, nextKey, saleKey, shiftAt } from "./schedule";
import { shiftNameForHour, shiftRanges } from "./shifts";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Hari usaha + shift untuk penjualan/kas pada waktu [t]. [claimed] = tanggal kiriman HP:
 * HP tahu urutan kejadian di kasir, jadi boleh memajukan ke hari berikutnya.
 */
export async function resolveSale(t: Date, settings: Settings, claimed?: unknown): Promise<{ businessDate: string; shift: string }> {
  const given = typeof claimed === "string" && DATE_RE.test(claimed) ? claimed : null;
  const s = buildSchedule(settings);
  if (!s) {
    return { businessDate: given ?? businessDateKey(t, settings.dayCutoffHour), shift: shiftNameForHour(t.getHours(), await shiftRanges()) };
  }
  const key = naturalKey(t, s);
  const closings = await prisma.cashClosing.findMany({ where: { businessDate: key }, select: { businessDate: true, createdAt: true } });
  const businessDate = given === nextKey(key) ? given : saleKey(t, s, closings);
  return { businessDate, shift: shiftAt(t, businessDate, s) };
}
