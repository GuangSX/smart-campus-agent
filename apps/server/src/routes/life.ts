import { Router } from 'express';
import { z } from 'zod';
import { currentUser } from '../auth';
import { config } from '../config';
import { ApiError, parseBody } from '../http';
import { cardDto } from '../services/card';
import {
  cancelOrder as cancelFoodOrder,
  completeOrder as completeFoodOrder,
  foodOrderDto,
  listMenu,
  listMerchants,
  myOrders as myFoodOrders,
  placeOrder,
} from '../services/food';
import {
  book,
  bookingDto,
  cancelBooking,
  listRooms,
  listSlots,
  myBookings,
} from '../services/laundry';
import {
  cancelRecharge,
  createRecharge,
  getMyOrder,
  listOrders,
  markPaid,
  orderDto,
  simulatePay,
} from '../services/payment';

const router = Router();

/** 公开路由：第三方支付通道回调（无需登录，靠 HMAC 验签保证可信） */
export const lifePublicRouter = Router();

const callbackSchema = z.object({
  orderNo: z.string().min(1, '缺少订单号'),
  status: z.enum(['PAID', 'CANCELLED']),
  amountCents: z.number().int().positive('金额必须为正整数分'),
  sign: z.string().min(1, '缺少签名'),
});

lifePublicRouter.post('/payments/callback', async (req, res) => {
  const body = parseBody(callbackSchema, req.body);
  const order = await markPaid(body.orderNo, body.status, body.amountCents, body.sign);
  res.json({ ok: true, orderNo: order.orderNo, status: order.status });
});

// ---------- 校园卡 ----------

router.get('/card', async (req, res) => {
  const user = currentUser(req);
  res.json(await cardDto(user.id));
});

// ---------- 支付 / 充值 ----------

router.post('/payments/recharge', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      amountYuan: z.number().min(1, '充值金额至少 1 元').max(2000, '单次充值最多 2000 元'),
    }),
    req.body,
  );
  const payment = await createRecharge(user.id, Math.round(body.amountYuan * 100));
  res.status(201).json(payment);
});

router.get('/payments/orders', async (req, res) => {
  const user = currentUser(req);
  res.json({ items: await listOrders(user.id) });
});

router.get('/payments/orders/:orderNo', async (req, res) => {
  const user = currentUser(req);
  const order = await getMyOrder(user.id, String(req.params.orderNo));
  res.json(orderDto(order));
});

router.post('/payments/orders/:orderNo/simulate', async (req, res) => {
  const user = currentUser(req);
  const order = await simulatePay(user.id, String(req.params.orderNo));
  res.json({ ok: true, order: orderDto(order) });
});

router.post('/payments/orders/:orderNo/cancel', async (req, res) => {
  const user = currentUser(req);
  const order = await cancelRecharge(user.id, String(req.params.orderNo));
  res.json({ ok: true, order: orderDto(order) });
});

// ---------- 洗衣房 ----------

router.get('/laundry/rooms', async (_req, res) => {
  res.json({
    items: await listRooms(),
    meta: config.laundry,
  });
});

router.get('/laundry/machines/:code/slots', async (req, res) => {
  const user = currentUser(req);
  const date = String(req.query.date ?? '');
  if (!date) throw new ApiError(400, '请提供 date 参数（YYYY-MM-DD）');
  res.json(await listSlots(String(req.params.code), date, user.id));
});

router.get('/laundry/bookings/mine', async (req, res) => {
  const user = currentUser(req);
  const bookings = await myBookings(user.id);
  res.json({ items: bookings.map(bookingDto) });
});

router.post('/laundry/bookings', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      machineCode: z.string().min(1, '请选择洗衣设备'),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD'),
      startHour: z.number().int().min(0).max(23),
    }),
    req.body,
  );
  const booking = await book(user.id, body.machineCode, body.date, body.startHour);
  res.status(201).json({ ok: true, booking: bookingDto(booking) });
});

router.delete('/laundry/bookings/:id', async (req, res) => {
  const user = currentUser(req);
  const booking = await cancelBooking(user.id, String(req.params.id));
  res.json({ ok: true, booking: bookingDto(booking) });
});

// ---------- 校内点餐 / 外卖 ----------

router.get('/food/merchants', async (req, res) => {
  const keyword = req.query.keyword ? String(req.query.keyword) : undefined;
  res.json({ items: await listMerchants(keyword) });
});

router.get('/food/merchants/:id/menu', async (req, res) => {
  const keyword = req.query.keyword ? String(req.query.keyword) : undefined;
  res.json(await listMenu(String(req.params.id), keyword));
});

router.get('/food/orders/mine', async (req, res) => {
  const user = currentUser(req);
  const orders = await myFoodOrders(user.id);
  res.json({ items: orders.map(foodOrderDto) });
});

router.post('/food/orders', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      merchantId: z.string().min(1, '请选择档口'),
      items: z
        .array(
          z.object({
            dishId: z.string().min(1),
            quantity: z.number().int().min(1).max(20),
          }),
        )
        .min(1, '请至少选择一道菜品')
        .max(20),
      deliveryMode: z.enum(['PICKUP', 'DELIVERY']),
      address: z.string().max(100).optional(),
      remark: z.string().max(100).optional(),
    }),
    req.body,
  );
  const order = await placeOrder(user.id, body);
  res.status(201).json({ ok: true, order: foodOrderDto(order) });
});

router.post('/food/orders/:id/cancel', async (req, res) => {
  const user = currentUser(req);
  const order = await cancelFoodOrder(user.id, String(req.params.id));
  res.json({ ok: true, order: foodOrderDto(order) });
});

router.post('/food/orders/:id/complete', async (req, res) => {
  const user = currentUser(req);
  const order = await completeFoodOrder(user.id, String(req.params.id));
  res.json({ ok: true, order: foodOrderDto(order) });
});

export default router;
