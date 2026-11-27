import { config } from '../config';
import { prisma } from '../db';
import { ApiError } from '../http';
import { yuan } from './card';

/** 以亚洲/上海时区计算“今天”，避免服务器时区导致可预约日期偏移 */
export function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function assertDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, '日期格式应为 YYYY-MM-DD');
  if (date < today()) throw new ApiError(400, '不能预约过去的日期');
}

export async function listRooms() {
  const rooms = await prisma.laundryRoom.findMany({
    include: { machines: { orderBy: { code: 'asc' } } },
    orderBy: { name: 'asc' },
  });
  return rooms.map((room) => ({
    id: room.id,
    name: room.name,
    building: room.building,
    machines: room.machines.map((machine) => ({
      id: machine.id,
      code: machine.code,
      type: machine.type,
      priceCents: machine.priceCents,
      priceYuan: yuan(machine.priceCents),
      status: machine.status,
    })),
  }));
}

/** 查询某台设备某天的可预约时段 */
export async function listSlots(machineCode: string, date: string, userId?: string) {
  assertDate(date);
  const machine = await prisma.laundryMachine.findUnique({ where: { code: machineCode } });
  if (!machine) throw new ApiError(404, '洗衣设备不存在');

  const bookings = await prisma.booking.findMany({
    where: { machineId: machine.id, date, status: 'ACTIVE' },
  });
  const booked = new Map(bookings.map((booking) => [booking.startHour, booking]));

  const slots = [];
  for (let hour = config.laundry.openHour; hour < config.laundry.closeHour; hour += 1) {
    const booking = booked.get(hour);
    slots.push({
      startHour: hour,
      endHour: hour + 1,
      available: !booking,
      mine: Boolean(booking && userId && booking.userId === userId),
      bookingId: booking?.id ?? null,
    });
  }
  return {
    machine: {
      id: machine.id,
      code: machine.code,
      type: machine.type,
      priceCents: machine.priceCents,
      priceYuan: yuan(machine.priceCents),
      status: machine.status,
    },
    date,
    slots,
  };
}

export function bookingDto(booking: {
  id: string;
  date: string;
  startHour: number;
  endHour: number;
  priceCents: number;
  status: string;
  createdAt: Date;
  machine: { code: string; type: string; room: { name: string; building: string } };
}) {
  return {
    id: booking.id,
    roomName: booking.machine.room.name,
    building: booking.machine.room.building,
    machineCode: booking.machine.code,
    machineType: booking.machine.type,
    date: booking.date,
    startHour: booking.startHour,
    endHour: booking.endHour,
    priceCents: booking.priceCents,
    priceYuan: yuan(booking.priceCents),
    status: booking.status,
    createdAt: booking.createdAt,
  };
}

export async function book(userId: string, machineCode: string, date: string, startHour: number) {
  assertDate(date);
  const { openHour, closeHour } = config.laundry;
  if (!Number.isInteger(startHour) || startHour < openHour || startHour >= closeHour) {
    throw new ApiError(400, `预约时段需在 ${openHour}:00 - ${closeHour}:00 之间`);
  }
  const machine = await prisma.laundryMachine.findUnique({
    where: { code: machineCode },
    include: { room: true },
  });
  if (!machine) throw new ApiError(404, '洗衣设备不存在');
  if (machine.status !== 'IDLE') throw new ApiError(400, '该设备当前不可预约');

  try {
    return await prisma.$transaction(async (tx) => {
      const card = await tx.campusCard.findUnique({ where: { userId } });
      if (!card || card.status !== 'ACTIVE') throw new ApiError(400, '校园卡状态异常');
      if (card.balanceCents < machine.priceCents) {
        throw new ApiError(
          400,
          `校园卡余额不足，当前 ${yuan(card.balanceCents)} 元，本次需 ${yuan(machine.priceCents)} 元`,
        );
      }
      const conflict = await tx.booking.findFirst({
        where: { machineId: machine.id, date, startHour, status: 'ACTIVE' },
      });
      if (conflict) throw new ApiError(409, '该时段已被预约');

      const booking = await tx.booking.create({
        data: {
          machineId: machine.id,
          userId,
          date,
          startHour,
          endHour: startHour + 1,
          priceCents: machine.priceCents,
        },
        include: { machine: { include: { room: true } } },
      });
      const balanceAfter = card.balanceCents - machine.priceCents;
      await tx.campusCard.update({ where: { id: card.id }, data: { balanceCents: balanceAfter } });
      await tx.cardTransaction.create({
        data: {
          cardId: card.id,
          amountCents: -machine.priceCents,
          type: 'CONSUME',
          memo: `洗衣房 ${machine.room.name} ${machine.code} ${date} ${startHour}:00-${startHour + 1}:00`,
          balanceAfter,
        },
      });
      await tx.audit.create({
        data: {
          userId,
          action: 'laundry.book',
          target: booking.id,
          detail: `${machine.code} ${date} ${startHour}:00`,
        },
      });
      return booking;
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as { code?: string }).code === 'P2002') throw new ApiError(409, '该时段已被预约');
    throw err;
  }
}

export async function cancelBooking(userId: string, bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      include: { machine: { include: { room: true } } },
    });
    if (!booking) throw new ApiError(404, '预约不存在');
    if (booking.userId !== userId) throw new ApiError(403, '无权取消他人预约');
    if (booking.status !== 'ACTIVE') throw new ApiError(400, '该预约已取消');
    if (booking.date < today()) throw new ApiError(400, '历史预约不能取消');

    const cancelled = await tx.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED' },
      include: { machine: { include: { room: true } } },
    });
    const card = await tx.campusCard.findUnique({ where: { userId } });
    if (card) {
      const balanceAfter = card.balanceCents + booking.priceCents;
      await tx.campusCard.update({ where: { id: card.id }, data: { balanceCents: balanceAfter } });
      await tx.cardTransaction.create({
        data: {
          cardId: card.id,
          amountCents: booking.priceCents,
          type: 'REFUND',
          memo: `取消洗衣预约 ${booking.date} ${booking.startHour}:00 退款`,
          balanceAfter,
        },
      });
    }
    await tx.audit.create({
      data: { userId, action: 'laundry.cancel', target: booking.id, detail: `${booking.date} ${booking.startHour}:00` },
    });
    return cancelled;
  });
}

export async function myBookings(userId: string) {
  return prisma.booking.findMany({
    where: { userId },
    include: { machine: { include: { room: true } } },
    orderBy: [{ date: 'desc' }, { startHour: 'desc' }],
    take: 30,
  });
}
