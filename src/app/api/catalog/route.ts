import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthFromRequest } from "@/lib/auth";

/**
 * Katalog lengkap untuk aplikasi HP (pull saat buka / berkala).
 * Semua entitas membawa `id` server supaya HP menyimpannya dan mengirim
 * transaksi dengan id menu & opsi varian yang benar.
 */
export async function GET(req: Request) {
  const user = await getAuthFromRequest(req);
  if (!user) return NextResponse.json({ error: "Belum login" }, { status: 401 });

  // Absensi 30 hari terakhir — supaya HP (login ulang / ganti alat) tetap punya data.
  const d = new Date();
  d.setDate(d.getDate() - 30);
  const since = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const [menus, vouchers, packaging, employees, settings, attendances, lastClosing] = await Promise.all([
    prisma.menuItem.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        stocks: { select: { packagingId: true, qty: true } },
        variantGroups: {
          orderBy: { sortOrder: "asc" },
          include: {
            options: {
              orderBy: { sortOrder: "asc" },
              include: { stocks: { select: { packagingId: true, qty: true } } },
            },
          },
        },
      },
    }),
    // Voucher per menu cuma untuk aplikasi yang paham (?fitur=voucher-menu); versi lama
    // akan memotong seluruh nota, jadi tidak dikirim ke sana.
    prisma.voucher.findMany({
      where: new URL(req.url).searchParams.get("fitur")?.split(",").includes("voucher-menu") ? {} : { menuNames: { isEmpty: true } },
      orderBy: { name: "asc" },
    }),
    prisma.packaging.findMany({ orderBy: { name: "asc" } }),
    prisma.employee.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.setting.findMany(),
    prisma.attendance.findMany({ where: { businessDate: { gte: since } }, orderBy: { clockIn: "asc" } }),
    prisma.cashClosing.findFirst({ orderBy: { createdAt: "desc" }, select: { businessDate: true, createdAt: true } }),
  ]);

  return NextResponse.json({
    ok: true,
    serverTime: new Date().toISOString(),
    menus,
    vouchers,
    packaging,
    employees,
    settings,
    lastClosing, // HP: transaksi setelah Tutup Kasir masuk hitungan hari berikutnya
    attendances: attendances.map((a) => ({
      employeeName: a.employeeName,
      businessDate: a.businessDate,
      shift: a.shift || "",
    })),
  });
}
