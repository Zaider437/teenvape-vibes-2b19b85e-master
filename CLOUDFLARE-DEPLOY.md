# Деплой игры/сайта на Cloudflare Workers

Проект уже собран под Cloudflare: Nitro в `@lovable.dev/vite-tanstack-config` по умолчанию
строит **cloudflare worker** (см. `.output/server/index.mjs` + `wrangler` в dev-log).

## Важное понимание

«Отдельно перекинуть сервер игры на Cloudflare» — сервер игры это не отдельный сервис,
а серверные роуты того же TanStack Start приложения (`/game/leaderboard`,
`/game/telegram-config`, `/game/event-config`). Они деплоятся **вместе с сайтом** одним
Worker'ом. Разносить их на отдельный Worker не нужно — иначе пришлось бы настраивать
CORS и отдельный секрет бот-токена. Статика игры (`public/game/*`) раздаётся Cloudflare
автоматически из того же воркера.

## Шаги деплоя

1. Установить wrangler (уже в node_modules):
   ```
   npx wrangler login
   ```

2. Собрать:
   ```
   npm run build
   ```
   Результат: `.output/server/index.mjs` (worker) + `.output/public/` (статика).

3. Создать `wrangler.jsonc` в корне (если его создаёт Nitro — правьте его):
   ```jsonc
   {
     "name": "teenvape-vibes",
     "main": ".output/server/index.mjs",
     "compatibility_date": "2026-01-01",
     "compatibility_flags": ["nodejs_compat"],
     "assets": { "directory": ".output/public" },
     "vars": {
       "SUPABASE_URL": "https://ueazjqvxjlppgtkhcmut.supabase.co",
       "VITE_SUPABASE_URL": "https://ueazjqvxjlppgtkhcmut.supabase.co",
       "TELEGRAM_GAME_BOT_USERNAME": "gameeventlove_bot"
     },
     // Секреты — только через CLI, НЕ в файле:
     // npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
     // npx wrangler secret put SUPABASE_SECRET_KEY
     // npx wrangler secret put TELEGRAM_GAME_BOT_TOKEN
     // npx wrangler secret put ADMIN_PASSWORD_SEED
   }
   ```

4. Залить секреты (один раз):
   ```
   npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
   npx wrangler secret put SUPABASE_SECRET_KEY
   npx wrangler secret put TELEGRAM_GAME_BOT_TOKEN
   npx wrangler secret put ADMIN_PASSWORD_SEED
   ```

5. Деплой:
   ```
   npx wrangler deploy
   ```

6. Домен: в Cloudflare Dashboard → Workers → teenvape-vibes → Settings → Domains & Routes
   привяжите свой домен. SSL включится автоматически.

## Проверка совместимости с сайтом

После деплоя проверить руками:
- `https://<домен>/game` — игра открывается в iframe
- `https://<домен>/game/leaderboard` — возвращает `{"scores":[...]}`
- `https://<домен>/game/event-config` — возвращает настройки ивента и призы
- Telegram Login Widget: домен должен быть добавлен у @BotFather (/setdomain), иначе
  кнопка входа не появится.

## Почему лидерборд уже в Supabase

Лидерборд **уже хранится в Supabase** — в таблице `app_settings`, ключ
`game_leaderboard` (см. `src/routes/game/leaderboard.ts`, функции `readBoard/writeBoard`
через `supabaseAdmin`). Отдельно переносить в новую таблицу не требуется: запись
атомарная (одна строка), читается на сервере с service-ключом, имена игроков хранятся
внутри JSON и не сбрасываются между сессиями. Если позже захотите вынести в отдельную
таблицу `game_scores` (удобнее для SQL-запросов/аналитики) — достаточно заменить
`readBoard/writeBoard` на `select/insert` в той же таблице Supabase.
