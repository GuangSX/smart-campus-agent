import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
const tables = ['NoticeRead', 'Exam', 'Venue', 'VenueBooking'];
for (const t of tables) {
  try {
    const n = await (p as any)[t.charAt(0).toLowerCase() + t.slice(1)].count();
    console.log(`${t}: OK count=${n}`);
  } catch (e) {
    console.log(`${t}: FAIL ${String(e).slice(0, 120)}`);
  }
}
// course new columns
const c = await p.course.findFirst({ select: { id: true, capacity: true, elective: true } });
console.log('Course capacity/elective:', c);
await p.$disconnect();
