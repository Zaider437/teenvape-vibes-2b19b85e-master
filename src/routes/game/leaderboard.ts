import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const KEY = "game_leaderboard";

type Score = {
  name: string;
  score: number;
  date: string;
  tg_id?: number;
  tg_username?: string;
  tg_first_name?: string;
  tg_photo_url?: string;
};

type TelegramUser = {
  id: number;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  photo_url?: string | null;
  auth_date: number;
  hash: string;
};

async function getGameBotToken(): Promise<string | undefined> {
  const globalEnv = globalThis as Record<string, unknown>;
  let eventEnv: Record<string, unknown> = {};
  try {
    // @ts-expect-error vinxi/http is resolved at runtime by TanStack Start
    const { getEvent } = await import("vinxi/http");
    const event = getEvent();
    eventEnv = (event?.context?.cloudflare?.env || event?.context?.env || {}) as Record<
      string,
      unknown
    >;
  } catch {
    // Use process/global environment when the request runtime has no Vinxi event.
  }
  const processEnv = typeof process !== "undefined" ? process.env : undefined;
  const token =
    eventEnv.TELEGRAM_GAME_BOT_TOKEN ||
    (globalEnv.env as Record<string, unknown> | undefined)?.TELEGRAM_GAME_BOT_TOKEN ||
    (globalEnv.__env__ as Record<string, unknown> | undefined)?.TELEGRAM_GAME_BOT_TOKEN ||
    globalEnv.TELEGRAM_GAME_BOT_TOKEN ||
    processEnv?.TELEGRAM_GAME_BOT_TOKEN;
  return typeof token === "string" && token.length > 0 ? token : undefined;
}

async function verifyTelegramUser(user: TelegramUser, botToken: string): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  if (user.auth_date > now + 30 || now - user.auth_date > 60 * 60 * 24) return false;

  const { hash, ...fields } = user;
  if (!/^[a-f0-9]{64}$/i.test(hash)) return false;
  const dataCheckString = Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const encoder = new TextEncoder();
  const secret = await crypto.subtle.digest("SHA-256", encoder.encode(botToken));
  const key = await crypto.subtle.importKey(
    "raw",
    secret,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(dataCheckString));
  const expected = Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  let difference = 0;
  const normalizedHash = hash.toLowerCase();
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ normalizedHash.charCodeAt(i);
  }
  return difference === 0;
}

async function readBoard(): Promise<Score[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", KEY)
    .maybeSingle();
  if (error) throw error;
  const val = (data as { value?: unknown } | null)?.value;
  const obj = val && typeof val === "object" ? (val as { scores?: unknown }) : null;
  const arr = Array.isArray(val) ? val : Array.isArray(obj?.scores) ? obj!.scores : [];
  const valid = (arr as Score[]).filter(
    (s) => s && typeof s.name === "string" && typeof s.score === "number",
  );
  const byKey = new Map<string, Score>();
  const anonymous: Score[] = [];
  for (const s of valid) {
    if (typeof s.tg_id === "number") {
      const key = `tg:${s.tg_id}`;
      const prev = byKey.get(key);
      if (!prev || s.score > prev.score || (s.score === prev.score && s.date > prev.date)) {
        byKey.set(key, s);
      }
    } else {
      anonymous.push(s);
    }
  }
  return [...byKey.values(), ...anonymous];
}

async function writeBoard(scores: Score[]) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("app_settings")
    .upsert(
      { key: KEY, value: { scores }, updated_at: new Date().toISOString() },
      { onConflict: "key" },
    );
  if (error) throw error;
}

function formatScores(scores: Score[], privileged: boolean): Record<string, unknown>[] {
  return [...scores]
    .sort((a, b) => b.score - a.score)
    .slice(0, 15)
    .map((score, index) => {
      // Имена показываем всегда — раньше топ-3 маскировались в «Игрок»,
      // из-за чего после каждой смерти имена в таблице «сбрасывались».
      const item: Record<string, unknown> = {
        name: score.name,
        score: score.score,
        date: score.date,
      };
      const isTop3 = index < 3;
      if (isTop3 && privileged && (score.tg_username || score.tg_id)) {
        item.tg_username = score.tg_username;
        item.tg_id = score.tg_id;
        item.contact = score.tg_username
          ? `https://t.me/${encodeURIComponent(score.tg_username)}`
          : score.tg_id
            ? `tg://user?id=${score.tg_id}`
            : null;
      }
      return item;
    });
}

async function isAdminRequest(request: Request): Promise<boolean> {
  try {
    const auth = request.headers.get("authorization");
    const token = auth?.replace(/^Bearer\s+/i, "").trim();
    if (!token) return false;

    const globalEnv = globalThis as Record<string, unknown>;
    let eventEnv: Record<string, unknown> = {};
    try {
      // @ts-expect-error vinxi/http is resolved at runtime by TanStack Start
      const { getEvent } = await import("vinxi/http");
      const event = getEvent();
      eventEnv = (event?.context?.cloudflare?.env || event?.context?.env || {}) as Record<
        string,
        unknown
      >;
    } catch {
      // Use process/global environment when the request runtime has no Vinxi event.
    }
    const processEnv = typeof process !== "undefined" ? process.env : undefined;
    const supabaseUrl =
      eventEnv.SUPABASE_URL ||
      (globalEnv.env as Record<string, unknown> | undefined)?.SUPABASE_URL ||
      (globalEnv.__env__ as Record<string, unknown> | undefined)?.SUPABASE_URL ||
      globalEnv.SUPABASE_URL ||
      processEnv?.SUPABASE_URL ||
      "https://ueazjqvxjlppgtkhcmut.supabase.co";
    const anonKey =
      eventEnv.SUPABASE_PUBLISHABLE_KEY ||
      eventEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
      (globalEnv.env as Record<string, unknown> | undefined)?.SUPABASE_PUBLISHABLE_KEY ||
      (globalEnv.__env__ as Record<string, unknown> | undefined)?.SUPABASE_PUBLISHABLE_KEY ||
      globalEnv.SUPABASE_PUBLISHABLE_KEY ||
      processEnv?.SUPABASE_PUBLISHABLE_KEY ||
      processEnv?.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (typeof supabaseUrl !== "string" || typeof anonKey !== "string" || !anonKey) return false;
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: String(anonKey) },
    });
    if (!userRes.ok) return false;
    const user = (await userRes.json()) as { id?: string };
    if (!user?.id) return false;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: role } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();
    // Never authorize from user_metadata: Supabase user metadata is user-editable.
    return !!role;
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/game/leaderboard")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        try {
          const scores = await readBoard();
          const privileged = await isAdminRequest(request);
          const out = formatScores(scores, privileged);
          return new Response(JSON.stringify({ scores: out }), {
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        } catch (e) {
          console.error("[game leaderboard] Failed to load scores:", e);
          return new Response(JSON.stringify({ scores: [], error: "Could not load scores" }), {
            status: 500,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }
      },
      POST: async ({ request }) => {
        try {
          let body: unknown;
          try {
            body = await request.json();
          } catch {
            return new Response(JSON.stringify({ error: "invalid" }), {
              status: 400,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
          const parsed = z
            .object({
              score: z.number().int().safe().nonnegative(),
              telegram: z.object({
                id: z.number().int().positive().safe(),
                first_name: z.string().max(64).nullable().optional(),
                last_name: z.string().max(64).nullable().optional(),
                username: z.string().max(64).nullable().optional(),
                photo_url: z.string().max(512).nullable().optional(),
                auth_date: z.number().int().positive().safe(),
                hash: z.string().regex(/^[a-f0-9]{64}$/i),
              }),
            })
            .safeParse(body);
          if (!parsed.success) {
            return new Response(JSON.stringify({ error: "invalid" }), {
              status: 400,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
          const botToken = await getGameBotToken();
          if (!botToken) {
            return new Response(JSON.stringify({ error: "Leaderboard authentication unavailable" }), {
              status: 503,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
          if (!(await verifyTelegramUser(parsed.data.telegram, botToken))) {
            return new Response(JSON.stringify({ error: "unauthorized" }), {
              status: 401,
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
          const { score, telegram } = parsed.data;
          const name = (telegram.first_name || telegram.username || "Игрок").trim().slice(0, 20);
          const telegram_id = telegram.id;
          const telegram_username = telegram.username?.trim().replace(/^@+/, "");
          const telegram_first_name = telegram.first_name?.trim();
          const telegram_photo_url = telegram.photo_url?.trim();
          const scores = await readBoard();
          const existing =
            telegram_id !== undefined ? scores.find((s) => s.tg_id === telegram_id) : undefined;
          // Keep the best score, but refresh the player's current Telegram name/contact metadata.
          if (existing && existing.score >= score) {
            const refreshed = scores.map((entry) =>
              entry.tg_id === telegram_id
                ? {
                    ...entry,
                    name,
                    tg_username: telegram_username ?? entry.tg_username,
                    tg_first_name: telegram_first_name ?? entry.tg_first_name,
                    tg_photo_url: telegram_photo_url ?? entry.tg_photo_url,
                  }
                : entry,
            );
            await writeBoard(refreshed);
            const top = formatScores(refreshed, false);
            return new Response(JSON.stringify({ scores: top }), {
              headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
            });
          }
          const filtered =
            telegram_id !== undefined ? scores.filter((s) => s.tg_id !== telegram_id) : scores;
          filtered.push({
            name,
            score,
            date: new Date().toISOString(),
            tg_id: telegram_id,
            tg_username: telegram_username,
            tg_first_name: telegram_first_name,
            tg_photo_url: telegram_photo_url,
          });
          const trimmed = filtered.sort((a, b) => b.score - a.score).slice(0, 15);
          await writeBoard(trimmed);
          const top = formatScores(trimmed, false);
          return new Response(JSON.stringify({ scores: top }), {
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        } catch (e) {
          console.error("[game leaderboard] Failed to submit score:", e);
          return new Response(JSON.stringify({ error: "Could not submit score" }), {
            status: 500,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
          });
        }
      },
    },
  },
});
