import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import React, { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Save, ArrowUp, ArrowDown, GripVertical } from "lucide-react";
import { toast, Toaster } from "sonner";
import {
  adminGetMeetingTimes,
  adminUpdateMeetingTimes,
  getAnimationSettings,
  adminUpdateAnimationSettings,
  adminGetCategoryOrder,
  adminUpdateCategoryOrder,
  adminListProducts,
  DEFAULT_CATEGORY_ORDER,
} from "@/lib/admin.functions";
import { invalidateProductsCache } from "@/lib/products";

const CATEGORY_META: Record<string, { label: string; emoji?: string; image?: string }> = {
  all: { label: "Всё", image: "/assets/images/01a14a5f-7a7f-7843-9509-464d90a7f0ca.png" },
  disposable: { label: "Одноразки", image: "/assets/images/photo_5350826908158993580_y.png" },
  device: { label: "Устройства", image: "/assets/images/photo_5350826908158993578_y.png" },
  liquid: { label: "Жидкости", image: "/assets/images/photo_5350826908158993581_y.png" },
  consumable: { label: "Расходники", image: "/assets/images/photo_5350826908158993582_y.png" },
  snus: { label: "Снюс", image: "/assets/images/photo_5350826908158993579_y.png" },
};

export const Route = createFileRoute("/_authenticated/admin/settings")({
  component: AdminSettings,
});

function AnimationPreview({
  leaves,
  leavesCount,
  leavesFrom,
  leavesTo,
  snow,
  snowCount,
  snowFrom,
  snowTo,
}: {
  leaves: boolean;
  leavesCount: number;
  leavesFrom: number;
  leavesTo: number;
  snow: boolean;
  snowCount: number;
  snowFrom: number;
  snowTo: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cfgRef = useRef({
    leaves,
    leavesCount,
    leavesFrom,
    leavesTo,
    snow,
    snowCount,
    snowFrom,
    snowTo,
  });
  cfgRef.current = { leaves, leavesCount, leavesFrom, leavesTo, snow, snowCount, snowFrom, snowTo };

  const [leafImg, setLeafImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => setLeafImg(img);
    img.src = "/assets/images/Osenniy-list-klena.png";
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const W = 320;
    const H = 120;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    interface P {
      x: number;
      y: number;
      r: number;
      vy: number;
      vx: number;
      rot: number;
      vr: number;
    }
    const mk = (initY: boolean): P => ({
      x: Math.random() * W,
      y: initY ? Math.random() * H : -8,
      r: 2 + Math.random() * 3,
      vy: 0.4 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 0.5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.03,
    });
    const snowP: P[] = [];
    const leafP: P[] = [];

    const isMonthInRange = (curr: number, from: number, to: number) => {
      if (from <= to) return curr >= from && curr <= to;
      return curr >= from || curr <= to;
    };

    const animate = () => {
      const cfg = cfgRef.current;
      const now = new Date();
      const month = now.getMonth() + 1;
      const snowActive = cfg.snow && isMonthInRange(month, cfg.snowFrom, cfg.snowTo);
      const leavesActive = cfg.leaves && isMonthInRange(month, cfg.leavesFrom, cfg.leavesTo);

      ctx.clearRect(0, 0, W, H);
      const targetSnow = snowActive ? Math.max(1, Math.round((cfg.snowCount / 40) * 12)) : 0;
      const targetLeaves = leavesActive ? Math.max(1, Math.round((cfg.leavesCount / 30) * 8)) : 0;
      while (snowP.length < targetSnow) snowP.push(mk(false));
      if (snowP.length > targetSnow) snowP.length = targetSnow;
      while (leafP.length < targetLeaves) leafP.push(mk(false));
      if (leafP.length > targetLeaves) leafP.length = targetLeaves;

      for (const p of snowP) {
        p.y += p.vy;
        p.x += p.vx;
        if (p.y > H + 4) Object.assign(p, mk(false));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.fill();
      }
      for (const p of leafP) {
        p.y += p.vy;
        p.x += p.vx + Math.sin(p.y / 18) * 0.4;
        p.rot += p.vr;
        if (p.y > H + 6) Object.assign(p, mk(false));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (leafImg) {
          const size = p.r * 4;
          ctx.drawImage(leafImg, -size / 2, -size / 2, size, size);
        } else {
          ctx.fillStyle = "rgba(230,140,30,0.85)";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.r * 2, p.r, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(animate);
    };
    animate();
    return () => cancelAnimationFrame(raf);
  }, [leafImg]);

  const active = leaves || snow;
  return (
    <div className="rounded-2xl border border-border overflow-hidden relative bg-gradient-to-b from-[oklch(0.1_0_0)] to-[oklch(0.05_0_0)]">
      <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground px-3 pt-2">
        Предпросмотр эффектов
      </div>
      {active ? (
        <canvas
          ref={canvasRef}
          style={{ width: "100%", maxWidth: 320, height: 120, display: "block" }}
        />
      ) : (
        <div className="h-[120px] grid place-items-center text-xs text-muted-foreground">
          Эффекты отключены
        </div>
      )}
    </div>
  );
}

function AdminSettings() {
  const getTimes = useServerFn(adminGetMeetingTimes);
  const updateTimes = useServerFn(adminUpdateMeetingTimes);
  const getAnim = useServerFn(getAnimationSettings);
  const updateAnim = useServerFn(adminUpdateAnimationSettings);
  const getCatOrder = useServerFn(adminGetCategoryOrder);
  const updateCatOrder = useServerFn(adminUpdateCategoryOrder);
  const listProducts = useServerFn(adminListProducts);

  const [categoryOrder, setCategoryOrder] = useState<string[]>([]);
  const [times, setTimes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newTime, setNewTime] = useState("");
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const timeItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Animation settings states
  const [leavesEnabled, setLeavesEnabled] = useState(true);
  const [leavesFrom, setLeavesFrom] = useState("9");
  const [leavesTo, setLeavesTo] = useState("11");
  const [leavesCount, setLeavesCount] = useState(30);

  const [snowEnabled, setSnowEnabled] = useState(true);
  const [snowFrom, setSnowFrom] = useState("12");
  const [snowTo, setSnowTo] = useState("2");
  const [snowCount, setSnowCount] = useState(40);

  // Обрезка месяца к диапазону 1-12, пустое поле = «не задано»
  const clampMonth = (raw: string): number => {
    const n = Number(raw);
    if (!raw.trim() || Number.isNaN(n)) return 1;
    return Math.max(1, Math.min(12, Math.round(n)));
  };

  async function load() {
    setLoading(true);
    try {
      const [savedOrder, timesData, animData, productsData] = await Promise.all([
        getCatOrder(),
        getTimes(),
        getAnim(),
        listProducts().catch(() => []),
      ]);
      setTimes(timesData);

      const hasAll = (savedOrder ?? []).includes("all");
      const baseList = hasAll ? (savedOrder ?? []) : ["all", ...(savedOrder ?? [])];
      const allKnown = new Set([
        ...baseList,
        ...DEFAULT_CATEGORY_ORDER,
        ...((productsData as any[]) ?? []).map((p: any) => p.category).filter(Boolean),
      ]);
      setCategoryOrder(Array.from(allKnown));

      if (animData) {
        setLeavesEnabled(animData.leaves.enabled);
        setLeavesFrom(String(animData.leaves.from));
        setLeavesTo(String(animData.leaves.to));
        setLeavesCount(animData.leaves.count ?? 30);
        setSnowEnabled(animData.snow.enabled);
        setSnowFrom(String(animData.snow.from));
        setSnowTo(String(animData.snow.to));
        setSnowCount(animData.snow.count ?? 40);
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      await Promise.all([
        updateTimes({ data: { times } }),
        updateCatOrder({ data: { categories: categoryOrder } }),
        updateAnim({
          data: {
            leaves: {
              enabled: leavesEnabled,
              from: clampMonth(leavesFrom),
              to: clampMonth(leavesTo),
              count: Number(leavesCount),
            },
            snow: {
              enabled: snowEnabled,
              from: clampMonth(snowFrom),
              to: clampMonth(snowTo),
              count: Number(snowCount),
            },
          },
        }),
      ]);
      invalidateProductsCache();
      toast.success("Настройки сохранены");
    } catch (e: any) {
      toast.error(e?.message ?? "Не удалось сохранить");
    } finally {
      setSaving(false);
    }
  }

  function addTime() {
    const val = newTime.trim();
    if (!val) return;
    if (times.includes(val)) {
      toast.error("Такое время уже есть");
      return;
    }
    setTimes([...times, val]);
    setNewTime("");
  }

  function removeTime(index: number) {
    setTimes(times.filter((_, i) => i !== index));
  }

  function moveCategory(index: number, direction: "up" | "down") {
    const nextIndex = direction === "up" ? index - 1 : index + 1;
    if (nextIndex < 0 || nextIndex >= categoryOrder.length) return;
    const copy = [...categoryOrder];
    const temp = copy[index];
    copy[index] = copy[nextIndex];
    copy[nextIndex] = temp;
    setCategoryOrder(copy);
  }

  function move(index: number, direction: "up" | "down") {
    const nextIndex = direction === "up" ? index - 1 : index + 1;
    if (nextIndex < 0 || nextIndex >= times.length) return;
    const copy = [...times];
    const temp = copy[index];
    copy[index] = copy[nextIndex];
    copy[nextIndex] = temp;
    setTimes(copy);
  }

  function handleTimeDragStart(e: React.PointerEvent, idx: number) {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragIndex(idx);
    setDragOver(idx);
  }

  function handleTimeDragMove(e: React.PointerEvent) {
    if (dragIndex === null) return;
    let newOver = dragIndex;
    for (let i = 0; i < timeItemRefs.current.length; i++) {
      const el = timeItemRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY < rect.bottom) {
        newOver = i;
        break;
      }
    }
    const last = timeItemRefs.current[timeItemRefs.current.length - 1];
    if (last) {
      const rect = last.getBoundingClientRect();
      if (e.clientY >= rect.bottom) newOver = timeItemRefs.current.length - 1;
    }
    setDragOver(newOver);
  }

  function handleTimeDragEnd() {
    if (dragIndex !== null && dragOver !== null && dragIndex !== dragOver) {
      const copy = [...times];
      const [moved] = copy.splice(dragIndex, 1);
      copy.splice(dragOver, 0, moved);
      setTimes(copy);
    }
    setDragIndex(null);
    setDragOver(null);
  }

  return (
    <div className="space-y-6 max-w-xl">
      <Toaster position="top-center" theme="dark" richColors />
      <AnimationPreview
        leaves={leavesEnabled}
        leavesCount={leavesCount}
        leavesFrom={clampMonth(leavesFrom)}
        leavesTo={clampMonth(leavesTo)}
        snow={snowEnabled}
        snowCount={snowCount}
        snowFrom={clampMonth(snowFrom)}
        snowTo={clampMonth(snowTo)}
      />
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl">Настройки сайта</h1>
        <button
          onClick={handleSave}
          disabled={saving || loading}
          className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground font-bold px-4 py-2 rounded-xl text-sm glow-pink disabled:opacity-50"
        >
          <Save className="w-4 h-4" /> {saving ? "Сохраняем..." : "Сохранить"}
        </button>
      </div>

      {loading ? (
        <div className="text-center text-sm text-muted-foreground py-8">Загружаем настройки…</div>
      ) : (
        <div className="space-y-6">
          {/* Animation Settings Section */}
          <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <div className="text-sm font-bold uppercase tracking-widest text-primary">
              Настройки анимации эффектов
            </div>

            {/* Leaves Animation */}
            <div className="space-y-3 border-b border-border/50 pb-4">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold cursor-pointer select-none flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="leavesEnabled"
                    name="leavesEnabled"
                    checked={leavesEnabled}
                    onChange={(e) => setLeavesEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary bg-background"
                  />
                  Падающие листья 🍁
                </label>
              </div>
              {leavesEnabled && (
                <div className="grid grid-cols-2 gap-3 pl-6">
                  <div>
                    <label
                      htmlFor="leavesFrom"
                      className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                    >
                      Месяц с (1-12)
                    </label>
                    <input
                      id="leavesFrom"
                      name="leavesFrom"
                      type="number"
                      min="1"
                      max="12"
                      value={leavesFrom}
                      onChange={(e) => setLeavesFrom(e.target.value)}
                      className="w-full bg-background border-2 border-border rounded-xl px-3 py-2 mt-1 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="leavesTo"
                      className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                    >
                      Месяц по (1-12)
                    </label>
                    <input
                      id="leavesTo"
                      name="leavesTo"
                      type="number"
                      min="1"
                      max="12"
                      value={leavesTo}
                      onChange={(e) => setLeavesTo(e.target.value)}
                      className="w-full bg-background border-2 border-border rounded-xl px-3 py-2 mt-1 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}
              {leavesEnabled && (
                <div className="pl-6 pt-2">
                  <label
                    htmlFor="leavesCount"
                    className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                  >
                    Количество листьев: {leavesCount}
                  </label>
                  <input
                    id="leavesCount"
                    name="leavesCount"
                    type="range"
                    min="0"
                    max="100"
                    value={leavesCount}
                    onChange={(e) => setLeavesCount(Number(e.target.value))}
                    className="w-full mt-1 accent-primary"
                  />
                </div>
              )}
            </div>

            {/* Snow Animation */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-sm font-semibold cursor-pointer select-none flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="snowEnabled"
                    name="snowEnabled"
                    checked={snowEnabled}
                    onChange={(e) => setSnowEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary bg-background"
                  />
                  Падающий снег ❄️
                </label>
              </div>
              {snowEnabled && (
                <div className="grid grid-cols-2 gap-3 pl-6">
                  <div>
                    <label
                      htmlFor="snowFrom"
                      className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                    >
                      Месяц с (1-12)
                    </label>
                    <input
                      id="snowFrom"
                      name="snowFrom"
                      type="number"
                      min="1"
                      max="12"
                      value={snowFrom}
                      onChange={(e) => setSnowFrom(e.target.value)}
                      className="w-full bg-background border-2 border-border rounded-xl px-3 py-2 mt-1 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="snowTo"
                      className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                    >
                      Месяц по (1-12)
                    </label>
                    <input
                      id="snowTo"
                      name="snowTo"
                      type="number"
                      min="1"
                      max="12"
                      value={snowTo}
                      onChange={(e) => setSnowTo(e.target.value)}
                      className="w-full bg-background border-2 border-border rounded-xl px-3 py-2 mt-1 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>
              )}
              {snowEnabled && (
                <div className="pl-6 pt-2">
                  <label
                    htmlFor="snowCount"
                    className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground"
                  >
                    Количество снега: {snowCount}
                  </label>
                  <input
                    id="snowCount"
                    name="snowCount"
                    type="range"
                    min="0"
                    max="100"
                    value={snowCount}
                    onChange={(e) => setSnowCount(Number(e.target.value))}
                    className="w-full mt-1 accent-primary"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Category Order Section */}
          <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
            <div>
              <div className="text-sm font-bold text-foreground">Порядок каталогов на сайте</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                Определяет порядок кнопок в меню каталога и очерёдность товаров при просмотре «Всё».
                Используйте стрелки ↑ и ↓, затем нажмите «Сохранить».
              </div>
            </div>

            {categoryOrder.length === 0 ? (
              <div className="text-center text-xs text-muted-foreground py-4">
                Категории не найдены
              </div>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border bg-background/50 overflow-hidden">
                {categoryOrder.map((catId, idx) => {
                  const meta = CATEGORY_META[catId] || {
                    label: catId.charAt(0).toUpperCase() + catId.slice(1),
                    emoji: "📦",
                  };
                  return (
                    <div
                      key={catId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 text-xs font-bold text-muted-foreground tabular-nums">
                          {idx + 1}.
                        </span>
                        {meta.image ? (
                          <img
                            loading="lazy"
                            decoding="async"
                            src={meta.image}
                            alt=""
                            className="h-9 w-9 inline-block object-contain align-middle drop-shadow-sm bg-white/10 rounded-md p-0.5"
                          />
                        ) : (
                          <span className="text-base">{meta.emoji}</span>
                        )}
                        <span className="text-sm font-semibold truncate">{meta.label}</span>
                        <span className="text-[11px] text-muted-foreground font-mono bg-muted/60 px-1.5 py-0.5 rounded">
                          {catId}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveCategory(idx, "up")}
                          disabled={idx === 0}
                          className="w-8 h-8 rounded-lg bg-muted grid place-items-center disabled:opacity-30 hover:bg-muted/80 transition-colors"
                          title="Переместить выше"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveCategory(idx, "down")}
                          disabled={idx === categoryOrder.length - 1}
                          className="w-8 h-8 rounded-lg bg-muted grid place-items-center disabled:opacity-30 hover:bg-muted/80 transition-colors"
                          title="Переместить ниже"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Meeting Times Section */}
          <div className="space-y-4">
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                Добавить новое время встречи
              </div>
              <div className="flex gap-2">
                <input
                  id="new-meeting-time"
                  name="new-meeting-time"
                  type="text"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  placeholder="Например: 19:00 или После 21:00"
                  className="flex-1 bg-background border-2 border-border rounded-xl px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addTime}
                  className="bg-primary text-primary-foreground font-bold px-4 py-2 rounded-xl text-sm flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" /> Добавить
                </button>
              </div>
            </div>

            <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
              <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground mb-2">
                Список доступных времён
              </div>
              {times.length === 0 ? (
                <div className="text-center text-xs text-muted-foreground py-4">
                  Список пуст. Добавьте время выше.
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {times.map((t, idx) => (
                    <div
                      key={idx}
                      ref={(el) => {
                        timeItemRefs.current[idx] = el;
                      }}
                      className={`flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 transition-opacity ${
                        dragIndex === idx ? "opacity-40" : ""
                      } ${dragOver === idx && dragIndex !== null && dragIndex !== idx ? "bg-primary/10" : ""}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          onPointerDown={(e) => handleTimeDragStart(e, idx)}
                          onPointerMove={handleTimeDragMove}
                          onPointerUp={handleTimeDragEnd}
                          onPointerCancel={handleTimeDragEnd}
                          style={{ touchAction: "none" }}
                          className="w-7 h-7 rounded-lg bg-muted grid place-items-center cursor-grab active:cursor-grabbing shrink-0 select-none"
                          title="Перетащить"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>
                        <span className="text-sm font-semibold truncate">{t}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => move(idx, "up")}
                          disabled={idx === 0}
                          className="w-8 h-8 rounded-lg bg-muted grid place-items-center disabled:opacity-30"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => move(idx, "down")}
                          disabled={idx === times.length - 1}
                          className="w-8 h-8 rounded-lg bg-muted grid place-items-center disabled:opacity-30"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => removeTime(idx)}
                          className="w-8 h-8 rounded-lg bg-destructive/20 text-destructive grid place-items-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
