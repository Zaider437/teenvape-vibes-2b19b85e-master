/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast, Toaster } from "sonner";
import {
  Warehouse,
  AlertTriangle,
  Package,
  ShoppingCart,
  Undo2,
  Pencil,
  ArrowDownRight,
  ArrowUpRight,
} from "lucide-react";
import {
  adminListStockMovements,
  adminListLowStock,
  adminUpdateStock,
} from "@/lib/admin.functions";

type MovementRow = {
  id: string;
  product_id: string;
  product_name: string | null;
  delta: number;
  stock_after: number | null;
  reason: string;
  order_id: string | null;
  note: string | null;
  created_at: string;
};

type LowStockRow = {
  id: string;
  name: string;
  brand: string;
  category: string;
  stock_quantity: number;
  is_active: boolean;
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
  const listLowStock = useServerFn(adminListLowStock);
  const updateStock = useServerFn(adminUpdateStock);

  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [lowStock, setLowStock] = useState<LowStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterReason, setFilterReason] = useState<string>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const [moves, low] = await Promise.all([
        listMovements() as unknown as MovementRow[],
        listLowStock({ data: { threshold: 5 } }) as unknown as LowStockRow[],
      ]);
      setMovements(moves);
      setLowStock(low);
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

  async function saveStock(row: LowStockRow) {
    const val = parseInt(editValue, 10);
    if (isNaN(val) || val < 0) {
      toast.error("Введите корректное число");
      return;
    }
    setSavingId(row.id);
    try {
      await updateStock({ data: { id: row.id, stock_quantity: val } });
      toast.success(`Остаток «${row.name}» обновлён`);
      setEditingId(null);
      await reload();
    } catch (e) {
      toast.error((e as Error)?.message ?? "Не удалось обновить остаток");
    } finally {
      setSavingId(null);
    }
  }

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

      {/* Алерты низкого склада */}
      <section>
        <h2 className="font-display text-lg flex items-center gap-2 mb-2">
          <AlertTriangle className="w-4 h-4 text-amber-500" /> Низкий склад (≤ 5)
        </h2>
        {loading ? (
          <p className="text-sm text-muted-foreground">Загрузка…</p>
        ) : lowStock.length === 0 ? (
          <p className="text-sm text-muted-foreground">Все товары в достатке 🎉</p>
        ) : (
          <div className="grid gap-2">
            {lowStock.map((row) => (
              <div
                key={row.id}
                className={`bg-card border rounded-xl p-3 flex items-center gap-3 ${
                  row.stock_quantity === 0
                    ? "border-red-500/50 bg-red-500/5"
                    : "border-amber-500/40 bg-amber-500/5"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    {row.brand} · {row.category}
                  </div>
                  <div className="font-bold text-sm truncate">{row.name}</div>
                </div>
                <span
                  className={`text-lg font-display ${row.stock_quantity === 0 ? "text-red-500" : "text-amber-500"}`}
                >
                  {row.stock_quantity}
                </span>
                {editingId === row.id ? (
                  <>
                    <input
                      type="number"
                      min="0"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      className="w-20 h-9 rounded-lg bg-background border-2 border-border px-2 text-sm"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveStock(row);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                    <button
                      onClick={() => saveStock(row)}
                      disabled={savingId === row.id}
                      className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs disabled:opacity-50"
                    >
                      {savingId === row.id ? "…" : "Ок"}
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 rounded-lg bg-muted font-semibold text-xs"
                    >
                      Отмена
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => {
                      setEditingId(row.id);
                      setEditValue(String(row.stock_quantity));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-muted font-semibold text-xs hover:bg-muted/80"
                  >
                    Править
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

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
