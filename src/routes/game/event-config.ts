import { createFileRoute } from "@tanstack/react-router";
import { getEventSettings, type EventPrize } from "@/lib/admin.functions";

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
          };
          return new Response(JSON.stringify(config), {
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        } catch (e) {
          console.error("[game event-config] Failed to load config:", e);
          return new Response(
            JSON.stringify({ enabled: false, ended: false, notStarted: false, prizes: [] }),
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
