import { createFileRoute } from "@tanstack/react-router";
import { getEventSettings, type EventPrize } from "@/lib/admin.functions";

type PublicWinner = { name: string; score: number; contact: string | null };

type PublicEventConfig = {
  enabled: boolean;
  name: string;
  start_at: string;
  end_at: string;
  /** true — ивент закончился: игра показывает победителей и призы */
  ended: boolean;
  /** true — ивент ещё не начался */
  notStarted: boolean;
  prizes: EventPrize[];
  /** Топ-3 лидерборда с контактами Telegram — заполняется когда ended === true */
  winners: PublicWinner[];
};

function computeState(s: {
  enabled: boolean;
  start_at: string;
  end_at: string;
}): { ended: boolean; notStarted: boolean } {
  const now = Date.now();
  const start = s.start_at ? new Date(s.start_at).getTime() : 0;
  const end = s.end_at ? new Date(s.end_at).getTime() : 0;
  const notStarted = !!s.enabled && !!start && now < start;
  const ended = !!s.enabled && !!end && now >= end;
  return { notStarted, ended };
}

export const Route = createFileRoute("/game/event-config")({
  server: {
    handlers: {
      GET: async () => {
        try {
          const s = await getEventSettings();
          const { ended, notStarted } = computeState(s);
          const prizes: EventPrize[] = Array.isArray(s.prizes)
            ? s.prizes
              .filter((p) => p && (p.place === 1 || p.place === 2 || p.place === 3))
              .sort((a, b) => a.place - b.place)
            : [];
          const config: PublicEventConfig = {
            enabled: !!s.enabled,
            name: s.name || "",
            start_at: s.start_at || "",
            end_at: s.end_at || "",
            ended,
            notStarted,
            prizes,
            winners: [],
          };
          // Когда ивент закончился — вместе с призами публикуем топ-3 лидерборда
          // с ссылками на Telegram (как в игровом лидерборде для админов).
          let winners: PublicWinner[] = [];
          if (ended) {
            try {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data } = await supabaseAdmin
                .from("app_settings" as any)
                .select("value")
                .eq("key", "game_leaderboard")
                .maybeSingle() as any;
              const val = (data as { value?: unknown } | null)?.value;
              const obj = val && typeof val === "object" ? (val as { scores?: unknown }) : null;
              const arr = Array.isArray(val)
                ? val
                : Array.isArray(obj?.scores)
                  ? (obj!.scores as any[])
                  : [];
              const byKey = new Map<string, any>();
              const anonymous: any[] = [];
              for (const sc of arr) {
                if (!sc || typeof sc.name !== "string" || typeof sc.score !== "number") continue;
                if (typeof sc.tg_id === "number") {
                  const k = `tg:${sc.tg_id}`;
                  const prev = byKey.get(k);
                  if (!prev || sc.score > prev.score) byKey.set(k, sc);
                } else {
                  anonymous.push(sc);
                }
              }
              const top = [...byKey.values(), ...anonymous]
                .sort((a, b) => b.score - a.score)
                .slice(0, 3)
                .map((sc) => ({
                  name: sc.name,
                  score: sc.score,
                  contact: sc.tg_username
                    ? `https://t.me/${encodeURIComponent(sc.tg_username)}`
                    : sc.tg_id
                      ? `tg://user?id=${sc.tg_id}`
                      : null,
                }));
              winners = top;
            } catch (e) {
              console.warn("[game event-config] Failed to load winners:", e);
            }
          }
          return new Response(JSON.stringify({ ...config, winners }), {
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        } catch (e) {
          console.error("[game event-config] Failed to load config:", e);
          return new Response(
            JSON.stringify({ enabled: false, ended: false, notStarted: false, prizes: [], winners: [] }),
            {
              status: 500,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            },
          );
        }
      },
    },
  },
});
