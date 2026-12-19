// Jalankan: TZ=Asia/Jakarta npx tsx --test src/lib/schedule.test.ts
import { test } from "node:test"; import assert from "node:assert/strict";
import { buildSchedule, naturalKey, saleKey, shiftAt, parseTime } from "./schedule";
const T=(s:string)=>new Date(s.replace(" ","T")+":00");
const at=(s:any,t:string,cl:[string,string][]=[])=>{const k=saleKey(T(t),s,cl.map(([businessDate,c])=>({businessDate,createdAt:T(c)})));return k.slice(8)+" "+shiftAt(T(t),k,s)};
test("sore saja 16:00-23:30",()=>{const s=buildSchedule({openTime:"16:00",closeTime:"23:30",shifts:"Pagi,Malam"})!;
 assert.equal(at(s,"2026-12-16 15:40"),"16 Malam"); assert.equal(at(s,"2026-12-16 20:00"),"16 Malam");
 assert.equal(at(s,"2026-12-16 23:54"),"16 Malam"); // belum tutup kasir
 assert.equal(at(s,"2026-12-16 23:54",[["2026-12-16","2026-12-16 23:45"]]),"17 Malam");
 assert.equal(at(s,"2026-12-17 00:20",[["2026-12-16","2026-12-16 23:45"]]),"17 Malam");
 assert.equal(at(s,"2026-12-17 00:20"),"16 Malam"); assert.equal(at(s,"2026-12-17 03:31"),"17 Malam"); // lupa tutup → ganti sendiri
 assert.equal(at(s,"2026-12-16 23:20",[["2026-12-16","2026-12-16 23:10"]]),"16 Malam"); // belum jam tutup
 assert.equal(at(s,"2026-12-31 23:54",[["2026-12-31","2026-12-31 23:45"]]),"01 Malam")});
test("pagi+malam 09:00-23:30 ganti 16:00",()=>{const s=buildSchedule({openTime:"09:00",closeTime:"23:30",shiftSplit:"16:00",shifts:"Pagi,Malam"})!;
 assert.equal(at(s,"2026-12-16 08:50"),"16 Pagi"); assert.equal(at(s,"2026-12-16 15:59"),"16 Pagi"); assert.equal(at(s,"2026-12-16 16:00"),"16 Malam");
 assert.equal(at(s,"2026-12-16 23:54",[["2026-12-16","2026-12-16 23:45"]]),"17 Pagi");
 assert.equal(at(s,"2026-12-16 23:54",[["2026-12-16","2026-12-16 16:05"]]),"16 Malam"); // serah-terima shift bukan penutup
});
test("puasa 17:00-04:30",()=>{const s=buildSchedule({openTime:"17:00",closeTime:"04:30",shifts:"Pagi,Malam"})!;
 assert.equal(at(s,"2027-02-20 23:59"),"20 Malam"); assert.equal(at(s,"2027-02-21 03:00"),"20 Malam"); assert.equal(at(s,"2027-02-21 04:45"),"20 Malam");
 assert.equal(at(s,"2027-02-21 04:45",[["2027-02-20","2027-02-21 04:35"]]),"21 Malam"); assert.equal(naturalKey(T("2027-02-21 16:30"),s),"2027-02-21")});
test("puasa dua shift lewat tengah malam",()=>{const s=buildSchedule({openTime:"17:00",closeTime:"04:30",shiftSplit:"00:30",shifts:"Pagi,Malam"})!;
 assert.equal(at(s,"2027-02-21 00:10"),"20 Pagi"); assert.equal(at(s,"2027-02-21 00:30"),"20 Malam")});
test("batas & salah isi",()=>{assert.equal(buildSchedule({openTime:"",closeTime:"23:30"}),null); assert.equal(parseTime("25:00"),null); assert.equal(parseTime("24:30"),null);
 assert.equal(buildSchedule({openTime:"09:00",closeTime:"00:00"})!.close,1440); assert.equal(buildSchedule({openTime:"09:00",closeTime:"24:00"})!.close,1440);
 const d=buildSchedule({openTime:"00:00",closeTime:"24:00"})!; assert.equal(d.cutoff,0); assert.equal(buildSchedule({openTime:"04:00",closeTime:"18:00"})!.cutoff,0)});

import { voucherDiscount } from "./voucher";
test("voucher per menu", () => {
  const lines = [{ name: "Kopi Susu", qty: 2, subtotal: 36000 }, { name: "Roti", qty: 1, subtotal: 12000 }];
  assert.deepEqual(voucherDiscount({ type: "PERCENT", value: 10 }, lines), { total: 4800, perLine: [0, 0], matched: true });
  assert.deepEqual(voucherDiscount({ type: "PERCENT", value: 15, menuNames: ["Kopi Susu"] }, lines), { total: 5400, perLine: [5400, 0], matched: true });
  assert.deepEqual(voucherDiscount({ type: "NOMINAL", value: 5000, menuNames: ["Kopi Susu", "Roti"] }, lines), { total: 15000, perLine: [10000, 5000], matched: true });
  assert.deepEqual(voucherDiscount({ type: "NOMINAL", value: 20000, menuNames: ["Roti"] }, lines), { total: 12000, perLine: [0, 12000], matched: true });
  assert.equal(voucherDiscount({ type: "NOMINAL", value: 5000, menuNames: ["Teh"] }, lines).matched, false);
  assert.equal(voucherDiscount({ type: "NOMINAL", value: 99000 }, lines).total, 48000);
});
