import { useCallback, useEffect, useMemo, useState } from "react";
import type { Product } from "./products";

/**
 * Пользовательские коллекции (localStorage): избранное,
 * недавно просмотренные. Синхронизируются между вкладками через событие.
 *
 * «Недавно смотрели» хранит только id + время просмотра. Свежие данные
 * (цена/наличие) подтягиваются из каталога через useRecentlyViewedProducts;
 * снимок товара сохраняется рядом и используется только как фолбэк, если
 * товар уже не найден в каталоге.
 */

const FAV_KEY = "lv_favorites";
const RECENT_KEY = "lv_recently_viewed";

const MAX_RECENT = 12;

function readIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
    window.dispatchEvent(new CustomEvent("lv-collections-changed", { detail: { key } }));
  } catch {
    // storage may be unavailable
  }
}

/** Миграция: старый формат хранил снимки товара. Вытаскиваем только id. */
function readRecentEntryIds(): { id: string; at: number }[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (
      parsed
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((e: any) =>
          typeof e === "string"
            ? { id: e, at: 0 }
            : e && typeof e.id === "string"
              ? { id: e.id, at: typeof e.at === "number" ? e.at : 0 }
              : null,
        )
        .filter((e): e is { id: string; at: number } => !!e)
        .slice(0, MAX_RECENT)
    );
  } catch {
    return [];
  }
}

/** Снимки товара хранятся отдельно — только как фолбэк, если товар исчез из каталога. */
const RECENT_SNAP_KEY = "lv_recently_viewed_snaps";

function readSnapshot(productId: string): Product | null {
  try {
    const raw = localStorage.getItem(RECENT_SNAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map?.[productId] ?? null;
  } catch {
    return null;
  }
}

function writeSnapshot(productId: string, product: Product) {
  try {
    const raw = localStorage.getItem(RECENT_SNAP_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[productId] = { ...product, savedAt: Date.now() };
    // Держим снимки только для актуальных id недавних
    const keep = new Set(readRecentEntryIds().map((e) => e.id));
    for (const key of Object.keys(map)) {
      if (!keep.has(key)) delete map[key];
    }
    localStorage.setItem(RECENT_SNAP_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function useCollection(key: string) {
  const [ids, setIds] = useState<string[]>(() =>
    typeof window === "undefined" ? [] : readIds(key),
  );

  useEffect(() => {
    const sync = () => setIds(readIds(key));
    window.addEventListener("lv-collections-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("lv-collections-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, [key]);

  const toggle = useCallback(
    (id: string, max = Infinity): boolean => {
      const current = readIds(key);
      let next: string[];
      let added: boolean;
      if (current.includes(id)) {
        next = current.filter((x) => x !== id);
        added = false;
      } else {
        if (current.length >= max) return false;
        next = [id, ...current];
        added = true;
      }
      writeIds(key, next);
      setIds(next);
      return added;
    },
    [key],
  );

  const clear = useCallback(() => {
    writeIds(key, []);
    setIds([]);
  }, [key]);

  return { ids, toggle, clear };
}

export function useFavorites() {
  const { ids, toggle, clear } = useCollection(FAV_KEY);
  const isFavorite = useCallback((id: string) => ids.includes(id), [ids]);
  const toggleFavorite = useCallback((id: string) => toggle(id, 3), [toggle]);
  return { favorites: ids, isFavorite, toggleFavorite, clearFavorites: clear };
}

export function useRecentlyViewed() {
  const [ids, setIds] = useState(() => (typeof window === "undefined" ? [] : readRecentEntryIds()));

  useEffect(() => {
    const sync = () => setIds(readRecentEntryIds());
    window.addEventListener("lv-collections-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("lv-collections-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const recordView = useCallback((product: Product) => {
    const current = readRecentEntryIds().filter((e) => e.id !== product.id);
    const next = [{ id: product.id, at: Date.now() }, ...current].slice(0, MAX_RECENT);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      writeSnapshot(product.id, product);
      window.dispatchEvent(
        new CustomEvent("lv-collections-changed", { detail: { key: RECENT_KEY } }),
      );
    } catch {
      // ignore
    }
    setIds(next);
  }, []);

  const clearRecent = useCallback(() => {
    try {
      localStorage.removeItem(RECENT_KEY);
      localStorage.removeItem(RECENT_SNAP_KEY);
      window.dispatchEvent(
        new CustomEvent("lv-collections-changed", { detail: { key: RECENT_KEY } }),
      );
    } catch {
      // ignore
    }
    setIds([]);
  }, []);

  return { recent: ids, recordView, clearRecent };
}

/**
 * Подтягивает данные недавно просмотренных товаров из каталога.
 * Если товара в каталоге нет — использует снимок (фолбэк).
 */
export function useRecentlyViewedProducts(
  catalog: Product[],
): { id: string; product: Product; fromCatalog: boolean }[] {
  const { recent } = useRecentlyViewed();
  const byId = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of catalog) map.set(p.id, p);
    return map;
  }, [catalog]);

  const [snapsVersion, setSnapsVersion] = useState(0);
  useEffect(() => {
    const sync = () => setSnapsVersion((v) => v + 1);
    window.addEventListener("storage", sync);
    window.addEventListener("lv-collections-changed", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("lv-collections-changed", sync);
    };
  }, []);

  return useMemo(() => {
    void snapsVersion;
    return recent
      .map((e) => {
        const fromCatalog = byId.get(e.id);
        if (fromCatalog) return { id: e.id, product: fromCatalog, fromCatalog: true };
        const snap = readSnapshot(e.id);
        if (snap) return { id: e.id, product: snap, fromCatalog: false };
        return null;
      })
      .filter((x): x is { id: string; product: Product; fromCatalog: boolean } => !!x);
  }, [recent, byId, snapsVersion]);
}
