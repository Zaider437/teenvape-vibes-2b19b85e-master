import { buildDescription, formatImageUrl } from "./product-helpers";
import { z } from "zod";

export type Product = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: "device" | "disposable" | "liquid" | "consumable" | "snus" | string;
  price: number;
  flavor?: string | null;
  subcategory?: string | null;
  puffs?: string | null;
  volume?: string | null;
  emoji: string;
  color: "lime" | "pink" | "cyan" | string;
  image?: string | null;
  is_active: boolean;
  sort_order: number;
  stock_quantity?: number;
  description?: string | null;
  manufacturer_id?: string | null;
   old_price?: number | null;
   discount_percent?: number | null;
};

const ICE_ZOMBIE_FLAVOR_IMAGES: Record<string, string> = {
  "алоэ с виноградом": "/assets/images/ice-zombie/aloe-grape.png",
  "ананас ежевика": "/assets/images/ice-zombie/pineapple-blackberry.png",
  "виноградный холлс": "/assets/images/ice-zombie/grape-halls.png",
  "вишневый холлс": "/assets/images/ice-zombie/cherry-halls.png",
  "ежевичный холлс": "/assets/images/ice-zombie/blackberry-halls.png",
  "киви маракуйя гуава": "/assets/images/ice-zombie/kiwi-passionfruit-guava.png",
  "клубника ежевика": "/assets/images/ice-zombie/strawberry-blackberry.png",
  "ледяная клубника киви": "/assets/images/ice-zombie/icy-strawberry-kiwi.png",
  "малина гранат": "/assets/images/ice-zombie/raspberry-pomegranate.png",
  "малина яблоко": "/assets/images/ice-zombie/raspberry-apple.png",
  "яблоко малина": "/assets/images/ice-zombie/raspberry-apple.png",
  "малиновый холлс": "/assets/images/ice-zombie/raspberry-halls.png",
  "персик абрикос": "/assets/images/ice-zombie/peach-apricot.png",
  "розовый лимонад со льдом": "/assets/images/ice-zombie/pink-lemonade-ice.png",
  "фрутелла малина лайм": "/assets/images/ice-zombie/frutella-raspberry-lime.png",
  "ягодные леденцы лед": "/assets/images/ice-zombie/berry-candy-ice.png",
  "черника малина": "/assets/images/ice-zombie/blueberry-raspberry.png",
  "яблоко виноград": "/assets/images/ice-zombie/apple-grape.png",
};

const ZOMBIE_SWEET_FLAVOR_IMAGES: Record<string, string> = {
  "ананас лайм земляника": "/assets/images/zombie-sweet/ananas-lime-zemlyanika.png",
  "ананас лайм клубника": "/assets/images/zombie-sweet/ananas-lime-zemlyanika.png",
  "апельсин клубника": "/assets/images/zombie-sweet/apelsin-klubnika.png",
  "клубничный мохито": "/assets/images/zombie-sweet/klubnichny-mohito.png",
  "клубничный мохито свит": "/assets/images/zombie-sweet/klubnichny-mohito.png",
  "клубничный мохито zombie": "/assets/images/zombie-sweet/klubnichny-mohito.png",
  "клубничный мохито свит zombie": "/assets/images/zombie-sweet/klubnichny-mohito.png",
  "ледяная малина": "/assets/images/zombie-sweet/ledyanaya-malina.png",
  "ледяной виноград": "/assets/images/zombie-sweet/ledyanoy-vinograd.png",
  "манго киви": "/assets/images/zombie-sweet/mango-kivi.png",
  "мандарин персик": "/assets/images/zombie-sweet/mandarin-persik.png",
  "морозная вишня": "/assets/images/zombie-sweet/moroznaya-vishnya.png",
  "персик киви": "/assets/images/zombie-sweet/persik-kivi.png",
  "персик манго": "/assets/images/zombie-sweet/persik-mango.png",
  "сладкая мятная жвачка": "/assets/images/zombie-sweet/sladkaya-myatnaya-zhvachka.png",
  "фанта с голубой малиной": "/assets/images/zombie-sweet/fanta-golubaya-malina.png",
  "фанта голубая малина": "/assets/images/zombie-sweet/fanta-golubaya-malina.png",
  "фруктовый чупа чупс": "/assets/images/zombie-sweet/fruktovy-chupa-chups.png",
  "экзотические фрукты": "/assets/images/zombie-sweet/ekzoticheskie-frukty.png",
};

export function getZombieSweetFlavorImage(
  product: Pick<Product, "brand" | "name" | "flavor" | "volume"> & { category?: string },
): string | null {
  const descriptor = `${product.brand} ${product.name} ${product.flavor ?? ""} ${product.volume ?? ""}`;
  if (product.category && product.category !== "liquid") return null;
  const isZombie = /zombie|зомби/i.test(descriptor);
  // ICE Zombie products in the database are branded "Зомби Ice Premium".
  const isIceZombie = isZombie && /ice|айс/i.test(descriptor);
  const isSweetZombie = isZombie && /sweet|свит/i.test(descriptor);
  if (!isIceZombie && !isSweetZombie) return null;

  const normalize = (value: string | null | undefined) =>
    value
      ?.toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const candidates = [
    normalize(product.name),
    normalize(product.flavor),
    normalize(`${product.name} ${product.flavor ?? ""}`),
    normalize(`${product.flavor ?? ""} ${product.name}`),
  ].filter((value): value is string => !!value);

  for (const candidate of candidates) {
    const flavor = candidate
      .replace(/\b(?:sweet\s+zombie|zombie\s+sweet)\b/g, " ")
      .replace(/\b(?:зомби\s+свит|свит\s+зомби)\b/g, " ")
      .replace(/\b(?:ice\s+zombie|zombie\s+ice)\b/g, " ")
      .replace(/\b(?:зомби\s+айс|айс\s+зомби)\b/g, " ")
      .replace(/\b(?:50|60)\s*(?:mg|мг)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const taste = flavor
      .replace(/\b(?:sweet|zombie|ice|свит|айс)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (isIceZombie) {
      const image = ICE_ZOMBIE_FLAVOR_IMAGES[flavor] ?? ICE_ZOMBIE_FLAVOR_IMAGES[taste];
      if (image) return image;
      continue;
    }
    const image = ZOMBIE_SWEET_FLAVOR_IMAGES[flavor] ?? ZOMBIE_SWEET_FLAVOR_IMAGES[taste];
    if (image) return image;
  }

  return null;
}

export const PRODUCTS: Product[] = [
  {
    id: "d1",
    slug: "d1",
    name: "Elf Bar BC5000",
    brand: "Elf Bar",
    category: "disposable",
    price: 22,
    flavor: "Голубика Лёд",
    puffs: "5000 затяжек",
    emoji: "💨",
    color: "cyan",
    is_active: true,
    sort_order: 10,
    description: "",
  },
  {
    id: "d2",
    slug: "d2",
    name: "Lost Mary OS5000",
    brand: "Lost Mary",
    category: "disposable",
    price: 24,
    flavor: "Клубника Киви",
    puffs: "5000 затяжек",
    emoji: "🍓",
    color: "pink",
    is_active: true,
    sort_order: 20,
    description: "",
  },
  {
    id: "d3",
    slug: "d3",
    name: "HQD Cuvie Plus",
    brand: "HQD",
    category: "disposable",
    price: 15,
    flavor: "Манго Айс",
    puffs: "1200 затяжек",
    emoji: "🥭",
    color: "lime",
    is_active: true,
    sort_order: 30,
    description: "",
  },
  {
    id: "d4",
    slug: "d4",
    name: "Waka SoPro 10000",
    brand: "Waka",
    category: "disposable",
    price: 32,
    flavor: "Арбуз Мята",
    puffs: "10000 затяжек",
    emoji: "🍉",
    color: "lime",
    is_active: true,
    sort_order: 40,
    description: "",
  },
  {
    id: "v1-pink",
    slug: "v1-pink",
    name: "Vaporesso XROS Pro 2 — Pink",
    brand: "Vaporesso",
    category: "device",
    price: 90,
    flavor: "Pink",
    emoji: "⚡",
    color: "pink",
    image: "xp2-pink.jpg",
    is_active: true,
    sort_order: 110,
    description: "",
  },
  {
    id: "v1-green",
    slug: "v1-green",
    name: "Vaporesso XROS Pro 2 — Green",
    brand: "Vaporesso",
    category: "device",
    price: 90,
    flavor: "Green",
    emoji: "⚡",
    color: "lime",
    image: "xp2-green.jpg",
    is_active: true,
    sort_order: 111,
    description: "",
  },
  {
    id: "v1-lilac",
    slug: "v1-lilac",
    name: "Vaporesso XROS Pro 2 — Lilac",
    brand: "Vaporesso",
    category: "device",
    price: 90,
    flavor: "Lilac",
    emoji: "⚡",
    color: "pink",
    image: "xp2-lilac.jpg",
    is_active: true,
    sort_order: 112,
    description: "",
  },
  {
    id: "v2",
    slug: "v2",
    name: "SMOK Novo 4",
    brand: "SMOK",
    category: "device",
    price: 48,
    emoji: "🔥",
    color: "pink",
    is_active: true,
    sort_order: 120,
    description: "",
  },
  {
    id: "v3",
    slug: "v3",
    name: "GeekVape Wenax K1",
    brand: "GeekVape",
    category: "device",
    price: 42,
    emoji: "💎",
    color: "lime",
    is_active: true,
    sort_order: 130,
    description: "",
  },
  {
    id: "v4-silver",
    slug: "v4-silver",
    name: "Vaporesso XROS 5 Mini — Silver",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Silver",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-silver.jpg",
    is_active: true,
    sort_order: 140,
    description: "",
  },
  {
    id: "v4-iceblue",
    slug: "v4-iceblue",
    name: "Vaporesso XROS 5 Mini — Ice Blue",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Ice Blue",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-ice-blue.jpg",
    is_active: true,
    sort_order: 141,
    description: "",
  },
  {
    id: "v4-carbon",
    slug: "v4-carbon",
    name: "Vaporesso XROS 5 Mini — Carbon",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Carbon Black",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-carbon.jpg",
    is_active: true,
    sort_order: 142,
    description: "",
  },
  {
    id: "v4-black",
    slug: "v4-black",
    name: "Vaporesso XROS 5 Mini — Black",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Black Wave",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-black.jpg",
    is_active: true,
    sort_order: 143,
    description: "",
  },
  {
    id: "v4-pink",
    slug: "v4-pink",
    name: "Vaporesso XROS 5 Mini — Pink",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Pink",
    emoji: "⚡",
    color: "pink",
    image: "photo_5400171637098879579_x.jpg",
    is_active: true,
    sort_order: 144,
    description: "",
  },
  {
    id: "v4-sky",
    slug: "v4-sky",
    name: "Vaporesso XROS 5 Mini — Sky Blue",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Sky Blue",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-sky.jpg",
    is_active: true,
    sort_order: 145,
    description: "",
  },
  {
    id: "v4-purple",
    slug: "v4-purple",
    name: "Vaporesso XROS 5 Mini — Purple",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Purple",
    emoji: "⚡",
    color: "pink",
    image: "photo_5400171637098879578_x.jpg",
    is_active: true,
    sort_order: 146,
    description: "",
  },
  {
    id: "v4-pinktex",
    slug: "v4-pinktex",
    name: "Vaporesso XROS 5 Mini — Pink Textured",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "Pink Textured",
    emoji: "⚡",
    color: "pink",
    image: "xros5mini-pink-textured.jpg",
    is_active: true,
    sort_order: 147,
    description: "",
  },
  {
    id: "v4-white",
    slug: "v4-white",
    name: "Vaporesso XROS 5 Mini — White",
    brand: "Vaporesso",
    category: "device",
    price: 55,
    flavor: "White",
    emoji: "⚡",
    color: "cyan",
    image: "xros5mini-white.jpg",
    is_active: true,
    sort_order: 148,
    description: "",
  },
  {
    id: "v5-purple",
    slug: "v5-purple",
    name: "Vaporesso XROS 5 — Purple",
    brand: "Vaporesso",
    category: "device",
    price: 65,
    flavor: "Purple",
    emoji: "⚡",
    color: "pink",
    image: "xros5-purple.jpg",
    is_active: true,
    sort_order: 150,
    description: "",
  },
  {
    id: "v5-lilac",
    slug: "v5-lilac",
    name: "Vaporesso XROS 5 — Lilac",
    brand: "Vaporesso",
    category: "device",
    price: 65,
    flavor: "Lilac Textured",
    emoji: "⚡",
    color: "pink",
    image: "xros5-lilac.jpg",
    is_active: true,
    sort_order: 151,
    description: "",
  },
  {
    id: "v5-mint",
    slug: "v5-mint",
    name: "Vaporesso XROS 5 — Mint",
    brand: "Vaporesso",
    category: "device",
    price: 65,
    flavor: "Mint",
    emoji: "⚡",
    color: "lime",
    image: "xros5-mint.jpg",
    is_active: true,
    sort_order: 152,
    description: "",
  },
  {
    id: "v5-red",
    slug: "v5-red",
    name: "Vaporesso XROS 5 — Red",
    brand: "Vaporesso",
    category: "device",
    price: 65,
    flavor: "Red",
    emoji: "⚡",
    color: "pink",
    image: "xros5-red.jpg",
    is_active: true,
    sort_order: 153,
    description: "",
  },
  {
    id: "l1",
    slug: "l1",
    name: "Jam Monster — Blueberry",
    brand: "Jam Monster",
    category: "liquid",
    price: 18,
    flavor: "Черничный джем",
    volume: "30 мл / 20 мг",
    emoji: "🫐",
    color: "cyan",
    is_active: true,
    sort_order: 210,
    description: "",
  },
  {
    id: "l2",
    slug: "l2",
    name: "Husky Salt — Ice Cola",
    brand: "Husky",
    category: "liquid",
    price: 16,
    flavor: "Кола со льдом",
    volume: "30 мл / 20 мг",
    emoji: "🥤",
    color: "pink",
    is_active: true,
    sort_order: 220,
    description: "",
  },
  {
    id: "l3",
    slug: "l3",
    name: "Rell Salt — Watermelon",
    brand: "Rell",
    category: "liquid",
    price: 14,
    flavor: "Арбуз",
    volume: "30 мл / 20 мг",
    emoji: "🍉",
    color: "lime",
    is_active: true,
    sort_order: 230,
    description: "",
  },
  {
    id: "l4",
    slug: "l4",
    name: "Podonchik — Mango Peach",
    brand: "Podonchik",
    category: "liquid",
    price: 15,
    flavor: "Манго Персик",
    volume: "30 мл / 20 мг",
    emoji: "🍑",
    color: "pink",
    is_active: true,
    sort_order: 240,
    description: "",
  },
  {
    id: "c2",
    slug: "c2",
    name: "Картридж SMOK Novo",
    brand: "SMOK",
    category: "consumable",
    price: 8,
    flavor: "Пустой картридж",
    volume: "2 мл / 1.0Ω",
    emoji: "🔧",
    color: "pink",
    is_active: true,
    sort_order: 310,
    description: "",
  },
  {
    id: "c3",
    slug: "c3",
    name: "Испаритель GeekVape B",
    brand: "GeekVape",
    category: "consumable",
    price: 6,
    flavor: "Сменный испаритель",
    volume: "0.6Ω Mesh",
    emoji: "🌀",
    color: "lime",
    is_active: true,
    sort_order: 320,
    description: "",
  },
  {
    id: "c4",
    slug: "c4",
    name: "Ватка Cotton Bacon",
    brand: "Wick'n'Vape",
    category: "consumable",
    price: 12,
    flavor: "Органический хлопок",
    volume: "10 полос",
    emoji: "☁️",
    color: "lime",
    is_active: true,
    sort_order: 330,
    description: "",
  },
  {
    id: "c5",
    slug: "c5",
    name: "Vaporesso Barr Pod",
    brand: "Vaporesso",
    category: "consumable",
    price: 10,
    flavor: "Картридж",
    volume: "1.2 мл / 1.2Ω, 1 шт",
    emoji: "🧩",
    color: "cyan",
    image: "barr.jpg",
    is_active: true,
    sort_order: 340,
    description: "",
  },
  {
    id: "c6",
    slug: "c6",
    name: "Vaporesso XROS Corex 2.0 0.6Ω",
    brand: "Vaporesso",
    category: "consumable",
    price: 13,
    flavor: "Mesh Pod",
    volume: "2 мл / 0.6Ω, 1 шт",
    emoji: "🧩",
    color: "lime",
    image: "corex-06.jpg",
    is_active: true,
    sort_order: 341,
    description: "",
  },
  {
    id: "c7",
    slug: "c7",
    name: "Vaporesso XROS Corex 2.0 0.8Ω",
    brand: "Vaporesso",
    category: "consumable",
    price: 13,
    flavor: "Mesh Pod",
    volume: "2 мл / 0.8Ω, 1 шт",
    emoji: "🧩",
    color: "lime",
    image: "corex-08.jpg",
    is_active: true,
    sort_order: 342,
    description: "",
  },
  {
    id: "c8",
    slug: "c8",
    name: "Vaporesso XROS Corex 2.0 0.4Ω",
    brand: "Vaporesso",
    category: "consumable",
    price: 13,
    flavor: "Mesh Pod",
    volume: "3 мл / 0.4Ω, 1 шт",
    emoji: "🧩",
    color: "lime",
    image: "corex-04.jpg",
    is_active: true,
    sort_order: 343,
    description: "",
  },
];

export const CATEGORIES = [
  { id: "all", label: "Всё", emoji: "🔥", image: "/assets/images/01a14a5f-7a7f-7843-9509-464d90a7f0ca.png" },
  { id: "disposable", label: "Одноразки", emoji: "💨", image: "/assets/images/photo_5350826908158993580_y.png" },
  { id: "device", label: "Устройства", emoji: "⚡", image: "/assets/images/photo_5350826908158993578_y.png" },
  { id: "liquid", label: "Жидкости", emoji: "🧪", image: "/assets/images/photo_5350826908158993581_y.png" },
  { id: "consumable", label: "Расходники", emoji: "🧩", image: "/assets/images/photo_5350826908158993582_y.png" },
  { id: "snus", label: "Снюс", emoji: "🍃", image: "/assets/images/photo_5350826908158993579_y.png" },
] as const;

let cachedProducts: Product[] | null = null;
let cachedProductsExpiry = 0;
let cachedMeetingTimes: string[] | null = null;
let cachedMeetingTimesExpiry = 0;

let cachedProductsWithImages: Product[] | null = null;
let cachedProductsWithImagesExpiry = 0;
let productsWithImagesPromise: Promise<Product[]> | null = null;
const PRODUCTS_WITH_IMAGES_TTL = 5 * 60 * 1000; // 5 минут серверного кэша (раньше 60 сек — Supabase дёргался каждую минуту и часто падал по таймауту)

export function invalidateProductsCache() {
  cachedProducts = null;
  cachedProductsExpiry = 0;
  cachedMeetingTimes = null;
  cachedMeetingTimesExpiry = 0;
  cachedProductsWithImages = null;
  cachedProductsWithImagesExpiry = 0;
  productsWithImagesPromise = null;
}

const PUBLIC_IMAGE_CDN_BASE =
  (globalThis as any).env?.PUBLIC_IMAGE_CDN_BASE ||
  (globalThis as any).__env__?.PUBLIC_IMAGE_CDN_BASE;

export async function fetchProducts(): Promise<Product[]> {
  const now = Date.now();
  if (cachedProducts && cachedProductsExpiry > now) {
    return cachedProducts;
  }

  const fetchPromise = (async () => {
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { data, error } = await supabase
        .from("products" as any)
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

      if (error) throw error;
      if (data && data.length > 0) {
        const mapped = data.map((p: any) => {
          return {
            id: p.id,
            slug: p.slug,
            name: p.name,
            brand: p.brand,
            category: p.category,
            price: p.price,
            flavor: p.flavor,
            puffs: p.puffs,
            volume: p.volume,
            emoji: p.emoji,
            color: p.color,
            image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image_url),
            is_active: p.is_active !== false,
            sort_order: p.sort_order,
            stock_quantity: p.stock_quantity ?? 0,
            description: buildDescription(p),
             manufacturer_id: p.manufacturer_id,
          };
        });
        const active = mapped.filter((p) => p.is_active && (p.stock_quantity ?? 0) > 0);
        if (active.length > 0) {
          const { getProductDiscounts, applyDiscounts } = await import("./discounts");
          const discounts = await getProductDiscounts();
          const withDiscounts = applyDiscounts(active, discounts);
          cachedProducts = withDiscounts;
          cachedProductsExpiry = Date.now() + 30 * 1000;
          return withDiscounts;
        }
      }
      const fallback = PRODUCTS.map((p) => ({
        ...p,
        image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image),
        description: buildDescription(p),
        stock_quantity: p.stock_quantity ?? Infinity,
      })).filter((p) => p.is_active && (p.stock_quantity ?? 0) > 0);
      cachedProducts = fallback;
      cachedProductsExpiry = Date.now() + 30 * 1000;
      return fallback;
    } catch (err) {
      console.warn("[products] Failed to fetch from Supabase, falling back to local PRODUCTS", err);
    }
    const fallback = PRODUCTS.map((p) => ({
      ...p,
      image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image),
      description: buildDescription(p),
      stock_quantity: p.stock_quantity ?? Infinity,
    })).filter((p) => p.is_active && (p.stock_quantity ?? 0) > 0);
    cachedProducts = fallback;
    cachedProductsExpiry = Date.now() + 30 * 1000;
    return fallback;
  })();

  const timeoutPromise = new Promise<Product[]>((resolve) =>
    setTimeout(() => {
      console.warn("[products] Supabase fetch timed out, falling back to local PRODUCTS");
      resolve(
        PRODUCTS.map((p) => ({
          ...p,
          image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image),
          description: buildDescription(p),
          stock_quantity: p.stock_quantity ?? Infinity,
        })).filter((p) => p.is_active && (p.stock_quantity ?? 0) > 0),
      );
    }, 10000),
  );

  return Promise.race([fetchPromise, timeoutPromise]);
}

export async function fetchMeetingTimes(): Promise<string[]> {
  const now = Date.now();
  if (cachedMeetingTimes && cachedMeetingTimesExpiry > now) {
    return cachedMeetingTimes;
  }

  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data, error } = await (supabase
      .from("admin_telegram_users" as any)
      .select("note")
      .eq("telegram_username", "__meeting_times__")
      .maybeSingle() as any);

    if (!error && data && data.note) {
      const parsed = JSON.parse(data.note) as string[];
      cachedMeetingTimes = parsed;
      cachedMeetingTimesExpiry = Date.now() + 60 * 1000; // Cache for 1 minute
      return parsed;
    }
  } catch (err) {
    console.warn("[products] Failed to fetch meeting times, using defaults", err);
  }
  const defaults = [
    "15:00",
    "16:00",
    "17:00",
    "18:00",
    "20:20",
    "21:00",
    "После 21:00 — отдам там, где буду находиться. Закажите заранее!",
    "Для заказа Яндекс Доставки",
  ];
  cachedMeetingTimes = defaults;
  cachedMeetingTimesExpiry = Date.now() + 60 * 1000;
  return defaults;
}

export type ManufacturerRow = {
  id: string;
  name: string;
  slug: string;
  sort_order: number;
  is_active: boolean;
  category_sort: Record<string, number>;
};

export const fetchManufacturers = createServerFn({ method: "GET" }).handler(async () => {
  let supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin | null = null;
  try {
    const mod = await import("@/integrations/supabase/client.server");
    supabaseAdmin = mod.supabaseAdmin;
  } catch {
    // ignore
  }

  const useAdmin = !!supabaseAdmin;
  const client = useAdmin
    ? supabaseAdmin
    : await import("@/integrations/supabase/client").then((m) => m.supabase);

  const { data, error } = await client!
    .from("manufacturers" as any)
    .select("id, name, slug, sort_order, is_active, category_sort")
    .order("sort_order", { ascending: true });

  if (error) throw error;

  return (data ?? []).map((m: any) => ({
    id: m.id,
    name: m.name,
    slug: m.slug,
    sort_order: m.sort_order ?? 0,
    is_active: m.is_active !== false,
    category_sort: m.category_sort || {},
  })) as ManufacturerRow[];
});

export type ProductsByManufacturerResult = {
  manufacturer: { id: string; name: string; slug: string } | null;
  products: Product[];
};

export const fetchProductsByManufacturerSlug = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => z.object({ slug: z.string().trim().min(1) }).parse(input))
  .handler(async ({ data }) => {
    let supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin | null = null;
    try {
      const mod = await import("@/integrations/supabase/client.server");
      supabaseAdmin = mod.supabaseAdmin;
    } catch {
      // ignore
    }

    const useAdmin = !!supabaseAdmin;
    const client = useAdmin
      ? supabaseAdmin
      : await import("@/integrations/supabase/client").then((m) => m.supabase);

    const { data: mfr, error: mfrError } = await client!
      .from("manufacturers" as any)
      .select("id, name, slug")
      .eq("slug", data.slug)
      .eq("is_active", true)
      .maybeSingle();

    if (mfrError) throw mfrError;

    const manufacturer = mfr
      ? { id: (mfr as any).id, name: (mfr as any).name, slug: (mfr as any).slug }
      : null;
    if (!manufacturer) {
      return { manufacturer: null, products: [] };
    }

    const { data: products, error: productsError } = await client!
      .from("products" as any)
      .select("*")
      .eq("manufacturer_id", manufacturer.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (productsError) throw productsError;

    const mapped = (products ?? []).map((p: any) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      brand: p.brand,
      category: p.category,
      price: p.price,
      flavor: p.flavor,
      puffs: p.puffs,
      volume: p.volume,
      emoji: p.emoji,
      color: p.color,
      image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image_url),
      is_active: p.is_active !== false,
      sort_order: p.sort_order,
      stock_quantity: p.stock_quantity ?? 0,
      description: buildDescription(p),
      manufacturer_id: p.manufacturer_id,
    }));

    const { readProductDiscounts, applyDiscounts } = await import("./discounts");
    const discounts = await readProductDiscounts();

    return {
      manufacturer,
      products: applyDiscounts(mapped, discounts),
    };
  });

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const fetchProductsWithImages = createServerFn({ method: "GET" }).handler(async () => {
  // Серверный кэш каталога: без кэша каждый визит дёргал Supabase + N картинок
  const now = Date.now();
  if (cachedProductsWithImages && cachedProductsWithImagesExpiry > now) {
    return cachedProductsWithImages;
  }
  if (productsWithImagesPromise) {
    return productsWithImagesPromise;
  }

  const buildLocalFallback = (): Product[] =>
    PRODUCTS.map((p) => ({
      ...p,
      image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image),
      description: buildDescription(p),
      stock_quantity: p.stock_quantity ?? Infinity,
    })).filter((p) => p.is_active && (p.stock_quantity ?? 0) > 0);

  productsWithImagesPromise = (async () => {
    let supabaseAdmin: typeof import("@/integrations/supabase/client.server").supabaseAdmin | null = null;
    try {
      const mod = await import("@/integrations/supabase/client.server");
      supabaseAdmin = mod.supabaseAdmin;
    } catch (e) {
      console.warn("[products] admin client unavailable, falling back to anon client", e);
    }

    const useAdmin = !!supabaseAdmin;
    const client = useAdmin
      ? supabaseAdmin
      : await import("@/integrations/supabase/client").then((m) => m.supabase);

    const fetchPromise = (async () => {
      const { data, error } = await client!
        .from("products" as any)
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

      if (error) throw error;

      const mapped = await Promise.all(
        (data ?? []).map(async (p: any) => ({
          id: p.id,
          slug: p.slug,
          name: p.name,
          brand: p.brand,
          category: p.category,
          price: p.price,
          flavor: p.flavor,
          puffs: p.puffs,
          volume: p.volume,
          emoji: p.emoji,
          color: p.color,
          image: getZombieSweetFlavorImage(p) || formatImageUrl(p.image_url) || null,
          is_active: p.is_active !== false,
          sort_order: p.sort_order,
          stock_quantity: p.stock_quantity ?? 0,
          description: buildDescription(p),
          manufacturer_id: p.manufacturer_id,
        })),
      );

      const { readProductDiscounts, applyDiscounts } = await import("./discounts");
      const discounts = await readProductDiscounts();

      return applyDiscounts(mapped, discounts).filter(
        (p) => p.is_active && (p.stock_quantity ?? 0) > 0,
      );
    })();

    const timeoutPromise = new Promise<Product[]>((resolve) =>
      setTimeout(() => {
        console.warn("[products] Supabase fetch timed out, falling back to local PRODUCTS");
        resolve(buildLocalFallback());
      }, 25000),
    );

    let result: Product[];
    let fromSupabase = false;
    try {
      const raced = await Promise.race([fetchPromise.then((r) => ({ ok: true as const, r })), timeoutPromise.then(() => ({ ok: false as const, r: null as Product[] | null }))]);
      fromSupabase = raced.ok;
      result = raced.ok ? raced.r : buildLocalFallback();
    } catch (e) {
      console.warn("[products] Supabase fetch failed, falling back to local PRODUCTS", e);
      result = buildLocalFallback();
    }

    cachedProductsWithImages = result;
    // Фолбэк-список кэшируем КоротКО (30 сек), чтобы вскоре снова попробовать живой Supabase;
    // реальные данные из Supabase кэшируем надолго — иначе каталог «слетает» со временем.
    cachedProductsWithImagesExpiry = Date.now() + (fromSupabase ? PRODUCTS_WITH_IMAGES_TTL : 30 * 1000);
    productsWithImagesPromise = null;
    return result;
  })();

  try {
    return await productsWithImagesPromise;
  } catch (e) {
    productsWithImagesPromise = null;
    throw e;
  }
});
