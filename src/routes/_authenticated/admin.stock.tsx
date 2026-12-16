/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast, Toaster } from "sonner";
import {
  Warehouse,
  Package,
  ShoppingCart,
  Undo2,
  Pencil,
  ArrowDownRight,
  ArrowUpRight,
} from "lucide-react";
import { adminListStockMovements } from "@/lib/admin.functions";

type MovementRow = {
  id: string;
  product_id: string;
  product_name: string | null;
  brand: string | null;
  category: string | null;
  subcategory: string | null;
  delta: number;
  stock_after: number | null;
  reason: string;
  order_id: string | null;
  note: string | null;
  created_at: string;
};

const REASON_META: Record<string, { label: string; icon: any; color: string }> = {
  order: {
    label: "Заказ",
    icon: ShoppingCart,
    color: "bg-red-500/10 text-red-500 border-red-500/40",
  },
  order_cancel: {
    label: "Возврат (отмена заказа)",
    icon: Undo2,
    color: "bg-emerald-500/10 text-emerald-500 border-emerald-500/40",
  },
  manual: {
    label: "Ручная правка",
    icon: Pencil,
    color: "bg-blue-500/10 text-blue-500 border-blue-500/40",
  },
  bulk: {
    label: "Массовая правка",
    icon: Pencil,
    color: "bg-amber-500/10 text-amber-500 border-amber-500/40",
  },
  adjust: {
    label: "Корректировка",
    icon: Pencil,
    color: "bg-muted text-muted-foreground border-border",
  },
};

const CATEGORY_LABELS: Record<string, string> = {
  liquid: "Жидкость",
  disposable: "Одноразка",
  device: "Вейп",
  snus: "Снюс",
  consumable: "Расходники",
};

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const Route = createFileRoute("/_authenticated/admin/stock")({
  component: StockPage,
});

function StockPage() {
  const listMovements = useServerFn(adminListStockMovements);

  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterReason, setFilterReason] = useState<string>("all");

  async function reload() {
    setLoading(true);
    try {
      const moves = (await listMovements()) as unknown as MovementRow[];
      setMovements(moves);
    } catch (e) {
      toast.error((e as Error)?.message ?? "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(
    () => (filterReason === "all" ? movements : movements.filter((m) => m.reason === filterReason)),
    [movements, filterReason],
  );

  return (
    <div className="space-y-4">
      <Toaster position="top-center" theme="dark" richColors />
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl flex items-center gap-2">
          <Warehouse className="w-5 h-5" /> Склад
        </h1>
        <Link
          to="/admin"
          className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-widest text-primary hover:text-primary/80 transition-colors"
        >
          <Package className="w-4 h-4" /> ← Товары
        </Link>
      </div>

      {/* Журнал движений */}
      <section>
        <h2 className="font-display text-lg mb-2">Журнал движений</h2>
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-2">
          {[
            { id: "all", label: "Все" },
            { id: "order", label: "Заказы" },
            { id: "order_cancel", label: "Возвраты" },
            { id: "manual", label: "Ручные" },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilterReason(f.id)}
              className={`shrink-0 px-3 py-1 rounded-full border text-[11px] font-bold transition-colors ${
                filterReason === f.id
                  ? "bg-secondary text-secondary-foreground border-secondary"
                  : "bg-card text-muted-foreground border-border hover:border-secondary/60"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Загрузка…</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-muted-foreground">Движений пока нет.</p>
        ) : (
          <div className="grid gap-1.5">
            {filtered.map((m) => {
              const meta = REASON_META[m.reason] ?? REASON_META.adjust;
              const Icon = meta.icon;
              const positive = m.delta > 0;
              const categoryLabel = m.category ? (CATEGORY_LABELS[m.category] ?? m.category) : null;
              return (
                <div
                  key={m.id}
                  className="bg-card border border-border rounded-xl px-3 py-2 flex items-center gap-3 text-sm"
                >
                  <span
                    className={`shrink-0 w-9 h-9 rounded-lg grid place-items-center ${meta.color}`}
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold truncate">{m.product_name ?? "—"}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {[categoryLabel, m.brand, m.subcategory].filter(Boolean).join(" · ") ||
                        "Товар"}
                      {" · "}
                      {formatDate(m.created_at)}
                      {m.note ? ` · ${m.note}` : ""}
                      {m.order_id && (
                        <span className="font-mono"> · заказ {m.order_id.slice(0, 8)}</span>
                      )}
                    </div>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full border shrink-0 hidden sm:inline-flex items-center gap-1">
                    <span className={meta.color.split(" ").slice(1).join(" ")}>{meta.label}</span>
                  </span>
                  <span
                    className={`flex items-center gap-1 font-bold shrink-0 ${positive ? "text-emerald-500" : "text-red-500"}`}
                  >
                    {positive ? (
                      <ArrowUpRight className="w-4 h-4" />
                    ) : (
                      <ArrowDownRight className="w-4 h-4" />
                    )}
                    {positive ? "+" : ""}
                    {m.delta}
                    {m.stock_after != null && (
                      <span className="text-muted-foreground font-normal text-xs">
                        → {m.stock_after}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
