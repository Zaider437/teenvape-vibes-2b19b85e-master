export type ProductRow = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: "device" | "disposable" | "liquid" | "consumable" | string;
  price: number | string;
  flavor: string | null;
  puffs: string | null;
  volume: string | null;
  emoji: string;
  color: string;
  image_url: string | null;
  display_image_url?: string | null;
  description: string | null;
  is_active: boolean;
  sort_order: number;
  stock_quantity: number;

  subcategory?: string | null;
  discount_price?: number | null;
};

export type Draft = {
  id?: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  price: string;
  discount_price: string;
  flavor: string;
  puffs: string;
  volume: string;
  emoji: string;
  color: "pink" | "cyan" | "lime";
  image_url: string;
  description: string;
  is_active: boolean;
  sort_order: string;
  stock_quantity: string;
  subcategory?: string;
};

export const EMPTY_DRAFT: Draft = {
  slug: "",
  name: "",
  brand: "",
  category: "disposable",
  price: "0",
  discount_price: "",
  flavor: "",
  puffs: "",
  volume: "",
  emoji: "🔥",
  color: "pink",
  image_url: "",
  description: "",
  is_active: true,
  sort_order: "0",
  stock_quantity: "0",
};

export const CATEGORY_MAP: Record<string, string> = {
  all: "Все",
  disposable: "Одноразки",
  device: "Устройства",
  liquid: "Жидкости",
  consumable: "Расходники",
  snus: "Снюс",
};

export function getCategoryLabel(id: string): string {
  return CATEGORY_MAP[id] || id.charAt(0).toUpperCase() + id.slice(1);
}

export type RestoreCandidate = { url: string; source: string };

export type RestoreScanResult = {
  checked: number;
  historyUrls: number;
  aliveHistoryUrls: number;
  deadHistoryUrls: number;
  deadHistory: { url: string; name?: string; at: string; action: string }[];
  brokenProducts: {
    id: string;
    slug: string;
    name: string;
    brand: string | null;
    current: string | null;
    candidates: RestoreCandidate[];
  }[];
};
