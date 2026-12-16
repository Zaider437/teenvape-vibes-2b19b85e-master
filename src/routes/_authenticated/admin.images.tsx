import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast, Toaster } from "sonner";
import { Images, Search, X as XIcon, RotateCcw, Clock, CheckCircle2 } from "lucide-react";
import {
  adminListProducts,
  adminListImageHistory,
  adminRestoreImageVersion,
} from "@/lib/admin.functions";
import { formatImageUrl } from "@/lib/product-helpers";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type ProductRow = {
  id: string;
  name: string;
  brand: string;
  emoji: string;
  image_url: string | null;
  display_image_url?: string | null;
};

type HistoryRow = {
  id: string;
  image_url: string;
  created_at: string;
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const Route = createFileRoute("/_authenticated/admin/images")({
  component: ImagesPage,
});

function ImagesPage() {
  const listProducts = useServerFn(adminListProducts);
  const listHistory = useServerFn(adminListImageHistory);
  const restoreVersion = useServerFn(adminRestoreImageVersion);

  const [rows, setRows] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState<ProductRow | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const data = (await listProducts()) as unknown as ProductRow[];
      setRows(data);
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

  async function openHistory(row: ProductRow) {
    setTarget(row);
    setHistoryLoading(true);
    setHistory([]);
    try {
      const data = (await listHistory({
        data: { productId: row.id },
      })) as unknown as HistoryRow[];
      setHistory(data);
    } catch (e) {
      toast.error((e as Error)?.message ?? "Не удалось загрузить историю");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function restore(rowId: string, historyId: string) {
    setRestoringId(historyId);
    try {
      await restoreVersion({ data: { productId: rowId, historyId } });
      toast.success("Изображение восстановлено");
      setTarget(null);
      await reload();
    } catch (e) {
      toast.error((e as Error)?.message ?? "Не удалось восстановить");
    } finally {
      setRestoringId(null);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.name, r.brand, r.emoji].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }, [rows, query]);

  return (
    <div className="space-y-4">
      <Toaster position="top-center" theme="dark" richColors />
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl flex items-center gap-2">
          <Images className="w-5 h-5" /> Версии фото
        </h1>
        <span className="text-xs text-muted-foreground">
          Прошлые фото сохраняются автоматически при смене изображения
        </span>
      </div>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск товара…"
          className="w-full h-11 pl-10 pr-10 rounded-xl bg-card border border-border text-sm focus:outline-none focus:border-primary/60"
          aria-label="Поиск товара"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-muted grid place-items-center"
            aria-label="Очистить"
          >
            <XIcon className="w-4 h-4" />
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      ) : (
        <div className="grid gap-2">
          {filtered.map((row) => (
            <button
              key={row.id}
              onClick={() => openHistory(row)}
              className="bg-card border border-border rounded-xl p-2.5 flex items-center gap-3 text-left hover:border-primary/60 transition-colors"
            >
              <div className="w-12 h-12 rounded-lg bg-muted grid place-items-center text-2xl shrink-0 overflow-hidden">
                {row.display_image_url || row.image_url ? (
                  <img
                    loading="lazy"
                    decoding="async"
                    src={row.display_image_url || formatImageUrl(row.image_url) || ""}
                    alt=""
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span>{row.emoji || "🖼️"}</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  {row.brand}
                </div>
                <div className="font-bold text-sm truncate">{row.name}</div>
              </div>
              <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>
          ))}
        </div>
      )}

      <Dialog open={!!target} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent className="max-w-lg w-[calc(100%-2rem)] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>История фото — {target?.name}</DialogTitle>
          </DialogHeader>
          {historyLoading ? (
            <p className="text-sm text-muted-foreground">Загрузка…</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">
              Прошлых версий фото нет. Версии сохраняются при смене изображения товара.
            </p>
          ) : (
            <div className="grid gap-2">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="border border-border rounded-lg p-2 flex items-center gap-3"
                >
                  <img
                    loading="lazy"
                    decoding="async"
                    src={formatImageUrl(h.image_url) || h.image_url}
                    alt=""
                    className="w-14 h-14 rounded object-contain bg-muted shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-muted-foreground">
                      {formatDate(h.created_at)}
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate" title={h.image_url}>
                      …{h.image_url.slice(-40)}
                    </div>
                  </div>
                  <button
                    onClick={() => restore(target!.id, h.id)}
                    disabled={restoringId === h.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 text-primary font-bold text-xs border border-primary/40 hover:bg-primary/20 disabled:opacity-50 shrink-0"
                  >
                    {restoringId === h.id ? (
                      "Восстанавливаю…"
                    ) : (
                      <>
                        <RotateCcw className="w-3 h-3" /> Вернуть
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
