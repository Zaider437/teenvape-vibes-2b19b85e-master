import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { getEventSettings } from "@/lib/admin.functions";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  X,
  Flame,
  CheckCircle2,
  Heart,
  Search,
  Send,
  ClipboardList,
  Home,
  Clock3,
} from "lucide-react";
import { CartProvider, useCart, type CartItem } from "../lib/cart";
import {
  CATEGORIES,
  fetchProductsWithImages,
  invalidateProductsCache,
  type Product,
} from "../lib/products";
import { createOrder, debugEnv, getMeetingTimes, getCategoryOrder } from "../lib/orders.functions";
import { toast, Toaster } from "sonner";
import { FallingEffects } from "../components/FallingEffects";
import { LoveVapeLogo } from "../components/LoveVapeLogo";
import { HangingBulbContact } from "../components/HangingBulbContact";
import { NewsCarousel } from "../components/NewsCarousel";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../components/ui/sheet";
import { Skeleton } from "../components/ui/skeleton";
import {
  useFavorites,
  useRecentlyViewed,
  useRecentlyViewedProducts,
} from "../lib/user-collections";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LoveVape — вейпы, жижи и расходники в Гродно" },
      {
        name: "description",
        content:
          "Vape магазин. Снюс, расходники, электронки и жидкости. Заказ доступен через сайт.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    category: typeof search.category === "string" ? search.category : "all",
    brand: typeof search.brand === "string" ? search.brand : "all",
    flavor: typeof search.flavor === "string" ? search.flavor : "all",
    q: typeof search.q === "string" ? search.q : "",
    sort: typeof search.sort === "string" ? search.sort : "default",
  }),
  component: function IndexRoute() {
    const [snowActive, setSnowActive] = useState<boolean | undefined>(undefined);
    return (
      <CartProvider>
        <FallingEffects onSnowChange={setSnowActive} />
        <Shop snowActive={snowActive} />
        <Toaster position="top-center" theme="dark" richColors />
      </CartProvider>
    );
  },
});

export function Shop({
  snowActive,
  eventPreview,
}: {
  snowActive?: boolean;
  eventPreview?: boolean;
}) {
  // Shop is reused on /event preview, so reading search via Route.useSearch()
  // would fail there because the active route is not "/".
  const search = useSearch({ strict: false }) as {
    category?: string;
    brand?: string;
    flavor?: string;
    q?: string;
    sort?: string;
  };
  const navigate = useNavigate();
  const setParams = useCallback(
    (patch: Record<string, string>) => {
      navigate({
        to: "/",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        search: (prev: any) => ({ ...prev, ...patch }),
        replace: true,
      });
    },
    [navigate],
  );
  const category = search.category || "all";
  const setCategory = (id: string) => setParams({ category: id, brand: "all", flavor: "all" });
  const brand = search.brand || "all";
  const setBrand = (v: string) => setParams({ brand: v, flavor: "all" });
  const flavor = search.flavor || "all";
  const setFlavor = (v: string) => setParams({ flavor: v });
  const query = search.q || "";
  const setQuery = (v: string) => setParams({ q: v });
  const sort = search.sort || "default";
  const setSort = (v: string) => setParams({ sort: v });

  const [eventSettings, setEventSettings] = useState<
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    any
  >(null);
  const getEvt = useServerFn(getEventSettings);
  useEffect(() => {
    getEvt()
      .then((s) => setEventSettings(s))
      .catch(() => setEventSettings(null));
  }, [getEvt]);

  const eventEnabled = !!eventSettings?.enabled || !!eventPreview;
  const eventStart = eventSettings ? new Date(eventSettings.start_at).getTime() : 0;
  const eventEnd = eventSettings ? new Date(eventSettings.end_at).getTime() : 0;
  const now = Date.now();
  const eventThemeActive =
    eventPreview ||
    (eventEnabled && eventStart > 0 && now >= eventStart && (eventEnd === 0 || now <= eventEnd));
  const eventTimerVisible = eventEnabled && !eventPreview && eventStart > 0 && now < eventStart;
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const productsLoadedRef = useRef(false);
  const productsRetryRef = useRef(0);
  const [meetingTimes, setMeetingTimes] = useState<string[]>([]);
  const [loadingMeetingTimes, setLoadingMeetingTimes] = useState(true);
  const [categoryOrder, setCategoryOrder] = useState<string[]>([]);
  const [hoveredBrand, setHoveredBrand] = useState<string | null>(null);
  const { items } = useCart();
  const { recordView, clearRecent } = useRecentlyViewed();
  const recentProducts = useRecentlyViewedProducts(products);
  const fetchProductsServer = useServerFn(fetchProductsWithImages);
  const cartQtyByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.product.id, (map.get(item.product.id) ?? 0) + item.qty);
    }
    return map;
  }, [items]);

  const availableProducts = useMemo(() => {
    return products.filter((p) => {
      const cartQty = cartQtyByProduct.get(p.id) ?? 0;
      const remaining = (p.stock_quantity ?? Infinity) - cartQty;
      return remaining > 0;
    });
  }, [products, cartQtyByProduct]);

  useEffect(() => {
    let cancelled = false;
    const load = (showError: boolean) =>
      fetchProductsServer()
        .then((data) => {
          if (!cancelled) {
            setProducts(data);
            productsLoadedRef.current = true;
          }
        })
        .catch((err) => {
          console.error("[shop] load products failed", err);
          if (!cancelled) {
            // Уже загруженный каталог не сбрасываем — только сообщаем об обновлении
            if (!productsLoadedRef.current) {
              toast.error("Не удалось загрузить каталог");
            }
            // Ретраи с паузой: часто помогает, когда Supabase/Coldflare-worker временно тормозит
            if (productsRetryRef.current < 3) {
              productsRetryRef.current += 1;
              setTimeout(() => {
                if (!cancelled) load(false);
              }, 5000 * productsRetryRef.current);
            } else if (showError) {
              toast.error("Не удалось обновить каталог — показаны сохранённые товары");
            }
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingProducts(false);
        });
    load(true);

    getMeetingTimes()
      .then((data) => {
        if (!cancelled) setMeetingTimes(data);
      })
      .catch((err) => {
        console.error("[shop] load meeting times failed", err);
      })
      .finally(() => {
        if (!cancelled) setLoadingMeetingTimes(false);
      });
    getCategoryOrder()
      .then((data) => {
        if (!cancelled && Array.isArray(data)) setCategoryOrder(data);
      })
      .catch((err) => {
        console.error("[shop] load category order failed", err);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchProductsServer]);

  const hasSubfilters =
    category === "liquid" ||
    category === "consumable" ||
    category === "device" ||
    category === "disposable" ||
    category === "snus";

  const inCategory = useMemo(
    () =>
      category === "all"
        ? availableProducts
        : availableProducts.filter((p) => p.category === category),
    [category, availableProducts],
  );

  const brandOptions = useMemo(() => {
    if (!hasSubfilters) return [] as string[];
    return Array.from(new Set(inCategory.map((p) => p.brand))).sort((a, b) =>
      a.localeCompare(b, "en"),
    );
  }, [inCategory, hasSubfilters]);

  const flavorsByBrand = useMemo(() => {
    if (!hasSubfilters) return new Map<string, string[]>();
    const map = new Map<string, string[]>();
    for (const p of inCategory) {
      if (!p.flavor) continue;
      const list = map.get(p.brand) || [];
      if (!list.includes(p.flavor)) list.push(p.flavor);
      map.set(p.brand, list);
    }
    return map;
  }, [inCategory, hasSubfilters]);

  const flavorOptions = useMemo(() => {
    if (!hasSubfilters) return [] as string[];
    const set = new Set<string>();
    const productsForBrand =
      brand === "all" ? inCategory : inCategory.filter((p) => p.brand === brand);
    for (const p of productsForBrand) {
      const value =
        category.toLowerCase() === "snus" ||
        category.toLowerCase() === "disposable" ||
        category.toLowerCase() === "liquid"
          ? p.name && p.name.includes(" - ")
            ? p.name.split(" - ").pop() || p.name
            : p.name || ""
          : p.flavor;
      if (value) set.add(value);
    }
    return Array.from(set).sort();
  }, [inCategory, hasSubfilters, brand, category]);

  const dynamicCategories = useMemo(() => {
    const uniqueCategories = Array.from(new Set(availableProducts.map((p) => p.category)));
    const CATEGORY_MAP: Record<string, { label: string; emoji?: string; image?: string }> = {
      all: { label: "Всё", image: "/assets/images/01a14a5f-7a7f-7843-9509-464d90a7f0ca.png" },
      disposable: { label: "Одноразки", image: "/assets/images/photo_5350826908158993580_y.png" },
      device: { label: "Устройства", image: "/assets/images/photo_5350826908158993578_y.png" },
      liquid: { label: "Жидкости", image: "/assets/images/photo_5350826908158993581_y.png" },
      consumable: { label: "Расходники", image: "/assets/images/photo_5350826908158993582_y.png" },
      snus: { label: "Снюс", image: "/assets/images/photo_5350826908158993579_y.png" },
    };

    const hasAll = categoryOrder.includes("all");
    const orderToUse = hasAll ? categoryOrder : ["all", ...categoryOrder];

    const allCategories = Array.from(new Set([...orderToUse, "all", ...uniqueCategories])).filter(
      (id) => id === "all" || uniqueCategories.includes(id),
    );

    const sortedCategories = [...allCategories].sort((a, b) => {
      const idxA = orderToUse.indexOf(a);
      const idxB = orderToUse.indexOf(b);
      const posA = idxA === -1 ? (a === "all" ? 0 : 9999) : idxA;
      const posB = idxB === -1 ? (b === "all" ? 0 : 9999) : idxB;
      return posA - posB;
    });

    return sortedCategories.map((id) => {
      const mapped = CATEGORY_MAP[id];
      if (mapped) {
        return { id, label: mapped.label, emoji: mapped.emoji, image: mapped.image };
      }
      const label = id.charAt(0).toUpperCase() + id.slice(1);
      return { id, label, emoji: "📦" };
    });
  }, [availableProducts, categoryOrder]);

  function selectCategory(id: string) {
    setCategory(id);
    setBrand("all");
    setFlavor("all");
  }

  const filtered = useMemo(() => {
    let list = inCategory;
    if (hasSubfilters) {
      if (brand !== "all") list = list.filter((p) => p.brand === brand);
      if (flavor !== "all") {
        const useSubcategory =
          category.toLowerCase() === "snus" ||
          category.toLowerCase() === "disposable" ||
          category.toLowerCase() === "liquid";
        if (useSubcategory) {
          list = list.filter((p) =>
            p.name && p.name.includes(" - ")
              ? p.name.split(" - ").pop() === flavor
              : p.name === flavor,
          );
        } else {
          list = list.filter((p) => p.flavor === flavor);
        }
      }
    }

    const sortProducts = (a: Product, b: Product) => {
      switch (sort) {
        case "price_asc":
          return a.price - b.price || a.name.localeCompare(b.name);
        case "price_desc":
          return b.price - a.price || a.name.localeCompare(b.name);
        case "name":
          return a.name.localeCompare(b.name, "ru");
      }
      if (category === "all" && categoryOrder.length > 0) {
        const idxA = categoryOrder.indexOf(a.category);
        const idxB = categoryOrder.indexOf(b.category);
        const posA = idxA === -1 ? 9999 : idxA;
        const posB = idxB === -1 ? 9999 : idxB;
        if (posA !== posB) return posA - posB;
      }
      return (a.brand || "").localeCompare(b.brand || "") || a.name.localeCompare(b.name);
    };

    const q = query.trim().toLowerCase();
    if (!q) {
      return list
        .filter((p) => (p.stock_quantity ?? Infinity) - (cartQtyByProduct.get(p.id) ?? 0) > 0)
        .sort(sortProducts);
    }
    return list
      .filter((p) => {
        const hay = [p.name, p.brand, p.flavor, p.puffs, p.volume]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return (
          hay.includes(q) && (p.stock_quantity ?? Infinity) - (cartQtyByProduct.get(p.id) ?? 0) > 0
        );
      })
      .sort(sortProducts);
  }, [
    inCategory,
    hasSubfilters,
    brand,
    flavor,
    category,
    query,
    sort,
    cartQtyByProduct,
    categoryOrder,
  ]);

  return (
    <div className="min-h-screen bg-background text-foreground pb-32 sm:pb-24">
      <Header onOpenCart={() => setCartOpen(true)} snowActive={snowActive} />
      {eventThemeActive && (
        <div className="fixed inset-0 pointer-events-none z-[45] overflow-hidden">
          <div className="absolute inset-0 event-ambient event-ambient-winter" />
          {/* Гирлянда на шапке сайта */}
          <EventGarland top={0} />
          {/* Снеговики — большие у краёв */}
          <div className="absolute top-14 left-3 text-3xl sm:text-4xl snowman-float">⛄</div>
          <div className="hidden sm:block absolute top-16 right-4 text-3xl sm:text-4xl snowman-float snowman-tilt">
            ⛄
          </div>
          {/* Мелкие снеговики, плывущие через экран */}
          <div
            className="absolute bottom-24 left-0 text-xl sm:text-2xl snowman-drift"
            style={{ animationDelay: "0s" }}
          >
            ⛄
          </div>
          <div
            className="hidden sm:block absolute bottom-10 left-0 text-2xl sm:text-3xl snowman-drift snowman-drift-reverse"
            style={{ animationDelay: "5s" }}
          >
            ⛄
          </div>
          <div
            className="absolute bottom-1/3 left-0 text-lg sm:text-xl snowman-drift snowman-drift-reverse"
            style={{ animationDelay: "2s" }}
          >
            ⛄
          </div>
          {/* Летающие подарки */}
          <div className="absolute top-1/4 right-0 text-xl sm:text-2xl gift-drift">🎁</div>
          <div
            className="hidden sm:block absolute top-1/2 right-0 text-lg sm:text-xl gift-drift gift-drift-reverse"
            style={{ animationDelay: "3s" }}
          >
            🎁
          </div>
          {/* Снежинки-декор у углов */}
          <div className="hidden sm:block absolute top-32 left-1/3 text-xl snowflake-spin">❄️</div>
          <div
            className="hidden sm:block absolute top-40 right-1/4 text-lg snowflake-spin"
            style={{ animationDelay: "1.5s" }}
          >
            ❄️
          </div>
          <div
            className="absolute top-24 left-10 text-lg snowflake-spin"
            style={{ animationDelay: "3s" }}
          >
            ❄️
          </div>
          <div
            className="absolute top-1/3 right-10 text-xl snowflake-spin"
            style={{ animationDelay: "2s" }}
          >
            ❄️
          </div>
        </div>
      )}
      {eventTimerVisible && <EventCountdown target={eventStart} />}
      {eventThemeActive && (
        <div className="max-w-5xl mx-auto px-4 mt-4">
          <div className="relative rounded-xl border border-sky-500/40 bg-gradient-to-r from-sky-500/10 via-emerald-500/10 to-sky-500/10 px-4 py-3 text-center overflow-hidden">
            <span className="absolute top-0 left-0 text-2xl opacity-30 pointer-events-none select-none">
              🎄
            </span>
            <span className="absolute top-0 right-0 text-2xl opacity-30 pointer-events-none select-none">
              🎄
            </span>
            <div className="font-display text-2xl sm:text-3xl text-sky-200 drop-shadow-[0_0_12px_rgba(120,200,255,0.7)]">
              ⛄ С Новым годом! ⛄
            </div>
          </div>
          <div className="mt-3 flex justify-center">
            <Link
              to="/game"
              className="inline-flex items-center gap-2 rounded-full bg-sky-500 px-5 py-2 font-bold text-black shadow-lg shadow-sky-500/30 transition hover:bg-sky-400"
            >
              🎮 Играть в новогоднюю игру
            </Link>
          </div>
        </div>
      )}
      <NewsCarousel />
      <div id="catalog" className="mt-4 sm:mt-6">
        <h2 className="font-display text-2xl sm:text-3xl text-foreground">
          Каталог<span className="text-primary">.</span>
        </h2>
      </div>

      {/* search */}
      <div className="px-3 sm:px-4 mt-3 sm:mt-4">
        <div className="relative">
          <Search
            className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none"
            strokeWidth={2.5}
          />
          <input
            type="search"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск товара…"
            className="w-full h-10 sm:h-11 pl-9 sm:pl-10 pr-9 sm:pr-10 rounded-xl bg-card border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20 transition-all"
            aria-label="Поиск товара"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-1.5 sm:right-2 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-7 sm:h-7 rounded-md bg-muted grid place-items-center text-muted-foreground hover:text-foreground"
              aria-label="Очистить"
            >
              <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}
        </div>
        {/* sorting */}
        <div className="mt-2 flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground shrink-0">
            Сортировка:
          </span>
          {[
            { id: "default", label: "По умолчанию" },
            { id: "price_asc", label: "Цена ↑" },
            { id: "price_desc", label: "Цена ↓" },
            { id: "name", label: "По названию" },
          ].map((opt) => (
            <button
              key={opt.id}
              onClick={() => setSort(opt.id)}
              className={`shrink-0 px-3 py-1 rounded-full border text-[11px] font-bold transition-colors ${
                sort === opt.id
                  ? "bg-secondary text-secondary-foreground border-secondary"
                  : "bg-card text-muted-foreground border-border hover:border-secondary/60"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* categories */}
      <div className="px-3 sm:px-4 mt-2 sm:mt-3">
        <div className="flex gap-1.5 sm:gap-2 overflow-x-auto pb-1.5 sm:pb-2 -mx-3 sm:-mx-4 px-3 sm:px-4 snap-x">
          {loadingProducts
            ? Array.from({ length: 5 }).map((_, i) => (
                <Skeleton
                  key={i}
                  className="snap-start shrink-0 h-9 sm:h-10 w-24 sm:w-28 rounded-full"
                />
              ))
            : dynamicCategories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => selectCategory(c.id)}
                  className={`snap-start shrink-0 px-4 sm:px-4 py-2 sm:py-2 rounded-full border-2 text-xs sm:text-sm font-bold uppercase tracking-wider transition-all ${
                    category === c.id
                      ? "bg-primary text-primary-foreground border-primary glow-pink"
                      : "bg-card text-foreground border-border hover:border-primary/60"
                  }`}
                >
                  {c.image ? (
                    <img
                      loading="lazy"
                      decoding="async"
                      src={c.image}
                      alt=""
                      className="h-9 w-9 mr-1 inline-block object-contain align-middle drop-shadow-sm bg-white/10 rounded-md p-0.5"
                    />
                  ) : (
                    <span className="mr-1">{c.emoji}</span>
                  )}
                  {c.label}
                </button>
              ))}
        </div>
      </div>

      {/* sub-filters for liquid / consumable */}
      {hasSubfilters && (
        <div className="px-3 sm:px-4 mt-2">
          <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1 sm:mb-1.5">
            Производитель
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-1.5">
            <button
              onClick={() => setBrand("all")}
              className={`text-left px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${brand === "all" ? "bg-secondary text-secondary-foreground border-secondary" : "bg-card text-muted-foreground border-border hover:border-secondary/60"}`}
            >
              Все
            </button>
            {brandOptions.map((opt) => (
              <button
                key={opt}
                onClick={() => {
                  setBrand(opt);
                  setFlavor("all");
                }}
                onMouseEnter={() => setHoveredBrand(opt)}
                onMouseLeave={() => setHoveredBrand(null)}
                className={`text-left px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${brand === opt ? "bg-secondary text-secondary-foreground border-secondary" : "bg-card text-muted-foreground border-border hover:border-secondary/60"}`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* products grid */}
      {/* skeleton-загрузка каталога */}
      {loadingProducts ? (
        <section className="px-3 sm:px-4 mt-3 sm:mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3 md:gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border overflow-hidden">
              <Skeleton className="aspect-[4/5] sm:aspect-[3/4] w-full rounded-none" />
              <div className="p-2 sm:p-3 space-y-1.5">
                <Skeleton className="h-2.5 w-1/3" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
                <div className="flex justify-between items-center pt-1">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-9 w-9 rounded-lg" />
                </div>
              </div>
            </div>
          ))}
        </section>
      ) : filtered.length === 0 ? (
        <div className="px-3 sm:px-4 mt-6 sm:mt-8 text-center">
          <p className="text-sm text-muted-foreground">Ничего не найдено по запросу «{query}»</p>
          <button
            onClick={() => {
              setQuery("");
              setCategory("all");
            }}
            className="mt-4 inline-flex items-center gap-2 bg-primary text-primary-foreground font-black uppercase tracking-widest text-xs px-5 py-2.5 rounded-full glow-soft"
          >
            Сбросить поиск
          </button>
        </div>
      ) : (
        <section className="px-3 sm:px-4 mt-3 sm:mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3 md:gap-4">
          {filtered.map((p) => (
            <ProductCard
              key={p.id}
              product={p}
              onOpen={(product) => {
                recordView(product);
                setSelectedProduct(product);
              }}
            />
          ))}
        </section>
      )}

      {/* Недавно просмотренные */}
      {recentProducts.length > 0 && !loadingProducts && (
        <section className="mt-8">
          <div className="px-3 sm:px-4 flex items-center justify-between">
            <h3 className="font-display text-lg sm:text-xl flex items-center gap-2">
              <Clock3 className="w-4 h-4 text-primary" /> Недавно смотрели
            </h3>
            <button
              onClick={clearRecent}
              className="text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground"
            >
              Очистить
            </button>
          </div>
          <div className="px-3 sm:px-4 mt-2 flex gap-2 overflow-x-auto pb-2 snap-x">
            {recentProducts.map((e) => (
              <button
                key={e.id}
                onClick={() => {
                  recordView(e.product);
                  setSelectedProduct(e.product);
                }}
                className="snap-start shrink-0 w-28 rounded-xl border border-border bg-card p-2 text-left hover:border-primary/60 transition-colors"
              >
                <div className="aspect-square grid place-items-center text-2xl bg-primary/5 rounded-lg overflow-hidden mb-1">
                  {e.product.image ? (
                    <img
                      src={e.product.image}
                      alt={e.product.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span>{e.product.emoji}</span>
                  )}
                </div>
                <div className="text-[10px] font-bold leading-tight line-clamp-2">
                  {e.product.name}
                </div>
                <div className="text-[10px] text-primary font-bold">{e.product.price} BYN</div>
              </button>
            ))}
          </div>
        </section>
      )}

      <Footer />

      <FloatingCartBar onOpen={() => setCartOpen(true)} />

      <MobileNav onOpenCart={() => setCartOpen(true)} />

      {cartOpen && (
        <CartDrawer
          open={cartOpen}
          onClose={() => setCartOpen(false)}
          onCheckout={() => {
            setCartOpen(false);
            setCheckoutOpen(true);
          }}
        />
      )}
      {checkoutOpen && (
        <CheckoutSheet
          onClose={() => setCheckoutOpen(false)}
          meetingTimes={meetingTimes}
          onOrderPlaced={(orderedItems) => {
            const orderedIds = new Set(orderedItems.map((i) => i.product.id));
            setProducts((prev) =>
              prev.map((p) =>
                orderedIds.has(p.id)
                  ? {
                      ...p,
                      stock_quantity: Math.max(
                        0,
                        (p.stock_quantity ?? 0) -
                          (orderedItems.find((i) => i.product.id === p.id)?.qty ?? 0),
                      ),
                    }
                  : p,
              ),
            );
          }}
          onProductsUpdate={setProducts}
          refetchProducts={fetchProductsServer}
        />
      )}

      <FavoritesSheet products={availableProducts} />

      <Dialog
        open={!!selectedProduct}
        onOpenChange={(open) => {
          if (!open) setSelectedProduct(null);
        }}
      >
        <DialogContent className="max-w-sm sm:max-w-md max-h-[85vh] overflow-y-auto p-4 sm:p-5 gap-3">
          <DialogHeader>
            <DialogTitle className="font-display text-lg pr-8">{selectedProduct?.name}</DialogTitle>
          </DialogHeader>
          {selectedProduct && <ProductDetail product={selectedProduct} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Header({ onOpenCart, snowActive }: { onOpenCart: () => void; snowActive?: boolean }) {
  const { count } = useCart();
  return (
    <header className="sticky top-0 z-40 bg-background/85 backdrop-blur-lg border-b border-border">
      <div className="px-3 sm:px-4 py-2 sm:py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="h-8 sm:h-11 flex items-center relative">
            <LoveVapeLogo className="h-7 sm:h-9 w-auto" />
            {snowActive && (
              <span
                className="absolute -top-1 -right-1 text-base animate-bounce"
                aria-hidden="true"
              >
                🎄
              </span>
            )}
          </div>
          <div className="leading-none">
            <div className="font-display text-xl sm:text-2xl tracking-tight">
              <span className="text-primary">Love</span>
              <span className="text-foreground">Vape</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <a
            href="https://t.me/LV6634"
            target="_blank"
            rel="noopener noreferrer"
            className="h-10 sm:h-10 rounded-lg sm:rounded-xl bg-primary text-primary-foreground px-3 sm:px-3 flex items-center gap-1.5 glow-soft active:translate-y-0.5 text-xs sm:text-xs font-bold"
            aria-label="Связь с нами в Telegram"
          >
            <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={2.5} />
            <span>Связь с нами</span>
          </a>
          <button
            onClick={onOpenCart}
            data-cart-icon
            className="relative w-10 h-10 sm:w-10 sm:h-10 rounded-lg sm:rounded-xl bg-primary text-primary-foreground grid place-items-center glow-soft active:translate-y-0.5"
            aria-label="Корзина"
          >
            <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={2.5} />
            {count > 0 && (
              <span className="absolute -top-1.5 -right-1.5 sm:-top-2 sm:-right-2 min-w-4 h-4 sm:min-w-5 sm:h-5 px-0.5 rounded-full bg-secondary text-secondary-foreground text-[9px] sm:text-[10px] font-black grid place-items-center border-2 border-background">
                {count}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

function Hero({ total }: { total: number }) {
  return (
    <section className="px-3 sm:px-4 pt-3 sm:pt-4">
      <div
        className="relative overflow-hidden rounded-2xl sm:rounded-3xl p-4 sm:p-6 pt-5 sm:pt-8 border border-primary/30"
        style={{ backgroundImage: "var(--gradient-hero)" }}
      >
        <div className="absolute inset-0 bg-grid opacity-30 pointer-events-none" />
        <div className="relative">
          <div className="inline-flex items-center gap-1 bg-primary/15 text-primary text-[9px] sm:text-[10px] font-bold uppercase tracking-[0.2em] sm:tracking-[0.25em] px-2 sm:px-3 py-1 sm:py-1.5 rounded-full border border-primary/40 backdrop-blur">
            <Flame className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> new drop
          </div>
          <h1 className="mt-3 sm:mt-4 font-display text-[2.5rem] sm:text-[3.25rem] leading-[0.92] text-foreground">
            LOVE THE
            <br />
            <span className="text-primary text-glow-pink">VAPE.</span>
          </h1>
          <p className="mt-2 sm:mt-3 text-xs sm:text-sm text-muted-foreground max-w-[90%] leading-relaxed">
            Одноразки, POD-системы и жидкости. Встреча по Гродно, оплата на месте.
          </p>
          <a
            href="#catalog"
            className="inline-flex items-center gap-2 mt-4 sm:mt-5 bg-primary text-primary-foreground font-black uppercase tracking-widest text-[10px] sm:text-xs px-4 sm:px-6 py-2 sm:py-3 rounded-full glow-soft active:translate-y-0.5"
          >
            <Heart className="w-3 h-3 sm:w-4 sm:h-4 fill-current" /> к каталогу
          </a>
        </div>
      </div>
      <div id="catalog" className="mt-4 sm:mt-6 flex items-baseline justify-between">
        <h2 className="font-display text-2xl sm:text-3xl text-foreground">
          Каталог<span className="text-primary">.</span>
        </h2>
      </div>
    </section>
  );
}

function MobileNav({ onOpenCart }: { onOpenCart: () => void }) {
  const { count } = useCart();
  const { favorites } = useFavorites();
  return (
    <nav className="mobile-nav sm:hidden" aria-label="Навигация">
      <a href="#catalog" className="mn-active">
        <Home className="w-5 h-5" />
        <span>Каталог</span>
      </a>
      <a
        href="#catalog"
        onClick={() => document.dispatchEvent(new CustomEvent("lv-open-favorites"))}
        aria-label="Избранное"
      >
        <span className="relative">
          <Heart className="w-5 h-5" />
          {favorites.length > 0 && (
            <span className="absolute -top-1 -right-1.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-primary text-primary-foreground text-[8px] font-black grid place-items-center">
              {favorites.length}
            </span>
          )}
        </span>
        <span>Избранное</span>
      </a>
      <button onClick={onOpenCart} aria-label="Корзина">
        <span className="relative">
          <ShoppingBag className="w-5 h-5" />
          {count > 0 && (
            <span className="absolute -top-1 -right-1.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-primary text-primary-foreground text-[8px] font-black grid place-items-center">
              {count}
            </span>
          )}
        </span>
        <span>Корзина</span>
      </button>
    </nav>
  );
}

function flyToCart(source: HTMLElement | null) {
  if (!source) return;
  const target = document.querySelector("[data-cart-icon]") as HTMLElement | null;
  if (!target) return;
  const img = source.querySelector("img") as HTMLImageElement | null;
  const srcRect = (img ?? source).getBoundingClientRect();
  const dstRect = target.getBoundingClientRect();
  const node = document.createElement("img");
  node.src = img?.src ?? "";
  node.alt = "";
  node.style.position = "fixed";
  node.style.left = `${srcRect.left}px`;
  node.style.top = `${srcRect.top}px`;
  node.style.width = `${srcRect.width}px`;
  node.style.height = `${srcRect.height}px`;
  node.style.objectFit = "contain";
  node.style.borderRadius = "8px";
  node.style.zIndex = "9999";
  node.style.pointerEvents = "none";
  node.style.transition = "transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.7s ease";
  node.style.transform = "translate(0,0) scale(1)";
  node.style.opacity = "1";
  document.body.appendChild(node);
  const dx = dstRect.left + dstRect.width / 2 - (srcRect.left + srcRect.width / 2);
  const dy = dstRect.top + dstRect.height / 2 - (srcRect.top + srcRect.height / 2);
  requestAnimationFrame(() => {
    node.style.transform = `translate(${dx}px, ${dy}px) scale(0.15)`;
    node.style.opacity = "0.4";
  });
  setTimeout(() => node.remove(), 750);
}

function ProductCard({ product, onOpen }: { product: Product; onOpen: (p: Product) => void }) {
  const { add, items } = useCart();
  const [broken, setBroken] = useState(false);
  // При быстрой прокрутке/большом количестве карточек хостинг картинок может
  // отдать временную ошибку — не считаем картинку битой с первой попытки,
  // пробуем перезагрузить её ещё раз.
  const [retryKey, setRetryKey] = useState(0);
  useEffect(() => {
    setBroken(false);
    setRetryKey(0);
  }, [product.id, product.image]);
  const cartQty = items.find((i) => i.product.id === product.id)?.qty ?? 0;
  const remainingStock = (product.stock_quantity ?? Infinity) - cartQty;
  const isOutOfStock = remainingStock <= 0;
  const { isFavorite, toggleFavorite } = useFavorites();
  const fav = isFavorite(product.id);
  const [tilt, setTilt] = useState({ x: 0, y: 0, active: false });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const onTiltMove = (e: any) => {
    if (window.matchMedia("(hover: none)").matches) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({ x: (0.5 - py) * 12, y: (px - 0.5) * 12, active: true });
  };
  const onTiltLeave = () => setTilt({ x: 0, y: 0, active: false });
  return (
    <div
      className="product-card relative rounded-xl border border-border overflow-hidden flex flex-col"
      style={{
        backgroundImage: "var(--gradient-card)",
        transform: tilt.active
          ? `perspective(900px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg) translateY(-4px)`
          : undefined,
        boxShadow: tilt.active ? "0 18px 40px -14px oklch(0.66 0.27 355 / 0.55)" : undefined,
        transition: "transform 0.12s ease, box-shadow 0.22s ease, border-color 0.22s ease",
      }}
      onMouseMove={onTiltMove}
      onMouseLeave={onTiltLeave}
    >
      <div className="aspect-[4/5] sm:aspect-[3/4] grid place-items-center text-4xl sm:text-5xl bg-primary/5 border-b border-border/60 relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-30"
          style={{
            background: "radial-gradient(circle at 50% 50%, var(--primary) 0%, transparent 60%)",
          }}
        />
        {/* избранное */}
        <div className="absolute top-1.5 left-1.5 z-10 flex flex-col gap-1">
          <button
            onClick={() => {
              const added = toggleFavorite(product.id);
              if (!added && !fav) toast.warning("В избранном максимум товаров");
            }}
            className={`fav-btn ${fav ? "fav-active" : ""} w-7 h-7 rounded-lg grid place-items-center ${fav ? "bg-primary text-primary-foreground" : "bg-background/80 text-muted-foreground hover:text-primary"}`}
            aria-label={fav ? "Убрать из избранного" : "В избранное"}
            title="В избранное"
          >
            <Heart className={`w-3.5 h-3.5 ${fav ? "fill-current" : ""}`} />
          </button>
        </div>
        <button
          onClick={() => onOpen(product)}
          className="relative w-full h-full flex items-center justify-center cursor-pointer"
          aria-label={`Подробнее о ${product.name}`}
        >
          {product.image && !broken ? (
            <img
              key={retryKey}
              src={product.image}
              alt={product.name}
              loading="lazy"
              decoding="async"
              className="product-card-img relative w-full h-full object-contain p-1.5 sm:p-2.5"
              onError={() => {
                if (retryKey === 0) {
                  // первая ошибка — пробуем ещё раз через мгновение
                  setTimeout(() => setRetryKey(1), 400);
                } else {
                  setBroken(true);
                }
              }}
            />
          ) : (
            <span className="drop-shadow-lg">{product.emoji}</span>
          )}
        </button>
      </div>
      <div className="p-2 sm:p-3 flex-1 flex flex-col">
        <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
          {product.brand}
        </div>
        <div className="mt-0.5 font-bold text-xs sm:text-sm leading-tight text-foreground min-h-[1.5rem] sm:min-h-[2rem] break-words">
          {product.name}
        </div>
        {product.flavor && (
          <div className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 line-clamp-2 min-h-[1.25rem] sm:min-h-[1.5rem] flex items-center">
            {product.flavor}
          </div>
        )}
        {product.subcategory && (
          <div className="text-[10px] sm:text-xs text-muted-foreground mt-0.5 line-clamp-2 min-h-[1.25rem] sm:min-h-[1.5rem] flex items-center">
            {product.subcategory}
          </div>
        )}
        {product.puffs && (
          <div className="text-[9px] sm:text-[10px] text-primary mt-0.5">{product.puffs}</div>
        )}
        {product.volume && (
          <div className="text-[9px] sm:text-[10px] text-primary mt-0.5">{product.volume}</div>
        )}
        <div className="mt-1.5 sm:mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <div>
            {product.discount_percent != null && (
              <div className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-primary leading-none mb-1">
                −{product.discount_percent}%
              </div>
            )}
            <div className="font-display text-lg sm:text-xl flex items-baseline gap-1.5 leading-none">
              {product.old_price != null && (
                <span className="text-xs sm:text-sm text-muted-foreground line-through">
                  {product.old_price}
                </span>
              )}
              <span className={product.old_price != null ? "text-primary" : undefined}>
                {product.price}
              </span>
              <span className="text-[10px] sm:text-xs text-muted-foreground">BYN</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isOutOfStock && (
              <span className="text-[9px] sm:text-[10px] text-red-500 font-bold uppercase tracking-wider">
                Нет в наличии
              </span>
            )}
            <button
              onClick={() => onOpen(product)}
              className="w-9 h-9 rounded-lg grid place-items-center bg-muted text-foreground border border-border hover:border-primary/60 hover:text-primary active:translate-y-0.5 transition-colors"
              aria-label={`Описание: ${product.name}`}
              title="Описание"
            >
              <ClipboardList className="w-4 h-4 sm:w-4 sm:h-4" />
            </button>
            {!isOutOfStock && (
              <button
                onClick={(e) => {
                  const added = add(product);
                  flyToCart(e.currentTarget.closest(".product-card") as HTMLElement);
                  if (added) {
                    toast.success(
                      `${product.name}${product.flavor ? ` (${product.flavor})` : ""} в корзине`,
                    );
                  } else {
                    toast.warning("Максимум 3 шт. одного товара");
                  }
                }}
                disabled={isOutOfStock}
                className="w-9 h-9 sm:w-9 sm:h-9 rounded-lg grid place-items-center bg-primary text-primary-foreground glow-soft active:translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
                aria-label="Добавить"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" strokeWidth={3} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FloatingCartBar({ onOpen }: { onOpen: () => void }) {
  const { count, total } = useCart();
  if (count === 0) return null;
  return (
    // На мобильных кнопку заменяет нижняя панель MobileNav, показываем только на десктопе
    <div className="hidden sm:block fixed bottom-4 left-4 right-4 z-30">
      <button
        onClick={onOpen}
        className="w-full bg-primary text-primary-foreground rounded-xl sm:rounded-2xl py-2.5 sm:py-3.5 px-4 sm:px-5 flex items-center justify-between font-black uppercase tracking-widest text-xs sm:text-sm glow-pink"
      >
        <span className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={3} />
          {count} шт.
        </span>
        <span>{total.toFixed(2)} BYN →</span>
      </button>
    </div>
  );
}

function ProductDetail({ product }: { product: Product }) {
  const { add, items } = useCart();
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [product.id, product.image]);
  const cartQty = items.find((i) => i.product.id === product.id)?.qty ?? 0;
  const remainingStock = (product.stock_quantity ?? Infinity) - cartQty;
  const isOutOfStock = remainingStock <= 0;
  return (
    <div className="space-y-2 sm:space-y-3">
      <div className="aspect-[4/3] sm:aspect-[3/4] grid place-items-center text-4xl sm:text-5xl bg-primary/5 rounded-lg overflow-hidden">
        {product.image && !broken ? (
          <img
            loading="lazy"
            decoding="async"
            src={product.image}
            alt={product.name}
            className="w-full h-full object-contain p-1.5 sm:p-2"
            onError={() => setBroken(true)}
          />
        ) : (
          <span>{product.emoji}</span>
        )}
      </div>
      <div className="space-y-1 sm:space-y-1.5">
        <div className="text-xs sm:text-sm text-muted-foreground">
          <span className="font-bold text-foreground">{product.brand}</span>
          {product.flavor && <span> · {product.flavor}</span>}
          {product.subcategory && <span> · {product.subcategory}</span>}
        </div>
        {product.puffs && <div className="text-xs sm:text-sm text-primary">{product.puffs}</div>}
        {product.volume && <div className="text-xs sm:text-sm text-primary">{product.volume}</div>}
        {product.discount_percent != null && (
          <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-primary">
            Скидка {product.discount_percent}%
          </div>
        )}
        <div className="font-display text-lg sm:text-xl flex items-baseline flex-wrap gap-x-2">
          {product.old_price != null && (
            <span className="text-sm text-muted-foreground line-through">
              {product.old_price} <span className="text-xs">BYN</span>
            </span>
          )}
          <span className={product.old_price != null ? "text-primary" : undefined}>
            {product.price} <span className="text-xs sm:text-sm text-muted-foreground">BYN</span>
          </span>
        </div>
        {product.description && (
          <div className="text-xs sm:text-sm text-foreground whitespace-pre-line border-t border-border pt-1.5 sm:pt-2 mt-1.5 sm:mt-2">
            {product.description}
          </div>
        )}
        {isOutOfStock ? (
          <div className="mt-2 sm:mt-3 text-center">
            <span className="text-red-500 font-bold text-xs sm:text-sm uppercase tracking-wider">
              Нет в наличии — ждите пополнения
            </span>
          </div>
        ) : (
          <button
            onClick={(e) => {
              const added = add(product);
              flyToCart(e.currentTarget.parentElement?.parentElement as HTMLElement);
              if (added) {
                toast.success(`${product.name} в корзине`);
              } else {
                toast.warning("Максимум 3 шт. одного товара");
              }
            }}
            disabled={isOutOfStock}
            className="mt-2 sm:mt-3 w-full bg-primary text-primary-foreground font-black uppercase tracking-widest py-2 sm:py-2.5 rounded-xl glow-soft text-xs sm:text-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            В корзину
          </button>
        )}
      </div>
    </div>
  );
}

function CartDrawer({
  open,
  onClose,
  onCheckout,
}: {
  open: boolean;
  onClose: () => void;
  onCheckout: () => void;
}) {
  const { items, setQty, remove, total, clear } = useCart();
  const [brokenMap, setBrokenMap] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setBrokenMap({});
  }, [items]);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        className="max-h-[85vh] flex flex-col rounded-t-2xl sm:rounded-t-3xl border-t-2 border-primary"
      >
        <SheetHeader className="p-3 sm:p-4 border-b border-border">
          <SheetTitle className="font-display text-xl sm:text-2xl truncate">
            Твоя корзина
          </SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 sm:space-y-3">
          {items.length === 0 && (
            <p className="text-center text-muted-foreground py-8 sm:py-10 text-sm">
              Пусто. Закинь что-нибудь 💨
            </p>
          )}
          {items.map((i) => (
            <div
              key={i.product.id}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2 sm:gap-3 items-center bg-background rounded-lg sm:rounded-xl p-1.5 sm:p-2 border border-border"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-md sm:rounded-lg bg-muted grid place-items-center text-xl sm:text-2xl shrink-0 overflow-hidden">
                {i.product.image && !brokenMap[i.product.id] ? (
                  <img
                    loading="lazy"
                    decoding="async"
                    src={i.product.image}
                    alt={i.product.name}
                    className="w-full h-full object-contain"
                    onError={() => setBrokenMap((m) => ({ ...m, [i.product.id]: true }))}
                  />
                ) : (
                  <span>{i.product.emoji}</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold leading-tight break-words">
                  {i.product.name}
                </div>
                <div className="text-[10px] sm:text-xs text-muted-foreground leading-tight break-words">
                  {i.product.brand}
                </div>
                {i.product.flavor && (
                  <div className="text-[10px] sm:text-xs text-muted-foreground leading-tight break-words">
                    {i.product.flavor}
                  </div>
                )}
                <div className="text-[10px] sm:text-xs text-muted-foreground leading-tight">
                  {i.product.price} BYN
                </div>
              </div>
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <button
                  onClick={() => setQty(i.product.id, i.qty - 1)}
                  className="w-7 h-7 sm:w-7 sm:h-7 rounded grid place-items-center bg-muted"
                  aria-label="Уменьшить количество"
                >
                  <Minus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                </button>
                <span className="w-5 sm:w-6 text-center font-bold text-xs sm:text-sm">{i.qty}</span>
                <button
                  onClick={() => setQty(i.product.id, i.qty + 1)}
                  className="w-7 h-7 sm:w-7 sm:h-7 rounded bg-primary text-primary-foreground grid place-items-center"
                  aria-label="Увеличить количество"
                >
                  <Plus className="w-2.5 h-2.5 sm:w-3 sm:h-3" strokeWidth={3} />
                </button>
                <button
                  onClick={() => remove(i.product.id)}
                  className="ml-0.5 sm:ml-1 w-7 h-7 sm:w-7 sm:h-7 rounded bg-destructive/20 text-destructive grid place-items-center"
                  aria-label="Удалить из корзины"
                >
                  <Trash2 className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
        {items.length > 0 && (
          <div className="p-3 sm:p-4 border-t border-border space-y-2 sm:space-y-3">
            <div className="flex justify-between font-display text-xl sm:text-2xl">
              <span>Итого</span>
              <span className="text-primary text-glow-pink">{total.toFixed(2)} BYN</span>
            </div>
            <button
              onClick={onCheckout}
              className="w-full bg-primary text-primary-foreground font-black uppercase tracking-widest py-2.5 sm:py-3 rounded-xl glow-pink text-sm sm:text-base"
            >
              Оформить заказ
            </button>
            <button
              onClick={clear}
              className="w-full text-[10px] sm:text-xs text-muted-foreground underline"
            >
              Очистить корзину
            </button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function CheckoutSheet({
  onClose,
  meetingTimes,
  onOrderPlaced,
  onProductsUpdate,
  refetchProducts,
}: {
  onClose: () => void;
  meetingTimes: string[];
  onOrderPlaced?: (items: CartItem[]) => void;
  onProductsUpdate?: (products: Product[]) => void;
  refetchProducts?: () => Promise<Product[]>;
}) {
  const { items, total, clear } = useCart();
  const submit = useServerFn(createOrder);
  const [telegram, setTelegram] = useState("");
  const [change, setChange] = useState("");
  const [meetingTime, setMeetingTime] = useState<string>(meetingTimes[0] || "");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<null | { id: string; warning?: string }>(null);
  // Ключ идемпотентности: генерируется один раз на оформление заказа — повторный
  // сабмит того же заказа не создаст дубликат на сервере.
  const idempotencyKeyRef = useRef<string>(
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    if (!telegram.trim()) {
      toast.error("Укажи юзернейм Telegram");
      return;
    }
    if (items.length === 0) return;
    const tg = telegram.trim().replace(/^@+/, "");
    if (tg.length < 3) {
      toast.error("Юзернейм слишком короткий");
      return;
    }
    const currentItems = [...items];
    setLoading(true);
    try {
      const noteParts = [`Сдача: ${change.trim() ? change.trim() : "не нужна"}`];
      const res = await submit({
        data: {
          customer_name: `@${tg}`,
          customer_phone: "Telegram",
          customer_address: meetingTime,
          customer_note: noteParts.join(" · "),
          items: currentItems.map((i) => ({
            id: i.product.id,
            name: i.product.name,
            price: i.product.price,
            qty: i.qty,
            flavor: i.product.flavor || null,
          })),
          total_amount: total,
          idempotency_key: idempotencyKeyRef.current,
          origin: typeof window !== "undefined" ? window.location.origin : undefined,
        },
      });
      const orderRes = res as {
        error?: string;
        id?: string;
        warning?: string;
      };
      if (orderRes?.error) {
        toast.error(orderRes.error);
        return;
      }
      setDone({
        id: String(orderRes?.id ?? ""),
        warning: typeof orderRes?.warning === "string" ? orderRes.warning : undefined,
      });
      clear();
      invalidateProductsCache();
      onOrderPlaced?.(currentItems);
      (refetchProducts ? refetchProducts() : Promise.resolve([]))
        .then((data) => {
          onProductsUpdate?.(data);
        })
        .catch((err) => {
          console.error("[shop] refetch products failed", err);
          toast.error("Не удалось обновить каталог. Обновите страницу.");
        });
    } catch (err) {
      console.error(err);
      toast.error("Не удалось отправить заказ. Попробуй ещё раз.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex flex-col">
      <div className="mt-auto bg-card rounded-t-3xl border-t-2 border-secondary max-h-[92vh] flex flex-col">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 border-b border-border">
          <h3 className="font-display text-2xl truncate">
            {done ? (done.warning ? "Заказ сохранён" : "Заказ принят") : "Оформление"}
          </h3>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-muted grid place-items-center shrink-0"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {done ? (
          <div className="p-6 text-center flex-1 overflow-y-auto">
            <CheckCircle2 className="w-16 h-16 text-primary mx-auto" strokeWidth={2.5} />
            <h4 className="font-display text-3xl mt-3 text-glow-pink text-primary">Готово!</h4>
            <p className="mt-2 text-sm text-muted-foreground">
              Номер заказа <span className="font-mono text-foreground">#{done.id.slice(0, 8)}</span>
              {done.warning
                ? ` — ${done.warning}`
                : ". Скоро мы напишем вам в Telegram. Если ответа не будет в течение часа, свяжитесь с нами — контакты указаны в шапке сайта."}
            </p>
            <button
              onClick={onClose}
              className="mt-6 bg-primary text-primary-foreground font-black uppercase tracking-widest px-6 py-3 rounded-xl glow-soft"
            >
              Закрыть
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 space-y-3 overflow-y-auto">
            <Field
              label="Юзернейм Telegram"
              value={telegram}
              onChange={setTelegram}
              placeholder="@username"
              id="telegram"
              name="telegram"
            />
            <Field
              label="Нужна ли сдача?"
              value={change}
              onChange={setChange}
              placeholder="Например: сдача с 50, адрес в случае доставки"
              textarea
              id="change"
              name="change"
            />

            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                Время встречи
              </span>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {meetingTimes.map((t) => {
                  const active = meetingTime === t;
                  return (
                    <button
                      type="button"
                      key={t}
                      onClick={() => setMeetingTime(t)}
                      className={`text-left text-xs font-semibold px-3 py-2.5 rounded-xl border transition-all ${
                        active
                          ? "bg-primary text-primary-foreground border-primary glow-pink"
                          : "bg-background text-foreground border-border hover:border-primary/60"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </label>

            <div className="bg-background rounded-xl p-3 border border-border">
              <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
                Заказ
              </div>
              {items.map((i) => (
                <div key={i.product.id} className="flex justify-between gap-2 text-sm py-0.5">
                  <span className="min-w-0 break-words mr-2">
                    {i.product.brand} — {i.product.name}
                    {i.product.flavor ? `, ${i.product.flavor}` : ""} × {i.qty}
                  </span>
                  <span className="font-bold shrink-0">{(i.product.price * i.qty).toFixed(2)}</span>
                </div>
              ))}
              <div className="mt-2 pt-2 border-t border-border flex justify-between font-display text-xl">
                <span>Итого</span>
                <span className="text-primary">{total.toFixed(2)} BYN</span>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-primary-foreground font-black uppercase tracking-widest py-3 rounded-xl glow-pink disabled:opacity-60"
            >
              {loading ? "Отправляем..." : "Подтвердить заказ"}
            </button>
            <p className="text-[10px] text-center text-muted-foreground">
              Нажимая кнопку, вы подтверждаете возраст 18+ и согласие на обработку данных.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

function FavoritesSheet({ products }: { products: Product[] }) {
  const [open, setOpen] = useState(false);
  const { favorites, toggleFavorite } = useFavorites();
  const { add } = useCart();
  useEffect(() => {
    const handler = () => setOpen(true);
    document.addEventListener("lv-open-favorites", handler);
    return () => document.removeEventListener("lv-open-favorites", handler);
  }, []);
  const toggleFav = useCallback((id: string) => () => toggleFavorite(id), [toggleFavorite]);
  const addToCart = useCallback(
    (p: Product) => {
      const added = add(p);
      if (added) toast.success(`${p.name} в корзине`);
      else toast.warning("Максимум 3 шт. одного товара");
    },
    [add],
  );
  // Стабильный список: не пересоздаётся при open/close, чтобы не лагала анимация закрытия
  const list = useMemo(
    () => products.filter((p) => favorites.includes(p.id)),
    [products, favorites],
  );
  const favRows = useMemo(
    () =>
      list.map((p) => (
        <div
          key={p.id}
          className="flex items-center gap-3 bg-background rounded-xl p-2 border border-border"
        >
          <div className="w-12 h-12 rounded-lg bg-muted grid place-items-center text-2xl shrink-0 overflow-hidden">
            {p.image ? (
              <img
                src={p.image}
                alt={p.name}
                loading="lazy"
                decoding="async"
                className="w-full h-full object-contain"
              />
            ) : (
              <span>{p.emoji}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold leading-tight break-words">{p.name}</div>
            <div className="text-xs text-primary font-bold">{p.price} BYN</div>
          </div>
          <button
            onClick={() => addToCart(p)}
            className="w-9 h-9 rounded-lg bg-primary text-primary-foreground grid place-items-center"
            aria-label="В корзину"
          >
            <Plus className="w-4 h-4" strokeWidth={3} />
          </button>
          <button
            onClick={toggleFav(p.id)}
            className="w-9 h-9 rounded-lg bg-muted text-muted-foreground grid place-items-center"
            aria-label="Убрать из избранного"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )),
    [list, addToCart, toggleFav],
  );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="bottom"
        className="max-h-[85vh] flex flex-col rounded-t-2xl border-t-2 border-primary data-[state=closed]:duration-150 transform-gpu will-change-transform"
        style={{ contain: "paint" }}
      >
        <SheetHeader className="p-3 sm:p-4 border-b border-border">
          <SheetTitle className="font-display text-xl flex items-center gap-2">
            <Heart className="w-5 h-5 text-primary fill-current" /> Избранное
          </SheetTitle>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {list.length === 0 ? (
            <p className="text-center text-muted-foreground py-10 text-sm">
              Пока пусто. Жми ♥ на карточке товара 💜
            </p>
          ) : (
            favRows
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  textarea,
  id,
  name,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  textarea?: boolean;
  id?: string;
  name?: string;
}) {
  const base =
    "w-full bg-background border-2 border-border rounded-xl px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none";
  return (
    <label className="block">
      <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      {textarea ? (
        <textarea
          id={id}
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={2}
          className={base + " mt-1 resize-none"}
        />
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={base + " mt-1"}
        />
      )}
    </label>
  );
}

function Footer() {
  return (
    <footer className="mt-10 px-4 pb-4">
      <div className="relative rounded-2xl border border-border bg-card p-5 text-center overflow-visible">
        {/* качающаяся лампочка-персонаж свисает сверху над фразой LoveVape */}
        <div className="flex justify-center -mt-2 mb-1">
          <HangingBulbContact />
        </div>
        <div className="font-display text-3xl tracking-tight">
          <span className="text-primary">Love</span>
          <span className="text-foreground">Vape</span>
        </div>
      </div>
    </footer>
  );
}
// Новогодняя гирлянда: лампочки-кружочки под шапкой сайта
export function EventGarland({ top = 0 }: { top?: number }) {
  const bulbs = [
    "#ff3b3b",
    "#ffd60a",
    "#32d74b",
    "#0a84ff",
    "#ff9f0a",
    "#ff375f",
    "#bf5af2",
    "#32d74b",
    "#ffd60a",
    "#0a84ff",
    "#ff9f0a",
    "#ff3b3b",
    "#bf5af2",
    "#32d74b",
    "#0a84ff",
  ];
  return (
    <div className="event-garland" style={{ top }} aria-hidden="true">
      <div className="event-garland-wire" />
      {bulbs.map((color, i) => (
        <span
          key={i}
          className="event-garland-bulb"
          style={{
            left: `${(i / (bulbs.length - 1)) * 100}%`,
            top: `${Math.sin((i / (bulbs.length - 1)) * Math.PI) * 14 + 6}px`,
            background: color,
            boxShadow: `0 0 8px 2px ${color}`,
            animationDelay: `${(i % 5) * 0.35}s`,
          }}
        />
      ))}
    </div>
  );
}

export function EventCountdown({ target }: { target: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const diff = Math.max(0, target - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  return (
    <div className="max-w-5xl mx-auto px-4 mt-4">
      <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-center">
        <div className="text-sm uppercase tracking-widest text-sky-300 font-bold">
          До начала новогоднего ивента
        </div>
        <div className="font-display text-2xl text-sky-200 mt-1">
          {days}д {hours}ч {mins}м {secs}с
        </div>
      </div>
    </div>
  );
}
