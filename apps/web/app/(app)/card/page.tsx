"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, Plus, ReceiptText, ShieldCheck, Wallet } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import type { CampusCardInfo, PaymentOrderInfo } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  fieldClass,
  labelClass,
} from "@/components/ui";

const orderLabel: Record<string, string> = { PAID: "已支付", PENDING: "待支付", CANCELLED: "已取消" };
const orderTone: Record<string, "success" | "warning" | "neutral"> = {
  PAID: "success",
  PENDING: "warning",
  CANCELLED: "neutral",
};
const txLabel: Record<string, string> = { RECHARGE: "充值", CONSUME: "消费", REFUND: "退款" };
const txTone: Record<string, "success" | "danger" | "info"> = {
  RECHARGE: "success",
  CONSUME: "danger",
  REFUND: "info",
};

export default function CardPage() {
  const [card, setCard] = useState<CampusCardInfo | null>(null);
  const [orders, setOrders] = useState<PaymentOrderInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("50");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    try {
      const [cardData, orderData] = await Promise.all([
        api<CampusCardInfo>("/card"),
        api<{ items: PaymentOrderInfo[] }>("/payments/orders"),
      ]);
      setCard(cardData);
      setOrders(orderData.items);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitRecharge() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 1 || value > 2000) {
      setFormError("充值金额需在 1 元到 2000 元之间");
      return;
    }
    setSubmitting(true);
    setFormError("");
    try {
      const data = await api<{ order: PaymentOrderInfo; payUrl: string }>("/payments/recharge", {
        method: "POST",
        body: JSON.stringify({ amountYuan: value }),
      });
      setOpen(false);
      window.location.href = data.payUrl || `/pay/${data.order.orderNo}`;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "下单失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelOrder(orderNo: string) {
    if (!confirm("确定取消这笔充值订单吗？")) return;
    try {
      await api(`/payments/orders/${orderNo}/cancel`, { method: "POST" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "取消失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载校园卡…" />;

  return (
    <div>
      <PageHeader
        title="校园卡"
        description="查询余额与流水，在线充值走支付通道下单并验签入账。也可以对智能助手说「帮我用校园卡充值 50 元」。"
      />
      <ErrorBanner message={error} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden lg:col-span-1">
          <div className="bg-indigo-700 p-5 text-white">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-indigo-100">
                <CreditCard className="h-4 w-4" />
                智慧校园一卡通
              </div>
              <ShieldCheck className="h-4 w-4 text-indigo-200" />
            </div>
            <p className="mt-6 text-[11px] text-indigo-100">账户余额（元）</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight">{card?.balanceYuan ?? "0.00"}</p>
            <p className="mt-4 text-[11px] text-indigo-100/80">
              卡状态：{card?.status === "ACTIVE" ? "正常" : "冻结"} · 卡号 {card?.id?.slice(-8).toUpperCase() ?? "—"}
            </p>
          </div>
          <div className="p-4">
            <Button className="w-full" onClick={() => { setAmount("50"); setFormError(""); setOpen(true); }}>
              <Plus className="h-4 w-4" /> 充值
            </Button>
            <p className="mt-2 text-center text-[11px] text-slate-400">充值订单由支付通道托管，回调验签后入账</p>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <ReceiptText className="h-4 w-4 text-slate-400" /> 充值订单
            </h2>
            <span className="text-[11px] text-slate-400">共 {orders.length} 笔</span>
          </div>
          {orders.length === 0 ? (
            <EmptyState icon={<Wallet className="h-8 w-8" />} title="暂无充值订单" />
          ) : (
            <div className="mt-3 space-y-2">
              {orders.map((order) => (
                <div key={order.orderNo} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 px-3 py-2.5">
                  <div>
                    <p className="text-[13px] font-medium text-slate-800">
                      ¥{order.amountYuan} · {order.subject}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {order.orderNo} · {formatDateTime(order.createdAt)}
                      {order.paidAt ? ` · 支付于 ${formatDateTime(order.paidAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={orderTone[order.status] ?? "neutral"}>{orderLabel[order.status] ?? order.status}</Badge>
                    {order.status === "PENDING" ? (
                      <>
                        <Button size="sm" onClick={() => { window.location.href = `/pay/${order.orderNo}`; }}>
                          去支付
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => cancelOrder(order.orderNo)}>
                          取消
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">交易流水</h2>
        {!card || card.transactions.length === 0 ? (
          <EmptyState icon={<ReceiptText className="h-8 w-8" />} title="暂无交易记录" />
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {card.transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="flex items-center gap-2 text-[13px] text-slate-800">
                    <Badge tone={txTone[tx.type] ?? "neutral"}>{txLabel[tx.type] ?? tx.type}</Badge>
                    {tx.memo}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{formatDateTime(tx.createdAt)}</p>
                </div>
                <div className="text-right">
                  <p className={`text-[13px] font-medium ${tx.amountCents >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                    {tx.amountCents >= 0 ? "+" : ""}
                    {tx.amountYuan}
                  </p>
                  <p className="text-[11px] text-slate-400">余额 {tx.balanceAfter}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="校园卡充值">
        <div className="grid gap-3">
          <div>
            <label className={labelClass}>充值金额（元）</label>
            <div className="mb-2 grid grid-cols-4 gap-2">
              {["20", "50", "100", "200"].map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setAmount(value)}
                  className={`rounded-md border px-2 py-2 text-[12px] transition ${
                    amount === value
                      ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                      : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  ¥{value}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              max={2000}
              step="0.01"
              className={fieldClass}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div className="rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            提交后将创建充值订单并跳转收银台，支付通道回调经 HMAC-SHA256 验签后入账，重复回调不会重复加钱。
          </div>
          {formError ? <p className="rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-600">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button size="sm" loading={submitting} onClick={submitRecharge}>
              去支付
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
