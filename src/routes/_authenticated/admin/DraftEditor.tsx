/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { adminUploadProductImage } from "@/lib/admin.functions";
import { compressImageFile } from "@/lib/image-compression";
import { formatImageUrl } from "@/lib/product-helpers";
import { Textarea } from "@/components/ui/textarea";
import type { Draft, ProductRow } from "./products-shared";

export function DraftEditor({
  draft,
  onChange,
  onCancel,
  onSave,
  rows,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onCancel: () => void;
  onSave: () => void;
  rows: ProductRow[];
}) {
  const [showCustomCategoryInput, setShowCustomCategoryInput] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadImage = useServerFn(adminUploadProductImage);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      setPreviewUrl(null);
      return;
    }
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(reader.result as string);
    reader.readAsDataURL(file);
  }

  async function onUploadClick() {
    if (!selectedFile) return;
    setUploading(true);
    try {
      const file = await compressImageFile(selectedFile);
      const formData = new FormData();
      formData.append("file", file);
      const result = await uploadImage({ data: formData as any });
      set("image_url", result.path);
      setSelectedFile(null);
      setPreviewUrl(null);
      toast.success("Фото загружено");
    } catch (e: any) {
      toast.error(e?.message ?? "Ошибка загрузки");
    } finally {
      setUploading(false);
    }
  }

  const formCategories = useMemo(() => {
    const defaults = [
      { id: "disposable", label: "Одноразка" },
      { id: "device", label: "Устройство" },
      { id: "liquid", label: "Жидкость" },
      { id: "consumable", label: "Расходник" },
    ];
    const unique = Array.from(new Set(rows.map((r) => r.category)));
    const list = [...defaults];
    for (const id of unique) {
      if (!list.some((item) => item.id === id)) {
        const label = id.charAt(0).toUpperCase() + id.slice(1);
        list.push({ id, label });
      }
    }
    return list;
  }, [rows]);

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-card border border-border rounded-2xl p-4 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
        <div className="flex justify-between items-center">
          <h3 className="font-display text-xl flex items-center gap-2">
            {draft.id ? "Редактировать" : "Новый товар"}
            <span
              className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 border border-amber-500/40"
              title="Черновик автосохраняется локально"
            >
              ● несохранено
            </span>
          </h3>
          <button
            onClick={onCancel}
            className="w-8 h-8 rounded-lg bg-muted grid place-items-center"
          >
            <XIcon className="w-4 h-4" />
          </button>
        </div>
        <div className="grid md:grid-cols-[minmax(0,1fr)_220px] gap-4">
          <div className="space-y-3 min-w-0">
            <F
              label="Slug (уникальный)"
              v={draft.slug}
              on={(v) => set("slug", v)}
              id="slug"
              name="slug"
            />
            <F
              label="Название"
              v={draft.name}
              on={(v) => {
                set("name", v);
              }}
              id="name"
              name="name"
            />
            <F
              label="Бренд (текст)"
              v={draft.brand}
              on={(v) => set("brand", v)}
              id="brand"
              name="brand"
            />
            <F
              label="Подкатегория (опционально)"
              v={draft.subcategory || ""}
              on={(v) => set("subcategory", v)}
              id="subcategory"
              name="subcategory"
            />
            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                Категория
              </span>
              <select
                id="category"
                name="category"
                value={showCustomCategoryInput ? "+custom" : draft.category || "disposable"}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "+custom") {
                    setShowCustomCategoryInput(true);
                    set("category", "");
                  } else {
                    setShowCustomCategoryInput(false);
                    set("category", val);
                  }
                }}
                className="mt-1 w-full bg-background border-2 border-border rounded-xl px-3 py-2.5 text-sm"
              >
                {formCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
                <option value="+custom">+ Добавить новую...</option>
              </select>
            </label>
            {showCustomCategoryInput && (
              <div className="mt-2">
                <F
                  label="Название новой категории (на английском, например: pod)"
                  v={draft.category}
                  on={(v) => set("category", v.toLowerCase().trim())}
                  id="new-category"
                  name="new-category"
                />
              </div>
            )}
            <F
              label="Цена (BYN)"
              v={draft.price}
              on={(v) => set("price", v)}
              type="number"
              id="price"
              name="price"
            />

            <F
              label="Скидка — новая цена (BYN)"
              v={draft.discount_price}
              on={(v) => set("discount_price", v)}
              type="number"
              id="discount_price"
              name="discount_price"
              placeholder="пусто — без скидки"
            />
            {(() => {
              const priceNum = Number(draft.price) || 0;
              const discRaw = draft.discount_price.trim();
              const discNum = discRaw === "" ? null : Number(discRaw);
              if (discNum === null || !Number.isFinite(discNum) || discNum <= 0) return null;
              if (priceNum <= 0 || discNum >= priceNum) {
                return (
                  <p className="text-[11px] text-destructive font-semibold -mt-1">
                    Цена со скидкой должна быть меньше обычной цены
                  </p>
                );
              }
              const percent = Math.round((1 - discNum / priceNum) * 100);
              return (
                <p className="text-[11px] text-primary font-semibold -mt-1">
                  На сайте: зачёркнутые {priceNum} BYN → {discNum} BYN (−{percent}%)
                </p>
              );
            })()}
            <F
              label="Вкус / вариант"
              v={draft.flavor}
              on={(v) => set("flavor", v)}
              id="flavor"
              name="flavor"
            />
            <F
              label="Затяжки"
              v={draft.puffs}
              on={(v) => set("puffs", v)}
              id="puffs"
              name="puffs"
            />
            <F
              label="Объём / характеристики"
              v={draft.volume}
              on={(v) => set("volume", v)}
              id="volume"
              name="volume"
            />
            <F
              label="Эмодзи (если нет фото)"
              v={draft.emoji}
              on={(v) => set("emoji", v)}
              id="emoji"
              name="emoji"
            />
            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                Цвет акцента
              </span>
              <select
                id="color"
                name="color"
                value={draft.color}
                onChange={(e) => set("color", e.target.value as Draft["color"])}
                className="mt-1 w-full bg-background border-2 border-border rounded-xl px-3 py-2.5 text-sm"
              >
                <option value="pink">pink</option>
                <option value="cyan">cyan</option>
                <option value="lime">lime</option>
              </select>
            </label>
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                Фото товара
              </span>
              {(draft.image_url || previewUrl) && (
                <div className="relative w-full h-40 rounded-xl overflow-hidden bg-muted border border-border">
                  <img
                    loading="lazy"
                    decoding="async"
                    src={previewUrl || formatImageUrl(draft.image_url) || ""}
                    alt=""
                    className="w-full h-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      set("image_url", "");
                      setSelectedFile(null);
                      setPreviewUrl(null);
                    }}
                    className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-destructive text-white grid place-items-center"
                  >
                    <XIcon className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <label className="flex-1 cursor-pointer">
                  <input type="file" accept="image/*" onChange={onFileChange} className="hidden" />
                  <div className="w-full py-2.5 px-4 rounded-xl border-2 border-dashed border-border text-center text-sm hover:border-muted-foreground transition-colors">
                    {selectedFile ? selectedFile.name : "Выбрать файл"}
                  </div>
                </label>
                <button
                  type="button"
                  onClick={onUploadClick}
                  disabled={!selectedFile || uploading}
                  className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
                >
                  {uploading ? "Загрузка..." : "Загрузить"}
                </button>
              </div>
            </div>
            <label className="block">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                Описание товара
              </span>
              <Textarea
                id="description"
                name="description"
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                rows={8}
                className="mt-1 bg-background border-2 border-border rounded-xl px-3 py-2 text-sm min-h-[180px]"
                placeholder="Описание товара (опционально)"
              />
            </label>
            <F
              label="Порядок сортировки"
              v={draft.sort_order}
              on={(v) => set("sort_order", v)}
              type="number"
              id="sort_order"
              name="sort_order"
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                id="is_active"
                name="is_active"
                checked={draft.is_active}
                onChange={(e) => set("is_active", e.target.checked)}
              />
              <span>Активен</span>
            </label>
            <div className="flex gap-2 pt-2">
              <button
                onClick={onSave}
                className="flex-1 bg-primary text-primary-foreground font-bold py-2.5 rounded-lg"
              >
                Сохранить
              </button>
              <button onClick={onCancel} className="px-4 py-2.5 rounded-lg bg-muted font-semibold">
                Отмена
              </button>
            </div>
          </div>
          {/* Живое превью карточки, как на сайте */}
          <div className="md:sticky md:top-4 self-start">
            <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1.5">
              Превью на сайте
            </div>
            <div
              className="rounded-xl border border-border overflow-hidden"
              style={{ backgroundImage: "var(--gradient-card)" }}
            >
              <div className="aspect-[4/5] grid place-items-center text-4xl bg-primary/5 border-b border-border/60 relative">
                <div
                  className="absolute inset-0 opacity-30"
                  style={{
                    background:
                      "radial-gradient(circle at 50% 50%, var(--primary) 0%, transparent 60%)",
                  }}
                />
                {previewUrl || draft.image_url ? (
                  <img
                    loading="lazy"
                    decoding="async"
                    src={previewUrl || formatImageUrl(draft.image_url) || ""}
                    alt=""
                    className="relative w-full h-full object-contain p-2"
                  />
                ) : (
                  <span className="relative">{draft.emoji || "🔥"}</span>
                )}
              </div>
              <div className="p-3">
                <div className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                  {draft.brand || "Бренд"}
                </div>
                <div className="mt-0.5 font-bold text-xs leading-tight line-clamp-2">
                  {draft.name || "Название товара"}
                </div>
                {draft.flavor && (
                  <div className="text-[10px] text-muted-foreground mt-0.5">{draft.flavor}</div>
                )}
                <div className="mt-2 flex items-baseline gap-1.5">
                  {draft.discount_price.trim() !== "" &&
                    Number(draft.discount_price) < Number(draft.price) && (
                      <span className="text-xs text-muted-foreground line-through">
                        {Number(draft.price).toFixed(0)}
                      </span>
                    )}
                  <span className="font-display text-lg text-primary">
                    {draft.discount_price.trim() !== "" &&
                    Number(draft.discount_price) < Number(draft.price)
                      ? Number(draft.discount_price).toFixed(2)
                      : Number(draft.price || 0).toFixed(2)}
                  </span>
                  <span className="text-[10px] text-muted-foreground">BYN</span>
                </div>
                <div className="mt-2 text-center text-[9px] uppercase tracking-widest text-muted-foreground">
                  На складе: {draft.stock_quantity || 0}
                </div>
              </div>
            </div>
            {!draft.is_active && (
              <p className="mt-2 text-[10px] text-red-500 font-bold uppercase tracking-wider text-center">
                Товар будет скрыт (не активен)
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function F({
  label,
  v,
  on,
  type = "text",
  id,
  name,
  placeholder,
}: {
  label: string;
  v: string;
  on: (v: string) => void;
  type?: string;
  id?: string;
  name?: string;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <input
        id={id}
        name={name}
        type={type}
        value={v}
        onChange={(e) => on(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full bg-background border-2 border-border rounded-xl px-3 py-2.5 text-sm"
      />
    </label>
  );
}
