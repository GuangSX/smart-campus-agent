import { prisma } from '../db';
import { ApiError } from '../http';

export function yuan(cents: number) {
  return (cents / 100).toFixed(2);
}

/** 读取校园卡；历史账号没有卡时自动补一张，避免影响老数据 */
export async function getCard(userId: string) {
  const existing = await prisma.campusCard.findUnique({
    where: { userId },
    include: { transactions: { orderBy: { createdAt: 'desc' }, take: 20 } },
  });
  if (existing) return existing;

  await prisma.campusCard.create({ data: { userId } });
  return prisma.campusCard.findUniqueOrThrow({
    where: { userId },
    include: { transactions: { orderBy: { createdAt: 'desc' }, take: 20 } },
  });
}

export async function cardDto(userId: string) {
  const card = await getCard(userId);
  return {
    id: card.id,
    balanceCents: card.balanceCents,
    balanceYuan: yuan(card.balanceCents),
    status: card.status,
    transactions: card.transactions.map((item) => ({
      id: item.id,
      amountCents: item.amountCents,
      amountYuan: yuan(item.amountCents),
      type: item.type,
      memo: item.memo,
      balanceAfter: item.balanceAfter,
      createdAt: item.createdAt,
    })),
  };
}

export async function assertActiveCard(userId: string) {
  const card = await getCard(userId);
  if (card.status !== 'ACTIVE') throw new ApiError(400, '校园卡状态异常，请先到服务大厅处理');
  return card;
}
