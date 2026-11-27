import crypto from 'node:crypto';
import { prisma } from '../db';
import { ApiError } from '../http';
import { paymentProvider, type PayStatus } from '../payments/provider';
import { getCard, yuan } from './card';

function orderNo() {
  const tail = String(crypto.randomInt(100, 999));
  return `R${Date.now()}${tail}`;
}

export function orderDto(order: {
  orderNo: string;
  amountCents: number;
  subject: string;
  status: string;
  channel: string;
  paidAt: Date | null;
  createdAt: Date;
}) {
  return {
    orderNo: order.orderNo,
    amountCents: order.amountCents,
    amountYuan: yuan(order.amountCents),
    subject: order.subject,
    status: order.status,
    channel: order.channel,
    paidAt: order.paidAt,
    createdAt: order.createdAt,
  };
}

/** 创建充值订单并返回收银台链接 */
export async function createRecharge(userId: string, amountCents: number) {
  if (!Number.isInteger(amountCents) || amountCents < 100 || amountCents > 200000) {
    throw new ApiError(400, '充值金额需在 1 元到 2000 元之间');
  }
  const card = await getCard(userId);
  if (card.status !== 'ACTIVE') throw new ApiError(400, '校园卡状态异常，暂不能充值');

  const order = await prisma.paymentOrder.create({
    data: {
      orderNo: orderNo(),
      userId,
      amountCents,
      subject: '校园卡充值',
      channel: paymentProvider.name,
    },
  });
  const payment = await paymentProvider.createPayment({
    orderNo: order.orderNo,
    amountCents,
    subject: order.subject,
  });
  return { order: orderDto(order), ...payment };
}

export async function getOrder(orderNoValue: string) {
  const order = await prisma.paymentOrder.findUnique({ where: { orderNo: orderNoValue } });
  if (!order) throw new ApiError(404, '订单不存在');
  return order;
}

export async function getMyOrder(userId: string, orderNoValue: string) {
  const order = await getOrder(orderNoValue);
  if (order.userId !== userId) throw new ApiError(403, '无权查看该订单');
  return order;
}

/** 支付成功回调：验签 + 幂等入账 */
export async function markPaid(orderNoValue: string, status: PayStatus, amountCents: number, sign: string) {
  if (!paymentProvider.verifyCallback({ orderNo: orderNoValue, status, amountCents, sign })) {
    throw new ApiError(400, '支付回调验签失败');
  }
  const order = await getOrder(orderNoValue);
  if (order.amountCents !== amountCents) throw new ApiError(400, '回调金额与订单不一致');
  if (order.status === 'PAID') return order;
  if (order.status === 'CANCELLED') throw new ApiError(400, '订单已取消，不能支付');

  if (status === 'CANCELLED') {
    return prisma.paymentOrder.update({ where: { orderNo: orderNoValue }, data: { status: 'CANCELLED' } });
  }

  return prisma.$transaction(async (tx) => {
    // updateMany 条件更新充当乐观锁，保证回调重复推送时只入账一次
    const updated = await tx.paymentOrder.updateMany({
      where: { orderNo: orderNoValue, status: 'PENDING' },
      data: { status: 'PAID', paidAt: new Date() },
    });
    if (updated.count === 0) {
      return tx.paymentOrder.findUniqueOrThrow({ where: { orderNo: orderNoValue } });
    }

    const card = await tx.campusCard.findUnique({ where: { userId: order.userId } });
    if (!card) throw new ApiError(404, '校园卡不存在');
    const balanceAfter = card.balanceCents + order.amountCents;
    await tx.campusCard.update({ where: { id: card.id }, data: { balanceCents: balanceAfter } });
    await tx.cardTransaction.create({
      data: {
        cardId: card.id,
        amountCents: order.amountCents,
        type: 'RECHARGE',
        memo: `支付通道充值 ${orderNoValue}`,
        balanceAfter,
      },
    });
    return tx.paymentOrder.findUniqueOrThrow({ where: { orderNo: orderNoValue } });
  });
}

/** 模拟收银台确认支付：由后端通道生成签名后走与真实回调完全一致的验签入账流程 */
export async function simulatePay(userId: string, orderNoValue: string) {
  const order = await getMyOrder(userId, orderNoValue);
  if (order.status !== 'PENDING') throw new ApiError(400, '订单状态不允许支付');
  const sign = paymentProvider.sign(order.orderNo, 'PAID', order.amountCents);
  return markPaid(order.orderNo, 'PAID', order.amountCents, sign);
}

export async function cancelRecharge(userId: string, orderNoValue: string) {
  const order = await getMyOrder(userId, orderNoValue);
  if (order.status !== 'PENDING') throw new ApiError(400, '订单状态不允许取消');
  return prisma.paymentOrder.update({ where: { orderNo: orderNoValue }, data: { status: 'CANCELLED' } });
}

export async function listOrders(userId: string) {
  const orders = await prisma.paymentOrder.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  return orders.map(orderDto);
}
