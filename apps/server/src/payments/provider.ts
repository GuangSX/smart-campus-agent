import crypto from 'node:crypto';
import { config } from '../config';

export type PayStatus = 'PAID' | 'CANCELLED';

export type PaymentCallbackPayload = {
  orderNo: string;
  status: PayStatus;
  amountCents: number;
  sign: string;
};

/**
 * 支付通道抽象：生产环境可替换为微信支付 / 支付宝 / 银联。
 * 新通道只需实现 createPayment 与 verifyCallback，业务层不需要改动。
 */
export interface PaymentProvider {
  readonly name: string;
  createPayment(input: { orderNo: string; amountCents: number; subject: string }): Promise<{
    payUrl: string;
    expiresAt: string;
  }>;
  sign(orderNo: string, status: PayStatus, amountCents: number): string;
  verifyCallback(payload: PaymentCallbackPayload): boolean;
}

/** 模拟支付通道：生成带签名的收银台链接，回调使用 HMAC-SHA256 验签 */
class MockPaymentProvider implements PaymentProvider {
  readonly name = 'MOCK';

  async createPayment(input: { orderNo: string; amountCents: number; subject: string }) {
    return {
      payUrl: `${config.webOrigin}/pay/${input.orderNo}`,
      expiresAt: new Date(Date.now() + config.payment.orderTtlMinutes * 60 * 1000).toISOString(),
    };
  }

  sign(orderNo: string, status: PayStatus, amountCents: number) {
    return crypto
      .createHmac('sha256', config.payment.secret)
      .update(`${orderNo}|${status}|${amountCents}`)
      .digest('hex');
  }

  verifyCallback(payload: PaymentCallbackPayload) {
    const expected = this.sign(payload.orderNo, payload.status, payload.amountCents);
    const a = Buffer.from(expected);
    const b = Buffer.from(payload.sign ?? '');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}

export const paymentProvider: PaymentProvider = new MockPaymentProvider();
