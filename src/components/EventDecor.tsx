import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { getEventSettings, type EventPrize } from "@/lib/admin.functions";

type PublicWinner = { name: string; score: number; contact: string | null };
type EventConfigResponse = {
  enabled: boolean;
  ended: boolean;
  name: string;
  prizes: EventPrize[];
  winners: PublicWinner[];
};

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

export function EventPromo() {
  const [config, setConfig] = useState<EventConfigResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/game/event-config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && j && typeof j === "object") setConfig(j);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const eventEnded = !!(config && config.enabled && config.ended);
  const winners = eventEnded && Array.isArray(config!.winners) ? config!.winners : [];
  const prizes = eventEnded && Array.isArray(config!.prizes) ? config!.prizes : [];
  const hasWinners = winners.length > 0 || prizes.some((p) => p.title || p.description);

  // Пока ивент не закончился — обычный промо-блок с кнопкой в игру
  if (!eventEnded) {
    return (
      <div className="max-w-5xl mx-auto px-4 mt-4">
        <div className="relative rounded-xl border border-sky-500/40 bg-gradient-to-r from-sky-500/10 via-emerald-500/10 to-sky-500/10 px-4 py-3 text-center overflow-hidden">
          <span className="absolute top-0 left-0 text-2xl opacity-30 pointer-events-none select-none">🎄</span>
          <span className="absolute top-0 right-0 text-2xl opacity-30 pointer-events-none select-none">🎄</span>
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
    );
  }

  // Ивент закончился — показываем призовые места вместо кнопки «Играть»
  const medal = { 1: "🥇", 2: "🥈", 3: "🥉" } as const;
  const colors = { 1: "#ffd700", 2: "#c0c0c0", 3: "#cd7f32" } as const;
  return (
    <div className="max-w-5xl mx-auto px-4 mt-4">
      <div className="rounded-xl border border-yellow-500/40 bg-yellow-500/10 px-4 py-5 text-center">
        <div className="font-display text-2xl sm:text-3xl text-yellow-200 drop-shadow-[0_0_12px_rgba(255,215,0,0.6)]">
          🏆 Итоги ивента{config!.name ? ` — ${config!.name}` : ""}
        </div>
        {hasWinners ? (
          <div className="mt-4 space-y-3 text-left">
            {([1, 2, 3] as const).map((place) => {
              const winner = winners[place - 1];
              const prize = prizes.find((p) => Number(p.place) === place);
              if (!winner && !prize) return null;
              const nameHtml = winner ? (
                winner.contact ? (
                  <a
                    href={winner.contact}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-300 underline underline-offset-2 hover:text-sky-200"
                  >
                    {winner.name}
                  </a>
                ) : (
                  <span>{winner.name}</span>
                )
              ) : (
                <span className="text-muted-foreground">—</span>
              );
              return (
                <div
                  key={place}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-4 border-b border-white/10 pb-2"
                >
                  <span className="text-base">
                    <span className="text-xl mr-2">{medal[place]}</span>
                    <b style={{ color: colors[place] }}>{place}-е место:</b> {nameHtml}
                    {winner && (
                      <span className="text-yellow-300/80 ml-2 font-bold">{winner.score} очк.</span>
                    )}
                  </span>
                  {prize && (prize.title || prize.description) && (
                    <span className="text-sm text-sky-200 sm:text-right sm:max-w-[55%]">
                      🎁 {prize.title || prize.description}
                      {prize.title && prize.description && (
                        <span className="block text-xs text-muted-foreground">{prize.description}</span>
                      )}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-sky-200/80">
            Ивент завершён! Победители будут объявлены скоро.
          </p>
        )}
        <div className="mt-4 flex justify-center">
          <Link
            to="/game"
            className="inline-flex items-center gap-2 rounded-full bg-yellow-500/20 border border-yellow-500/50 px-5 py-2 font-bold text-yellow-200 transition hover:bg-yellow-500/30"
          >
            📊 Посмотреть таблицу рекордов в игре
          </Link>
        </div>
      </div>
    </div>
  );
}