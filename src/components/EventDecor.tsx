import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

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
  return (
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
  );
}