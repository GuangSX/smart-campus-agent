import crypto from 'node:crypto';
import { prisma } from '../db';
import { ApiError } from '../http';
import { yuan } from './card';

export type FoodDeliveryMode = 'PICKUP' | 'DELIVERY';
export type FoodOrderItemInput = { dishId: string; quantity: number };

const STATUS_LABEL: Record<string, string> = {
  PREPARING: '备餐中',
  READY: '待取餐',
  DELIVERING: '配送中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
};

function makeOrderNo() {
  return `F${Date.now()}${crypto.randomInt(100, 999)}`;
}

function makePickupCode() {
  return String(crypto.randomInt(1000, 9999));
}

/** 以亚洲/上海时区取当前小时，用于判断商户是否在营业时段内 */
function shanghaiHour() {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date()),
  );
}

function isOpenNow(merchant: { status: string; openHour: number; closeHour: number }) {
  if (merchant.status !== 'OPEN') return false;
  const hour = shanghaiHour();
  return hour >= merchant.openHour && hour < merchant.closeHour;
}

/** 取餐/配送状态随时间推进：库中只落 PREPARING/COMPLETED/CANCELLED，展示态按预计时长推导 */
function deriveStatus(order: {
  status: string;
  deliveryMode: string;
  etaMinutes: number;
  createdAt: Date;
}) {
  if (order.status === 'COMPLETED' || order.status === 'CANCELLED') return order.status;
  const elapsedMinutes = (Date.now() - order.createdAt.getTime()) / 60000;
  if (elapsedMinutes < Math.max(5, order.etaMinutes / 2)) return 'PREPARING';
  return order.deliveryMode === 'DELIVERY' ? 'DELIVERING' : 'READY';
}

function dishDto(dish: {
  id: string;
  name: string;
  priceCents: number;
  category: string;
  stock: number;
  available: boolean;
  tags: string;
}) {
  return {
    id: dish.id,
    name: dish.name,
    priceCents: dish.priceCents,
    priceYuan: yuan(dish.priceCents),
    category: dish.category,
    stock: dish.stock,
    available: dish.available,
    tags: dish.tags,
  };
}

function merchantDto(merchant: {
  id: string;
  name: string;
  location: string;
  openHour: number;
  closeHour: number;
  status: string;
}) {
  return {
    id: merchant.id,
    name: merchant.name,
    location: merchant.location,
    openHour: merchant.openHour,
    closeHour: merchant.closeHour,
    status: merchant.status,
    openNow: isOpenNow(merchant),
  };
}

export function foodOrderDto(order: {
  id: string;
  orderNo: string;
  merchantId: string;
  totalCents: number;
  deliveryMode: string;
  address: string;
  remark: string;
  pickupCode: string;
  etaMinutes: number;
  status: string;
  createdAt: Date;
  merchant: { id: string; name: string; location: string };
  items: Array<{ name: string; priceCents: number; quantity: number }>;
}) {
  const status = deriveStatus(order);
  return {
    id: order.id,
    orderNo: order.orderNo,
    merchantId: order.merchantId,
    merchantName: order.merchant.name,
    merchantLocation: order.merchant.location,
    items: order.items.map((item) => ({
      name: item.name,
      priceCents: item.priceCents,
      priceYuan: yuan(item.priceCents),
      quantity: item.quantity,
    })),
    totalCents: order.totalCents,
    totalYuan: yuan(order.totalCents),
    deliveryMode: order.deliveryMode,
    deliveryModeLabel: order.deliveryMode === 'DELIVERY' ? '校内配送' : '到店自取',
    address: order.address,
    remark: order.remark,
    pickupCode: order.pickupCode,
    etaMinutes: order.etaMinutes,
    status,
    statusLabel: STATUS_LABEL[status] ?? status,
    canCancel: status === 'PREPARING',
    createdAt: order.createdAt,
  };
}

const orderInclude = {
  merchant: { select: { id: true, name: true, location: true } },
  items: true,
} as const;

export async function listMerchants(keyword?: string) {
  const merchants = await prisma.foodMerchant.findMany({
    include: { dishes: { where: { available: true } } },
    orderBy: { name: 'asc' },
  });
  return merchants
    .filter((merchant) => (keyword ? merchant.name.includes(keyword) || merchant.location.includes(keyword) : true))
    .map((merchant) => ({
      ...merchantDto(merchant),
      dishCount: merchant.dishes.length,
      minPriceYuan: merchant.dishes.length
        ? yuan(Math.min(...merchant.dishes.map((dish) => dish.priceCents)))
        : null,
    }));
}

export async function listMenu(merchantKey: string, keyword?: string) {
  const merchant =
    (await prisma.foodMerchant.findUnique({ where: { id: merchantKey } })) ??
    (await prisma.foodMerchant.findFirst({ where: { name: { contains: merchantKey } } }));
  if (!merchant) throw new ApiError(404, '未找到该档口/商户');

  const dishes = await prisma.foodDish.findMany({
    where: {
      merchantId: merchant.id,
      ...(keyword ? { name: { contains: keyword } } : {}),
    },
    orderBy: [{ category: 'asc' }, { priceCents: 'asc' }],
  });

  return {
    merchant: merchantDto(merchant),
    count: dishes.length,
    dishes: dishes.map(dishDto),
  };
}

export async function placeOrder(
  userId: string,
  input: {
    merchantId: string;
    items: FoodOrderItemInput[];
    deliveryMode: FoodDeliveryMode;
    address?: string;
    remark?: string;
  },
) {
  const mode: FoodDeliveryMode = input.deliveryMode === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
  const address = (input.address ?? '').trim();
  if (mode === 'DELIVERY' && !address) throw new ApiError(400, '校内配送需要填写送达地址（宿舍楼/房间）');
  if (!input.items.length) throw new ApiError(400, '请至少选择一道菜品');

  const merged = new Map<string, number>();
  for (const item of input.items) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) throw new ApiError(400, '菜品数量必须为正整数');
    merged.set(item.dishId, (merged.get(item.dishId) ?? 0) + quantity);
  }
  const totalQuantity = [...merged.values()].reduce((sum, quantity) => sum + quantity, 0);
  if (totalQuantity > 20) throw new ApiError(400, '单笔订单菜品总数不能超过 20 份');

  const merchant = await prisma.foodMerchant.findUnique({ where: { id: input.merchantId } });
  if (!merchant) throw new ApiError(404, '未找到该档口/商户');
  if (!isOpenNow(merchant)) {
    throw new ApiError(400, `${merchant.name} 当前不在营业时间（${merchant.openHour}:00-${merchant.closeHour}:00）`);
  }

  const dishes = await prisma.foodDish.findMany({ where: { id: { in: [...merged.keys()] } } });
  if (dishes.length !== merged.size) throw new ApiError(400, '部分菜品不存在，请刷新菜单后重试');
  for (const dish of dishes) {
    if (dish.merchantId !== merchant.id) throw new ApiError(400, '不同档口的菜品不能合并下单');
    if (!dish.available) throw new ApiError(400, `${dish.name} 已下架`);
    const quantity = merged.get(dish.id)!;
    if (dish.stock < quantity) throw new ApiError(409, `${dish.name} 库存不足，仅剩 ${dish.stock} 份`);
  }

  const totalCents = dishes.reduce((sum, dish) => sum + dish.priceCents * merged.get(dish.id)!, 0);

  try {
    return await prisma.$transaction(async (tx) => {
      const card = await tx.campusCard.findUnique({ where: { userId } });
      if (!card || card.status !== 'ACTIVE') throw new ApiError(400, '校园卡状态异常');
      if (card.balanceCents < totalCents) {
        throw new ApiError(
          400,
          `校园卡余额不足，当前 ${yuan(card.balanceCents)} 元，本次需 ${yuan(totalCents)} 元`,
        );
      }

      // 条件更新扣减库存，避免并发超卖
      for (const dish of dishes) {
        const quantity = merged.get(dish.id)!;
        const updated = await tx.foodDish.updateMany({
          where: { id: dish.id, stock: { gte: quantity }, available: true },
          data: { stock: { decrement: quantity } },
        });
        if (updated.count === 0) throw new ApiError(409, `${dish.name} 库存不足，请调整数量`);
      }

      const order = await tx.foodOrder.create({
        data: {
          orderNo: makeOrderNo(),
          userId,
          merchantId: merchant.id,
          totalCents,
          deliveryMode: mode,
          address,
          remark: (input.remark ?? '').trim().slice(0, 100),
          pickupCode: mode === 'PICKUP' ? makePickupCode() : '',
          etaMinutes: mode === 'DELIVERY' ? 35 : 20,
          items: {
            create: dishes.map((dish) => ({
              dishId: dish.id,
              name: dish.name,
              priceCents: dish.priceCents,
              quantity: merged.get(dish.id)!,
            })),
          },
        },
        include: orderInclude,
      });

      const balanceAfter = card.balanceCents - totalCents;
      await tx.campusCard.update({ where: { id: card.id }, data: { balanceCents: balanceAfter } });
      await tx.cardTransaction.create({
        data: {
          cardId: card.id,
          amountCents: -totalCents,
          type: 'CONSUME',
          memo: `校内点餐 ${merchant.name} ${order.orderNo}`,
          balanceAfter,
        },
      });
      await tx.audit.create({
        data: {
          userId,
          action: 'food.order',
          target: order.id,
          detail: `${merchant.name} ${mode} ${yuan(totalCents)} 元`,
        },
      });
      return order;
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as { code?: string }).code === 'P2002') throw new ApiError(409, '订单号冲突，请重试');
    throw err;
  }
}

export async function cancelOrder(userId: string, orderId: string) {
  const order = await prisma.foodOrder.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!order) throw new ApiError(404, '订单不存在');
  if (order.userId !== userId) throw new ApiError(403, '无权取消他人订单');
  if (deriveStatus(order) !== 'PREPARING') throw new ApiError(400, '订单已开始制作，无法取消');

  return prisma.$transaction(async (tx) => {
    // 条件更新充当乐观锁，避免重复取消导致重复退款
    const updated = await tx.foodOrder.updateMany({
      where: { id: orderId, status: 'PREPARING' },
      data: { status: 'CANCELLED' },
    });
    if (updated.count === 0) throw new ApiError(400, '订单状态已变化，请刷新后重试');

    for (const item of order.items) {
      await tx.foodDish.update({ where: { id: item.dishId }, data: { stock: { increment: item.quantity } } });
    }

    const card = await tx.campusCard.findUnique({ where: { userId } });
    if (card) {
      const balanceAfter = card.balanceCents + order.totalCents;
      await tx.campusCard.update({ where: { id: card.id }, data: { balanceCents: balanceAfter } });
      await tx.cardTransaction.create({
        data: {
          cardId: card.id,
          amountCents: order.totalCents,
          type: 'REFUND',
          memo: `取消点餐订单 ${order.orderNo} 退款`,
          balanceAfter,
        },
      });
    }
    await tx.audit.create({
      data: { userId, action: 'food.cancel', target: order.id, detail: order.orderNo },
    });
    return tx.foodOrder.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
  });
}

export async function completeOrder(userId: string, orderId: string) {
  const order = await prisma.foodOrder.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!order) throw new ApiError(404, '订单不存在');
  if (order.userId !== userId) throw new ApiError(403, '无权操作他人订单');
  if (order.status === 'CANCELLED') throw new ApiError(400, '订单已取消');
  if (order.status === 'COMPLETED') return order;
  return prisma.foodOrder.update({
    where: { id: orderId },
    data: { status: 'COMPLETED' },
    include: orderInclude,
  });
}

export async function myOrders(userId: string) {
  return prisma.foodOrder.findMany({
    where: { userId },
    include: orderInclude,
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
}
