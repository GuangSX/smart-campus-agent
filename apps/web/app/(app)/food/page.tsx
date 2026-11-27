"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bike, CheckCircle2, Clock, MapPin, Minus, Plus, ShoppingBag, Store, Ticket, Utensils } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import type { FoodDishInfo, FoodMerchantInfo, FoodOrderInfo } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  fieldClass,
  labelClass,
} from "@/components/ui";

const statusTone: Record<string, "success" | "warning" | "info" | "brand" | "neutral" | "danger"> = {
  PREPARING: "warning",
  READY: "info",
  DELIVERING: "brand",
  COMPLETED: "success",
  CANCELLED: "neutral",
};

export default function FoodPage() {
  const [merchants, setMerchants] = useState<FoodMerchantInfo[]>([]);
  const [orders, setOrders] = useState<FoodOrderInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [active, setActive] = useState<FoodMerchantInfo | null>(null);
  const [menu, setMenu] = useState<FoodDishInfo[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [deliveryMode, setDeliveryMode] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const [address, setAddress] = useState("");
  const [remark, setRemark] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [merchantData, orderData] = await Promise.all([
        api<{ items: FoodMerchantInfo[] }>("/food/merchants"),
        api<{ items: FoodOrderInfo[] }>("/food/orders/mine"),
      ]);
      setMerchants(merchantData.items);
      setOrders(orderData.items);
      setError("");
      setActive((prev) => prev ?? merchantData.items[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMenu = useCallback(async (merchantId: string) => {
    setMenuLoading(true);
    try {
      const data = await api<{ dishes: FoodDishInfo[] }>(`/food/merchants/${merchantId}/menu`);
      setMenu(data.dishes);
    } catch (err) {
      setMenu([]);
      setFormError(err instanceof Error ? err.message : "菜单加载失败");
    } finally {
      setMenuLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void loadMenu(active.id);
  }, [active, loadMenu]);

  const cartItems = useMemo(
    () =>
      menu
        .filter((dish) => (cart[dish.id] ?? 0) > 0)
        .map((dish) => ({ dish, quantity: cart[dish.id] })),
    [menu, cart],
  );

  const cartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const totalCents = cartItems.reduce((sum, item) => sum + item.dish.priceCents * item.quantity, 0);

  function selectMerchant(merchant: FoodMerchantInfo) {
    setActive(merchant);
    setCart({});
    setNotice("");
    setFormError("");
  }

  function changeQty(dish: FoodDishInfo, delta: number) {
    setFormError("");
    setCart((prev) => {
      const next = Math.max(0, Math.min(dish.stock, (prev[dish.id] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[dish.id];
      else copy[dish.id] = next;
      return copy;
    });
  }

  async function submitOrder() {
    if (!active) return;
    if (!cartItems.length) {
      setFormError("请先选择菜品");
      return;
    }
    if (deliveryMode === "DELIVERY" && !address.trim()) {
      setFormError("校内配送需要填写送达地址（宿舍楼/房间）");
      return;
    }
    setSubmitting(true);
    setFormError("");
    setNotice("");
    try {
      const data = await api<{ order: FoodOrderInfo }>("/food/orders", {
        method: "POST",
        body: JSON.stringify({
          merchantId: active.id,
          items: cartItems.map((item) => ({ dishId: item.dish.id, quantity: item.quantity })),
          deliveryMode,
          ...(deliveryMode === "DELIVERY" ? { address: address.trim() } : {}),
          ...(remark.trim() ? { remark: remark.trim() } : {}),
        }),
      });
      const order = data.order;
      setNotice(
        order.deliveryMode === "DELIVERY"
          ? `下单成功，约 ${order.etaMinutes} 分钟后送达 ${order.address}，已从校园卡扣款 ¥${order.totalYuan}。`
          : `下单成功，取餐码 ${order.pickupCode}，约 ${order.etaMinutes} 分钟后可取餐，已扣款 ¥${order.totalYuan}。`,
      );
      setCart({});
      setRemark("");
      await Promise.all([loadMenu(active.id), load()]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "下单失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelOrder(order: FoodOrderInfo) {
    if (!confirm(`确定取消订单 ${order.orderNo} 吗？¥${order.totalYuan} 将退回校园卡。`)) return;
    try {
      await api(`/food/orders/${order.id}/cancel`, { method: "POST" });
      await load();
      if (active) void loadMenu(active.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : "取消失败");
    }
  }

  async function completeOrder(order: FoodOrderInfo) {
    try {
      await api(`/food/orders/${order.id}/complete`, { method: "POST" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "操作失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载校内点餐…" />;

  return (
    <div>
      <PageHeader
        title="校内点餐"
        description="选择食堂档口下单，支持到店自取与宿舍配送，餐费直接从校园卡扣除，备餐阶段可取消并原路退款。也可以对智能助手说「帮我点一份番茄炒蛋盖饭，自取」。"
      />
      <ErrorBanner message={error} />

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="p-3">
          <p className="px-2 pb-2 text-xs font-medium text-slate-500">档口 / 商户</p>
          <div className="space-y-1.5">
            {merchants.map((merchant) => (
              <button
                key={merchant.id}
                type="button"
                onClick={() => selectMerchant(merchant)}
                className={`w-full rounded-md border px-3 py-2.5 text-left transition ${
                  active?.id === merchant.id
                    ? "border-indigo-300 bg-indigo-50/60"
                    : "border-slate-100 hover:border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-medium text-slate-800">{merchant.name}</p>
                  {merchant.openNow ? <Badge tone="success">营业中</Badge> : <Badge tone="neutral">休息中</Badge>}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <MapPin className="mr-0.5 inline h-3 w-3" />
                  {merchant.location}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {merchant.dishCount} 道菜 · {merchant.minPriceYuan ? `¥${merchant.minPriceYuan} 起` : "暂无菜品"} ·{" "}
                  {merchant.openHour}:00-{merchant.closeHour}:00
                </p>
              </button>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">{active ? `${active.name} · 菜单` : "菜单"}</h2>
              {active && !active.openNow ? (
                <span className="text-[11px] text-amber-600">当前不在营业时间，暂不可下单</span>
              ) : null}
            </div>

            {menuLoading ? (
              <p className="py-8 text-center text-[12px] text-slate-400">正在加载菜单…</p>
            ) : menu.length === 0 ? (
              <EmptyState icon={<Utensils className="h-8 w-8" />} title="该档口暂无菜品" />
            ) : (
              <div className="mt-3 space-y-2">
                {menu.map((dish) => {
                  const quantity = cart[dish.id] ?? 0;
                  const disabled = !dish.available || dish.stock <= 0;
                  return (
                    <div
                      key={dish.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 px-3 py-2.5 ${
                        disabled ? "opacity-50" : ""
                      }`}
                    >
                      <div>
                        <p className="text-[13px] font-medium text-slate-800">
                          {dish.name}
                          <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                            {dish.category}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          ¥{dish.priceYuan}
                          {dish.tags ? ` · ${dish.tags}` : ""} · 余 {dish.stock} 份
                          {dish.available ? "" : " · 已下架"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {quantity > 0 ? (
                          <>
                            <button
                              type="button"
                              onClick={() => changeQty(dish, -1)}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center text-[13px] font-medium text-slate-800">{quantity}</span>
                          </>
                        ) : null}
                        <button
                          type="button"
                          disabled={disabled || quantity >= dish.stock}
                          onClick={() => changeQty(dish, 1)}
                          className="rounded-md border border-indigo-200 p-1.5 text-indigo-600 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <ShoppingBag className="h-4 w-4 text-indigo-500" /> 购物车（{cartCount} 份）
            </h2>

            {cartItems.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-slate-400">还没有选择菜品</p>
            ) : (
              <div className="mt-3 space-y-1.5">
                {cartItems.map((item) => (
                  <div key={item.dish.id} className="flex items-center justify-between text-[12px] text-slate-600">
                    <span>
                      {item.dish.name} × {item.quantity}
                    </span>
                    <span>¥{((item.dish.priceCents * item.quantity) / 100).toFixed(2)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-[13px] font-semibold text-slate-900">
                  <span>合计</span>
                  <span>¥{(totalCents / 100).toFixed(2)}</span>
                </div>
              </div>
            )}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass}>履约方式</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("PICKUP")}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[12px] transition ${
                      deliveryMode === "PICKUP"
                        ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Ticket className="h-3.5 w-3.5" /> 到店自取
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("DELIVERY")}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[12px] transition ${
                      deliveryMode === "DELIVERY"
                        ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <Bike className="h-3.5 w-3.5" /> 校内配送
                  </button>
                </div>
              </div>
              <div>
                <label className={labelClass}>备注（可选）</label>
                <input
                  className={fieldClass}
                  value={remark}
                  maxLength={100}
                  placeholder="少盐、不要香菜…"
                  onChange={(e) => setRemark(e.target.value)}
                />
              </div>
            </div>

            {deliveryMode === "DELIVERY" ? (
              <div className="mt-3">
                <label className={labelClass}>送达地址</label>
                <input
                  className={fieldClass}
                  value={address}
                  maxLength={100}
                  placeholder="例如：梅园 3 号楼 402"
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
            ) : null}

            {notice ? (
              <p className="mt-3 flex items-start gap-2 rounded-md bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {notice}
              </p>
            ) : null}
            {formError ? <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-600">{formError}</p> : null}

            <div className="mt-4 flex justify-end">
              <Button onClick={() => void submitOrder()} loading={submitting} disabled={!cartItems.length}>
                提交订单并扣款
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">我的点餐订单</h2>
        {orders.length === 0 ? (
          <EmptyState icon={<Store className="h-8 w-8" />} title="暂无点餐订单" description="下单后可在这里查看取餐码、配送进度并取消订单。" />
        ) : (
          <div className="mt-3 space-y-2">
            {orders.map((order) => (
              <div
                key={order.id}
                className={`rounded-md border border-slate-100 px-3 py-2.5 ${
                  order.status === "CANCELLED" ? "opacity-50" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-medium text-slate-800">
                      {order.merchantName} · ¥{order.totalYuan}
                      <span className="ml-2 text-[11px] font-normal text-slate-400">{order.deliveryModeLabel}</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {order.items.map((item) => `${item.name}×${item.quantity}`).join("、")}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {formatDateTime(order.createdAt)} · 单号 {order.orderNo}
                      {order.deliveryMode === "DELIVERY"
                        ? order.address
                          ? ` · 送至 ${order.address}`
                          : ""
                        : order.pickupCode
                          ? ` · 取餐码 ${order.pickupCode}`
                          : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone[order.status] ?? "neutral"}>
                      <Clock className="h-3 w-3" /> {order.statusLabel}
                    </Badge>
                    {order.canCancel ? (
                      <Button variant="secondary" size="sm" onClick={() => void cancelOrder(order)}>
                        取消并退款
                      </Button>
                    ) : null}
                    {order.status === "READY" || order.status === "DELIVERING" ? (
                      <Button variant="secondary" size="sm" onClick={() => void completeOrder(order)}>
                        确认收货
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
