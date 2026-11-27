"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CreditCard, ShieldCheck } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import type { PaymentOrderInfo } from "@/lib/types";
import { Badge, Button, Card, ErrorBanner, LoadingBlock, PageHeader } from "@/components/ui";

const orderLabel: Record<string, string> = { PAID: "已支付", PENDING: "待支付", CANCELLED: "已取消" };
const orderTone: Record<string, "success" | "warning" | "neutral"> = {
  PAID: "success",
  PENDING: "warning",
  CANCELLED: "neutral",
};

export default function PayPage() {
  const params = useParams();
  const router = useRouter();
  const orderNo = String(params?.orderNo ?? "");

  const [order, setOrder] = useState<PaymentOrderInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!orderNo) return;
    try {
      setOrder(await api<PaymentOrderInfo>(`/payments/orders/${orderNo}`));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "订单加载失败");
    } finally {
      setLoading(false);
    }
  }, [orderNo]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmPay() {
    if (!order) return;
    setPaying(true);
    setError("");
    try {
      const data = await api<{ ok: boolean; order: PaymentOrderInfo }>(`/payments/orders/${order.orderNo}/simulate`, {
        method: "POST",
      });
      setOrder(data.order);
      setMessage("支付成功，充值金额已存入校园卡。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "支付失败");
    } finally {
      setPaying(false);
    }
  }

  if (loading) return <LoadingBlock text="正在加载订单…" />;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="收银台" description="模拟支付通道：确认支付后由通道签名回调，服务端验签并幂等入账。" />
      <ErrorBanner message={error} />

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <CreditCard className="h-4 w-4 text-indigo-500" /> 校园卡充值
          </div>
          {order ? <Badge tone={orderTone[order.status] ?? "neutral"}>{orderLabel[order.status] ?? order.status}</Badge> : null}
        </div>

        <p className="mt-6 text-center text-3xl font-semibold text-slate-900">
          ¥{order?.amountYuan ?? "0.00"}
        </p>
        <p className="mt-1 text-center text-[11px] text-slate-400">订单号 {order?.orderNo ?? orderNo}</p>

        <div className="mt-6 space-y-2 rounded-md bg-slate-50 p-3 text-[12px] text-slate-600">
          <div className="flex justify-between">
            <span>商品</span>
            <span className="text-slate-800">{order?.subject ?? "校园卡充值"}</span>
          </div>
          <div className="flex justify-between">
            <span>支付通道</span>
            <span className="text-slate-800">{order?.channel ?? "MOCK"}</span>
          </div>
          <div className="flex justify-between">
            <span>创建时间</span>
            <span className="text-slate-800">{order ? formatDateTime(order.createdAt) : "—"}</span>
          </div>
          {order?.paidAt ? (
            <div className="flex justify-between">
              <span>支付时间</span>
              <span className="text-slate-800">{formatDateTime(order.paidAt)}</span>
            </div>
          ) : null}
        </div>

        {message ? (
          <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">{message}</p>
        ) : null}

        <div className="mt-6 flex items-center justify-between">
          <Link href="/card" className="flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-700">
            <ArrowLeft className="h-3.5 w-3.5" /> 返回校园卡
          </Link>
          {order?.status === "PENDING" ? (
            <Button loading={paying} onClick={confirmPay}>
              <ShieldCheck className="h-4 w-4" /> 确认支付（模拟通道）
            </Button>
          ) : order?.status === "PAID" ? (
            <Button variant="secondary" onClick={() => router.push("/card")}>
              查看余额
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
