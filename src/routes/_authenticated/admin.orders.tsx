import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast, Toaster } from "sonner";
import {
  History,
  RotateCcw,
  Package,
  AlertCircle,
  Link as LinkIcon,
  X as XIcon,
} from "lucide-react";
import {
  adminListOrders,
  adminCancelOrderById,
  adminRetryOrderNotification,
} from "@/lib/admin.functions";

type OrderRow = {
  id: string;
  created_at: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  customer_note: string | null;
  items: Array<{
    name: string;
    brand: string;
    category: string;
    qty: number;
    price: number;
    flavor?: string | null;
  }>;
  total_amount: number;
  status: string;
  cancellation_token: string | null;
  client_ip: string | null;
  user_agent: string | null;
  email_sent: boolean;
  telegram_failed: boolean;
  notification_log?: Array<{
    channel: string;
    success: boolean;
    detail: string | null;
    created_at: string;
  }>;
};

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export const Route = createFileRoute("/_authenticated/admin/orders")({
  component: OrdersPage,
});

function OrdersPage() {
  const listOrders = useServerFn(adminListOrders);
  const doCancel = useServerFn(adminCancelOrderById);

  const [rows, setRows] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const cancellingRef = useRef<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const retryingRef = useRef<string | null>(null);
  const retry = useServerFn(adminRetryOrderNotification);

  async function reload() {
    setLoading(true);
    try {
      const data = (await listOrders({
        data: { onlyFailedTelegram: onlyFailed },
      })) as unknown as OrderRow[];
      setRows(data);
    } catch (e) {
      toast.error((e as Error)?.message ?? "Ошибка загрузки заказов");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlyFailed, listOrders]);

  const failedCount = rows.filter((r) => r.telegram_failed).length;

  const STATUS_LABELS: Record<string, { label: string; color: string }> = {
    new: { label: "Новый", color: "bg-primary/15 text-primary border-primary/30" },
    cancelled: {
      label: "Отменён",
      color: "bg-destructive/20 text-destructive border-destructive/40",
    },
    notification_failed: {
      label: "Телеграм не доставлен",
      color: "bg-orange-500/15 text-orange-500 border-orange-500/40",
    },
  };

  async function handleCancel(order: OrderRow) {
    if (order.status === "cancelled") return;
    if (cancellingRef.current) return;

    if (!confirm(`Отменить заказ №${order.id.slice(0, 8)} и вернуть товары на склад?`)) return;

    cancellingRef.current = order.id;
    setCancellingId(order.id);

    try {
      const res = await doCancel({ data: { id: order.id } });
      toast.success(
        res.alreadyCancelled
          ? "Заказ уже был отменён"
          : "Заказ отменён, товары возвращены на склад",
      );
      await reload();
    } catch (e) {
      toast.error((e as Error)?.message ?? "Не удалось отменить заказ");
    } finally {
      cancellingRef.current = null;
      setCancellingId(null);
    }
  }

  async function handleRetry(order: OrderRow, channel: "telegram" | "email") {
    if (retryingRef.current) return;
    retryingRef.current = order.id;
    setRetryingId(order.id);
    try {
      await retry({ data: { id: order.id, channel } });
      toast.success(
        channel === "telegram"
          ? "Уведомление в Telegram отправлено повторно"
          : "Email отправлен повторно",
      );
      await reload();
    } catch (e) {
      toast.error((e as Error)?.message ?? "Не удалось повторно отправить");
    } finally {
      retryingRef.current = null;
      setRetryingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <Toaster position="top-center" theme="dark" richColors />
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl flex items-center gap-2">
          <History className="w-5 h-5" /> Заказы
        </h1>
        <div className="flex items-center gap-2">
          <Link
            to="/"
            search={{ category: "all", brand: "all", flavor: "all", q: "", sort: "default" }}
            className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-primary hover:text-primary/80 transition-colors"
          >
            <Package className="w-4 h-4" /> ← В каталог
          </Link>
          <button
            onClick={() => setOnlyFailed(!onlyFailed)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              onlyFailed
                ? "bg-orange-500/15 text-orange-500 border-orange-500/40"
                : "bg-card text-foreground border-border hover:bg-muted"
            }`}
          >
            {onlyFailed ? <XIcon className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
            {onlyFailed ? "Показать все" : `Только без Telegram (${failedCount})`}
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      ) : rows.length === 0 ? (
        <div className="bg-card border border-border rounded-2xl p-8 text-center">
          <Package className="w-12 h-12 mx-auto text-muted-foreground mb-3" />
          <p className="text-sm text-muted-foreground">
            {onlyFailed ? "Заказов без доставки в Telegram не найдено." : "Заказов пока нет."}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {rows.map((order) => {
            const meta = STATUS_LABELS[order.status] || {
              label: order.status,
              color: "bg-muted text-muted-foreground border-border",
            };
            const isFailed = order.telegram_failed;
            return (
              <div
                key={order.id}
                className={`bg-card border rounded-xl p-3 flex items-start gap-3 ${isFailed ? "border-orange-500/50 bg-orange-500/5" : "border-border"}`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full border ${meta.color}`}
                    >
                      {meta.label}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      {formatDate(order.created_at)}
                    </span>
                    {order.client_ip && (
                      <span className="text-[10px] text-muted-foreground">
                        IP: {order.client_ip}
                      </span>
                    )}
                    {isFailed && (
                      <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full border border-orange-500/50 text-orange-500 bg-orange-500/10">
                        без Telegram
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-foreground mb-1">
                    Заказ №{order.id.slice(0, 8)} · {order.customer_name}
                  </div>
                  {order.customer_phone && (
                    <div className="text-[11px] text-muted-foreground mb-1">
                      {order.customer_phone}
                    </div>
                  )}
                  <div className="text-xs text-muted-foreground mb-2">
                    {order.customer_address}
                    {order.customer_note ? ` · ${order.customer_note}` : ""}
                  </div>
                  <div className="space-y-1">
                    {order.items.map((i, idx) => (
                      <div key={idx} className="flex justify-between text-sm text-muted-foreground">
                        <span>
                          {i.name}
                          {i.brand ? ` (${i.brand})` : ""}
                          {i.flavor ? `, ${i.flavor}` : ""} × {i.qty}
                        </span>
                        <span className="font-semibold">{(i.price * i.qty).toFixed(2)} BYN</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 pt-2 border-t border-border flex justify-between items-center text-sm">
                    <span className="font-bold uppercase tracking-widest">Итого</span>
                    <span className="font-display text-primary">
                      {order.total_amount.toFixed(2)} BYN
                    </span>
                  </div>
                  {order.user_agent && (
                    <div className="mt-1 text-[10px] text-muted-foreground break-all max-w-xs">
                      UA: {order.user_agent}
                    </div>
                  )}
                </div>
                <div className="flex items-start gap-2 shrink-0">
                  {order.cancellation_token && (
                    <a
                      href={`${window.location.origin}/order-cancel?token=${order.cancellation_token}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-primary/40 text-primary text-xs font-semibold hover:bg-primary/5 transition-colors"
                      title="Ссылка отмены заказа"
                    >
                      <LinkIcon className="w-3 h-3" /> Ссылка отмены
                    </a>
                  )}
                  {order.status !== "cancelled" && (
                    <button
                      onClick={() => handleCancel(order)}
                      disabled={cancellingId === order.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 text-red-500 font-bold text-xs border border-red-500/40 hover:bg-red-500/20 transition-colors"
                    >
                      {cancellingId === order.id ? (
                        <>Отменяем...</>
                      ) : (
                        <>
                          <RotateCcw className="w-3 h-3" /> Вернуть товары и отменить
                        </>
                      )}
                    </button>
                  )}
                  {(order.telegram_failed || order.status === "notification_failed") && (
                    <button
                      onClick={() => handleRetry(order, "telegram")}
                      disabled={retryingId === order.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/10 text-orange-500 font-bold text-xs border border-orange-500/40 hover:bg-orange-500/20 transition-colors disabled:opacity-50"
                    >
                      {retryingId === order.id ? "Отправляем…" : "Повторить Telegram"}
                    </button>
                  )}
                  <button
                    onClick={() => handleRetry(order, "email")}
                    disabled={retryingId === order.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/10 text-blue-500 font-bold text-xs border border-blue-500/40 hover:bg-blue-500/20 transition-colors disabled:opacity-50"
                  >
                    {retryingId === order.id && retryingRef.current === order.id
                      ? "Отправляем…"
                      : "Повторить email"}
                  </button>
                  {order.status === "cancelled" && (
                    <span className="text-[10px] text-muted-foreground">Отменён</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
