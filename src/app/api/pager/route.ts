import { NextResponse } from "next/server";
import { getAuthFromRequest } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { PUT as adminPut } from "@/app/api/admin/settings/route";

/**
 * Alat panggil (pager) diatur dari tablet kasir — akun kasir boleh, tapi HANYA
 * pagerCount & pagerOff (pengaturan lain tetap khusus admin). Validasi = handler Pengaturan.
 */
export async function GET(req: Request) {
  if (!(await getAuthFromRequest(req))) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  const { pagerCount, pagerOff } = await getSettings();
  return NextResponse.json({ ok: true, pagerCount, pagerOff });
}

export async function PUT(req: Request) {
  if (!(await getAuthFromRequest(req))) return NextResponse.json({ error: "Belum login" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const body = JSON.stringify({ pagerCount: b.pagerCount, pagerOff: b.pagerOff });
  return adminPut(new Request(req.url, { method: "PUT", headers: { "Content-Type": "application/json" }, body }));
}
