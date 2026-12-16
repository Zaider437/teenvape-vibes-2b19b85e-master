import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

// In-memory cache to store orders and make the cancellation page fully functional without Supabase!
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ordersCache = new Map<string, any>();

function getEnv(key: string): string | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = globalThis as any;
  if (key === "TELEGRAM_API_KEY") {
    return (
      g.TELEGRAM_API_KEY ||
      g.env?.TELEGRAM_API_KEY ||
      g.__env__?.TELEGRAM_API_KEY ||
      process.env.TELEGRAM_API_KEY
    );
  }
  if (key === "TELEGRAM_CHAT_ID") {
    return (
      g.TELEGRAM_CHAT_ID ||
      g.env?.TELEGRAM_CHAT_ID ||
      g.__env__?.TELEGRAM_CHAT_ID ||
      process.env.TELEGRAM_CHAT_ID
    );
  }
  if (key === "SMTP_HOST") {
    return g.SMTP_HOST || g.env?.SMTP_HOST || g.__env__?.SMTP_HOST || process.env.SMTP_HOST;
  }
  if (key === "SMTP_PORT") {
    return g.SMTP_PORT || g.env?.SMTP_PORT || g.__env__?.SMTP_PORT || process.env.SMTP_PORT;
  }
  if (key === "SMTP_USER") {
    return g.SMTP_USER || g.env?.SMTP_USER || g.__env__?.SMTP_USER || process.env.SMTP_USER;
  }
  if (key === "SMTP_PASS") {
    return g.SMTP_PASS || g.env?.SMTP_PASS || g.__env__?.SMTP_PASS || process.env.SMTP_PASS;
  }
  if (key === "NOTIFY_EMAIL") {
    return (
      g.NOTIFY_EMAIL || g.env?.NOTIFY_EMAIL || g.__env__?.NOTIFY_EMAIL || process.env.NOTIFY_EMAIL
    );
  }
  return undefined;
}

const itemSchema = z.object({
  id: z.string(),
  name: z.string(),
  price: z.number(),
  qty: z.number().int().positive(),
  flavor: z.string().nullable().optional(),
  cost_price: z.number().nonnegative().optional().nullable(),
});

const orderSchema = z.object({
  customer_name: z.string().trim().min(1).max(120),
  customer_phone: z.string().trim().min(5).max(40),
  customer_address: z.string().trim().min(3).max(500),
  customer_note: z.string().trim().max(1000).optional().nullable(),
  items: z.array(itemSchema).min(1).max(50),
  total_amount: z.number().nonnegative().max(400),
  origin: z.string().optional(),
  // Ключ идемпотентности: один и тот же ключ не создаёт второй заказ.
  idempotency_key: z.string().trim().min(8).max(100).optional(),
});

/**
 * SQL-миграция для атомарного создания заказа находится в
 * supabase/migrations/20260101000000_order_atomic_rpc.sql:
 *  - RPC create_order_with_stock: проверка остатка + списание + вставка заказа
 *    в одной транзакции (защита от пересорта при параллельных заказах);
 *  - unique-ограничение на orders.idempotency_key (идемпотентность);
 *  - таблица order_notification_log (журнал попыток доставки уведомлений).
 */

interface ServerContext {
  cloudflare?: {
    env?: Record<string, string>;
  };
  env?: Record<string, string>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// В этом файле много работы с динамическими ответами Supabase/Cloudflare env.
export const createOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) => orderSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as ServerContext;
    console.log("[createOrder] context keys:", Object.keys(ctx || {}));
    console.log("[createOrder] context.cloudflare keys:", Object.keys(ctx?.cloudflare || {}));
    console.log("[createOrder] context.env keys:", Object.keys(ctx?.env || {}));
    console.log(
      "[createOrder] globalThis keys:",
      Object.keys(globalThis).filter(
        (k) => k.includes("TELEGRAM") || k.includes("env") || k.includes("process"),
      ),
    );

    const env = ctx?.cloudflare?.env || ctx?.env || {};
    const notifyEmail = env.NOTIFY_EMAIL || getEnv("NOTIFY_EMAIL") || "375333631370moroz@gmail.com";

    const request = getRequest();
    const clientIp = request?.headers.get("cf-connecting-ip") || undefined;
    const userAgent = request?.headers.get("user-agent") || undefined;
    // Authoritative product catalog lookup by ID.
    // ВАЖНО: при недоступности каталога заказ ОТКЛОНЯЕТСЯ — клиентские
    // name/price/value не используются, чтобы исключить ценовую атаку.
    const itemIds = data.items.map((i) => i.id).filter(Boolean);
    let dbProducts: any[] = [];
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: prods, error: pErr } = await supabaseAdmin
        .from("products" as any)
        .select("*")
        .in("id", itemIds);
      if (!pErr && prods && prods.length > 0) {
        dbProducts = prods;
      }
    } catch (e) {
      console.warn("[createOrder] direct Supabase query failed", e);
    }

    if (dbProducts.length === 0) {
      try {
        const { fetchProducts } = await import("./products");
        dbProducts = (await fetchProducts()).map((p) => ({
          id: p.id,
          name: p.name,
          brand: p.brand,
          category: p.category,
          price: p.price,
          old_price: (p as any).old_price ?? null,
          stock_quantity: p.stock_quantity ?? 0,
          flavor: p.flavor ?? null,
        }));
      } catch (e) {
        console.warn("[createOrder] fallback fetchProducts failed", e);
      }
    }

    if (dbProducts.length === 0) {
      return {
        error:
          "Каталог временно недоступен, заказ не может быть проверен. Попробуйте ещё раз через пару минут.",
      };
    }

    let discounts: Record<string, number> = {};
    let discountsMod: any = null;
    try {
      discountsMod = await import("./discounts");
      discounts = await discountsMod.readProductDiscounts();
    } catch (e) {
      console.warn("[createOrder] failed to read discounts", e);
    }

    const byId = new Map(
      dbProducts.map((p) => {
        const base = p.old_price != null ? Number(p.old_price) : Number(p.price);
        const discCandidate = p.old_price != null ? Number(p.price) : (discounts[p.id] ?? null);
        const eff = discountsMod
          ? discountsMod.getEffectivePrice(base, discCandidate)
          : { price: base, oldPrice: null, discountPercent: null };
        return [
          p.id,
          {
            id: p.id,
            name: p.name,
            brand: p.brand || "",
            category: p.category || "",
            price: eff.price,
            old_price: eff.oldPrice,
            discount_percent: eff.discountPercent,
            stock_quantity: p.stock_quantity ?? 0,
            flavor: p.flavor || null,
            cost_price: p.cost_price ?? null,
          },
        ];
      }),
    );

    const trustedItems = data.items.map((i) => {
      const product = byId.get(i.id);
      if (!product) {
        console.warn(`[order] Product not found in catalog: ${i.id}. Rejecting order item.`);
        throw new Error(
          `Товар недоступен в каталоге и заказ не может быть принят: ${i.name || i.id}`,
        );
      }
      return {
        id: product.id,
        name: product.name,
        brand: product.brand,
        category: product.category,
        price: product.price,
        old_price: product.old_price,
        discount_percent: product.discount_percent,
        qty: i.qty,
        flavor: product.flavor || null,
        cost_price: product.cost_price ?? null,
      };
    });
    const trustedTotal = Number(
      trustedItems.reduce((sum, i) => sum + i.price * i.qty, 0).toFixed(2),
    );

    if (!Number.isFinite(trustedTotal) || trustedTotal > 400) {
      return {
        error: `Сумма заказа превышает лимит 400 BYN. Текущая сумма: ${trustedTotal.toFixed(2)} BYN.`,
      };
    }

    // Идемпотентный ключ: повторная отправка того же заказа не создаёт дубликат.
    const idempotencyKey =
      data.idempotency_key?.trim() ||
      `${data.customer_name}:${data.customer_address}:${trustedItems.map((i) => `${i.id}x${i.qty}`).join("|")}:${Math.floor(Date.now() / 1000 / 30)}`;

    const orderId = crypto.randomUUID();

    const orderData = {
      id: orderId,
      customer_name: data.customer_name,
      customer_phone: data.customer_phone,
      customer_address: data.customer_address,
      customer_note: data.customer_note,
      items: trustedItems.map((i) => ({
        id: i.id,
        name: i.name,
        brand: i.brand,
        category: i.category,
        qty: i.qty,
        price: i.price,
        old_price: i.old_price ?? null,
        discount_percent: i.discount_percent ?? null,
        flavor: i.flavor,
      })),
      total_amount: trustedTotal,
      status: "new" as const,
      created_at: new Date().toISOString(),
      client_ip: clientIp,
      user_agent: userAgent,
    };

    const cancellationToken = crypto.randomUUID();

    // Save the order details in our in-memory cache so the cancellation page can load them!
    ordersCache.set(cancellationToken, { ...orderData, cancellation_token: cancellationToken });

    // Persist the order atomically: остаток проверяется и списывается в той же
    // транзакции, что и вставка заказа (RPC create_order_with_stock). Это
    // исключает пересорт при параллельных заказах. Фолбэк — старый путь.
    let orderPersisted = false;
    let stockShortage: string | null = null;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const rpcRes: any = await (supabaseAdmin as any).rpc("create_order_with_stock", {
        p_order: {
          id: orderId,
          customer_name: data.customer_name,
          customer_phone: data.customer_phone,
          customer_address: data.customer_address,
          customer_note: data.customer_note ?? null,
          items: orderData.items,
          total_amount: trustedTotal,
          cancellation_token: cancellationToken,
          client_ip: clientIp ?? null,
          user_agent: userAgent ?? null,
          idempotency_key: idempotencyKey,
        },
      });
      if (rpcRes.error) {
        console.error("[order] atomic create failed, falling back:", rpcRes.error);
        // Fallback: прежняя схема (insert + отдельное списание).
        const { error: insertError } = await supabaseAdmin.from("orders" as any).insert({
          id: orderId,
          customer_name: data.customer_name,
          customer_phone: data.customer_phone,
          customer_address: data.customer_address,
          customer_note: data.customer_note,
          items: orderData.items,
          total_amount: trustedTotal,
          status: "new",
          cancellation_token: cancellationToken,
          client_ip: clientIp,
          user_agent: userAgent,
          idempotency_key: idempotencyKey,
        });
        if (insertError) {
          if ((insertError as any).code === "23505") {
            return { error: "Этот заказ уже был создан (повторная отправка)." };
          }
          console.error("[order] Failed to persist order to Supabase:", insertError);
        } else {
          orderPersisted = true;
        }
      } else {
        const rpcData = rpcRes.data;
        if (rpcData && rpcData.ok === false) {
          stockShortage = rpcData.error || "Недостаточно товара на складе";
        } else {
          orderPersisted = true;
          if (rpcData?.id) {
            // заказ уже существовал (идемпотентный повтор)
            if (rpcData.existing) {
              return {
                id: rpcData.id,
                emailSent: false,
                telegramSent: true,
                orderPersisted: true,
                cancellationToken: rpcData.cancellation_token ?? cancellationToken,
                warning:
                  "Этот заказ уже был принят ранее — повторная отправка не создала новый заказ.",
              };
            }
          }
        }
      }
    } catch (err) {
      console.error("[order] Failed to persist order to Supabase:", err);
    }

    if (stockShortage) {
      return { error: stockShortage };
    }

    // Build cancellation link from the request origin or fallback
    let cancelUrl: string | undefined;
    let clientOrigin = "https://vape-vibe.lovable.app";
    try {
      if (data.origin && !data.origin.includes("zaider437-teenvape-vibes-2b19b85e.workers.dev")) {
        clientOrigin = data.origin;
      }
      cancelUrl = `${clientOrigin}/order-cancel?token=${cancellationToken}`;
    } catch (err) {
      console.warn("[order] could not build cancel URL from request", err);
    }

    // Send email notification via external email API (Cloudflare Workers compatible).
    // Set EMAIL_API_URL in wrangler.toml [vars] to enable email sending.
    let emailSent = false;
    try {
      const emailApiUrl = env.EMAIL_API_URL || getEnv("EMAIL_API_URL");
      if (emailApiUrl) {
        const html = `<h1>New Order LoveVape #${orderData.id.slice(0, 8)}</h1>
<p>Customer: ${data.customer_name}</p>
<p>Phone: ${data.customer_phone}</p>
<p>Address: ${data.customer_address}</p>
${data.customer_note ? `<p>Note: ${data.customer_note}</p>` : ""}
<p>Items:</p>
<ul>${trustedItems.map((i) => `<li>${i.name} ${i.brand ? `(${i.brand})` : ""}${i.flavor ? `, ${i.flavor}` : ""} × ${i.qty} — ${(i.price * i.qty).toFixed(2)} BYN</li>`).join("")}</ul>
<p><strong>Total: ${trustedTotal.toFixed(2)} BYN</strong></p>
<p>Cancel: <a href="${cancelUrl || "#"}">${cancelUrl || "#"}</a></p>`;
        const emailRes = await fetch(emailApiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: notifyEmail,
            subject: `🔥 Новый заказ LoveVape #${orderData.id.slice(0, 8)}`,
            html,
          }),
          signal: AbortSignal.timeout(6000),
        });
        emailSent = emailRes.ok;
        if (!emailRes.ok) {
          console.warn("[order] email API returned", emailRes.status, await emailRes.text());
        }
      } else {
        console.warn("[order] EMAIL_API_URL not configured, skipping email notification");
      }
    } catch (err) {
      console.warn("[order] email send skipped:", err);
    }

    // Telegram delivery is part of accepting an order: do not report success when it fails.
    let telegramSent = false;
    try {
      telegramSent = await sendTelegramNotification({
        orderId: orderData.id,
        customerName: data.customer_name,
        customerPhone: data.customer_phone,
        customerAddress: data.customer_address,
        customerNote: data.customer_note,
        items: trustedItems,
        total: trustedTotal,
        cancelUrl,
        origin: clientOrigin,
        env,
      });
    } catch (err) {
      console.error("[order] telegram notification failed:", err);
    }
    if (orderPersisted) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // Журнал попыток доставки уведомлений (для ретрая из админки).
        try {
          await supabaseAdmin.from("order_notification_log" as any).insert({
            order_id: orderId,
            channel: "telegram",
            success: telegramSent,
            detail: telegramSent ? null : "sendTelegramNotification returned false",
          });
        } catch (logErr) {
          console.warn("[order] notification log insert failed:", logErr);
        }
        if (!telegramSent) {
          console.error("[order] Telegram delivery failed for order", orderId);
          const { error: statusError } = await supabaseAdmin
            .from("orders" as any)
            .update({ status: "notification_failed" })
            .eq("id", orderId)
            .neq("status", "cancelled");
          if (statusError) {
            console.error("[order] Failed to record Telegram delivery failure:", statusError);
          }
        } else {
          const { error: updateError } = await supabaseAdmin
            .from("orders" as any)
            .update({ email_sent: emailSent })
            .eq("id", orderId);
          if (updateError)
            console.warn("[order] Failed to update notification state:", updateError);
          try {
            await supabaseAdmin.from("order_notification_log" as any).insert({
              order_id: orderId,
              channel: "email",
              success: emailSent,
              detail: emailSent ? null : "email API returned failure",
            });
          } catch (logErr) {
            console.warn("[order] notification log insert failed:", logErr);
          }
        }
      } catch (err) {
        console.warn("[order] notification state update failed:", err);
      }
    }

    // Списание склада ТОЛЬКО в fallback-пути: основной путь уже списал склад
    // атомарно в RPC create_order_with_stock, повторное списание давало бы
    // двойное уменьшение остатка.
    if (!orderPersisted) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        for (const item of trustedItems) {
          const { error: decErr } = await (supabaseAdmin as any).rpc("decrement_product_stock", {
            p_product_id: item.id,
            p_qty: item.qty,
            p_reason: "order",
            p_order_id: orderData.id,
            p_note: `списание по заказу №${String(orderData.id).slice(0, 8)}`,
          });
          if (decErr) {
            console.warn(
              "[order] atomic decrement failed, falling back to read-then-write:",
              decErr,
            );
            const { data: fresh } = await supabaseAdmin
              .from("products" as any)
              .select("stock_quantity")
              .eq("id", item.id)
              .single();
            const currentQty = Number((fresh as any)?.stock_quantity ?? 0);
            const newQty = Math.max(0, currentQty - item.qty);
            await supabaseAdmin
              .from("products" as any)
              .update({
                stock_quantity: newQty,
                ...(newQty === 0 ? { is_active: false } : {}),
              })
              .eq("id", item.id);
          }
        }
      } catch (err) {
        console.warn("[order] stock decrement failed:", err);
      }
    }

    try {
      const { invalidateProductsCache } = await import("./products");
      invalidateProductsCache();
    } catch (err) {
      console.warn("[order] cache invalidation failed:", err);
    }

    return {
      id: orderData.id,
      emailSent,
      telegramSent,
      orderPersisted,
      cancellationToken,
      ...(telegramSent
        ? {}
        : {
            warning:
              "Заказ сохранён, но уведомление не дошло до Telegram. Свяжитесь с нами напрямую.",
          }),
    };
  });

// Send order notification to Telegram (best-effort, non-blocking failure)
export async function sendTelegramNotificationForOrder(params: {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNote?: string | null;
  items: Array<{
    name: string;
    brand?: string;
    category?: string;
    qty: number;
    price?: number;
    flavor?: string | null;
  }>;
  total: number;
  cancelUrl?: string;
  env?: any;
}) {
  return sendTelegramNotification({
    orderId: params.orderId,
    customerName: params.customerName,
    customerPhone: params.customerPhone,
    customerAddress: params.customerAddress,
    customerNote: params.customerNote,
    items: params.items.map((i) => ({
      name: i.name,
      brand: i.brand || "",
      category: i.category || "",
      qty: i.qty,
      price: Number(i.price) || 0,
      flavor: i.flavor ?? null,
    })),
    total: params.total,
    cancelUrl: params.cancelUrl,
    env: params.env || (globalThis as any).env || {},
  });
}

async function sendTelegramNotification(params: {
  orderId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNote?: string | null;
  items: Array<{
    name: string;
    brand: string;
    category: string;
    qty: number;
    price: number;
    old_price?: number | null;
    discount_percent?: number | null;
    flavor?: string | null;
  }>;
  total: number;
  cancelUrl?: string;
  origin?: string;
  env?: any;
}) {
  const tgKey = params.env?.TELEGRAM_API_KEY || getEnv("TELEGRAM_API_KEY");
  const chatId = (params.env?.TELEGRAM_CHAT_ID || getEnv("TELEGRAM_CHAT_ID"))?.trim();
  if (!tgKey || !chatId) {
    console.error("[order] telegram notification skipped: missing tgKey or chatId", {
      tgKey: !!tgKey,
      chatId: !!chatId,
    });
    return false;
  }

  const note =
    params.customerNote && params.customerNote.trim()
      ? params.customerNote
      : "... не определен ...";
  const itemsHtml = params.items
    .map((i) => {
      const discountNote =
        i.old_price != null && i.old_price > i.price
          ? ` (скидка, было ${i.old_price.toFixed(2)} BYN)`
          : "";
      return `• ${escapeHtml(categoryLabel(i.category))}: ${escapeHtml(i.name)} (${escapeHtml(i.brand)})${i.flavor ? `, вкус: ${escapeHtml(i.flavor)}` : ""}; ${i.qty} шт. по ${i.price.toFixed(2)} BYN${discountNote} — ${(i.price * i.qty).toFixed(2)} BYN`;
    })
    .join("\n");

  const lines = [
    `🔥 <b>Новый заказ</b> #${escapeHtml(params.orderId.slice(0, 8))}`,
    `👤 ID в Telegram: ${escapeHtml(params.customerName)}`,
    `📍 Время встречи: ${escapeHtml(params.customerAddress)}`,
    `📝 Комментарий: ${escapeHtml(note)}`,
    ``,
    `🛒 <b>Состав заявки:</b>`,
    itemsHtml,
    ``,
    `💰 <b>Итого: ${params.total.toFixed(2)} BYN (${params.items.reduce((sum, i) => sum + i.qty, 0)} шт.)</b>`,
  ];

  // Отмена доступна только через кнопку Telegram ниже; ссылку в тексте заказа не показываем.
  // Фото товаров в уведомлениях Telegram не отправляем.

  // Always send the main order text message
  try {
    const bodyPayload: any = {
      chat_id: chatId,
      text: lines.join("\n"),
      parse_mode: "HTML",
    };

    if (params.cancelUrl) {
      bodyPayload.reply_markup = {
        inline_keyboard: [
          [
            {
              text: "❌ Отменить заказ",
              url: params.cancelUrl,
            },
          ],
        ],
      };
    }

    for (let attempt = 1; attempt <= 3; attempt++) {
      const textController = new AbortController();
      const textTimeout = setTimeout(() => textController.abort(), 8000);
      try {
        const textRes = await fetch(`https://api.telegram.org/bot${tgKey}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
          signal: textController.signal,
        });
        const telegramResult = await textRes.json().catch(() => null);
        if (isTelegramSendSuccessful(textRes.ok, telegramResult)) return true;

        console.error("[order] telegram send failed", {
          attempt,
          status: textRes.status,
          errorCode: telegramResult?.error_code,
          description: telegramResult?.description || "Invalid or empty Telegram API response",
        });
        const retryable = textRes.status === 429 || textRes.status >= 500;
        if (!retryable || attempt === 3) return false;
        const retryAfter = Number(telegramResult?.parameters?.retry_after);
        await new Promise((resolve) =>
          setTimeout(resolve, retryAfter > 0 ? retryAfter * 1000 : attempt * 500),
        );
      } catch (err) {
        console.warn(`[order] telegram request attempt ${attempt} failed:`, err);
        if (attempt === 3) return false;
        await new Promise((resolve) => setTimeout(resolve, attempt * 500));
      } finally {
        clearTimeout(textTimeout);
      }
    }
    return false;
  } catch (err) {
    console.warn("[order] telegram fetch failed or timed out", err);
    return false;
  }
}

async function sendTelegramCancellationNotification(params: {
  orderId: string;
  customerName: string;
  customerAddress: string;
  items: Array<{
    name: string;
    brand?: string;
    category?: string;
    qty: number;
    price?: number;
    flavor?: string | null;
  }>;
  total?: number;
  env?: any;
}) {
  const tgKey = params.env?.TELEGRAM_API_KEY || getEnv("TELEGRAM_API_KEY");
  const chatId = (params.env?.TELEGRAM_CHAT_ID || getEnv("TELEGRAM_CHAT_ID"))?.trim();
  if (!tgKey || !chatId) {
    console.error("[cancelOrder] Telegram notification skipped: missing bot token or chat ID");
    return false;
  }

  const itemsHtml = (params.items || [])
    .map(
      (i) =>
        `• ${categoryLabel(i.category)}: ${escapeHtml(i.name)}${i.brand ? ` (${escapeHtml(i.brand)})` : ""}${i.flavor ? `, вкус: ${escapeHtml(i.flavor)}` : ""}; ${i.qty} шт.`,
    )
    .join("\n");

  const lines = [
    `❌ <b>Заказ отменён</b> #${escapeHtml(params.orderId.slice(0, 8))}`,
    `👤 ID в Telegram: ${escapeHtml(params.customerName)}`,
    `📍 Время встречи: ${escapeHtml(params.customerAddress)}`,
    ``,
    `🛒 <b>Состав отменённой заявки:</b>`,
    itemsHtml || "• Состав не указан",
    ``,
    `💰 <b>Сумма отмены: ${Number(params.total || 0).toFixed(2)} BYN (${(params.items || []).reduce((sum, i) => sum + i.qty, 0)} шт.)</b>`,
    `♻️ <i>Товар автоматически возвращён в админку и снова доступен.</i>`,
  ];

  try {
    const res = await fetch(`https://api.telegram.org/bot${tgKey}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join("\n"),
        parse_mode: "HTML",
      }),
      signal: AbortSignal.timeout(6000),
    });
    const telegramResult = await res.json().catch(() => null);
    if (!res.ok || !telegramResult?.ok) {
      console.error("[cancelOrder] telegram cancel notification failed", {
        status: res.status,
        errorCode: telegramResult?.error_code,
        description: telegramResult?.description || "Invalid or empty Telegram API response",
      });
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[cancelOrder] telegram cancel notification failed:", err);
    return false;
  }
}

function categoryLabel(category?: string | null): string {
  switch ((category || "").toLowerCase()) {
    case "disposable":
      return "Одноразка";
    case "liquid":
      return "Жидкость";
    case "device":
      return "Устройство";
    case "consumable":
      return "Расходник";
    case "snus":
      return "Снюс";
    default:
      return category?.trim() || "Товар";
  }
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isTelegramSendSuccessful(httpOk: boolean, response: unknown): boolean {
  return (
    httpOk &&
    typeof response === "object" &&
    response !== null &&
    (response as { ok?: unknown }).ok === true
  );
}

const tokenSchema = z.object({ token: z.string().min(1) });

export const getOrderByToken = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: order, error } = await supabaseAdmin
        .from("orders" as any)
        .select("*")
        .eq("cancellation_token", data.token)
        .maybeSingle();

      if (!error && order) {
        const o = order as any;
        return {
          id: o.id,
          customer_name: o.customer_name,
          customer_address: o.customer_address,
          customer_note: o.customer_note,
          items: typeof o.items === "string" ? JSON.parse(o.items) : o.items,
          total_amount: o.total_amount,
          status: o.status,
          created_at: o.created_at,
        };
      }
    } catch (err) {
      console.warn("[getOrderByToken] Failed to fetch from Supabase, falling back to cache", err);
    }

    const order = ordersCache.get(data.token);
    if (order) {
      return {
        id: order.id,
        customer_name: order.customer_name,
        customer_address: order.customer_address,
        customer_note: order.customer_note,
        items: order.items,
        total_amount: order.total_amount,
        status: order.status,
        created_at: order.created_at,
      };
    }

    return null;
  });

export const cancelOrder = createServerFn({ method: "POST" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    let orderToCancel: any = null;

    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data: order, error } = await supabaseAdmin
        .from("orders" as any)
        .select("*")
        .eq("cancellation_token", data.token)
        .maybeSingle();

      if (!error && order) {
        orderToCancel = order;
      }
    } catch (err) {
      console.warn("[cancelOrder] Failed to fetch order from Supabase, falling back to cache", err);
    }

    if (!orderToCancel) {
      orderToCancel = ordersCache.get(data.token);
    }

    if (!orderToCancel) {
      return { success: false, error: "Заказ не найден" };
    }

    if (orderToCancel.status === "cancelled") {
      return { success: true, alreadyCancelled: true };
    }

    // Mark the order as cancelled FIRST, so the same cancellation link cannot be
    // used twice (previously the status was updated after the stock restore, and a
    // failed status update allowed stock to be refunded repeatedly).
    let statusUpdated = false;
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: updatedRows, error: statusErr } = await supabaseAdmin
        .from("orders" as any)
        .update({ status: "cancelled" })
        .eq("cancellation_token", data.token)
        .neq("status", "cancelled")
        .select("id");
      if (statusErr) {
        console.warn("[cancelOrder] Failed to update status in Supabase:", statusErr);
      } else if (Array.isArray(updatedRows) && updatedRows.length === 0) {
        // Order was already cancelled in the DB (another request got here first).
        return { success: true, alreadyCancelled: true };
      } else {
        statusUpdated = true;
      }
    } catch (err) {
      console.warn("[cancelOrder] Failed to update status in Supabase:", err);
    }

    // In-memory fallback for orders that were never persisted to Supabase.
    if (!statusUpdated) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: dbOrder } = await supabaseAdmin
          .from("orders" as any)
          .select("status")
          .eq("cancellation_token", data.token)
          .maybeSingle();
        if (dbOrder && (dbOrder as any).status === "cancelled") {
          return { success: true, alreadyCancelled: true };
        }
        if (dbOrder) {
          statusUpdated = true;
        }
      } catch (err) {
        console.warn("[cancelOrder] status re-check failed:", err);
      }
    }

    const items =
      typeof orderToCancel.items === "string"
        ? JSON.parse(orderToCancel.items)
        : orderToCancel.items || [];

    // Sum quantities per product ID
    const qtyByProduct = new Map<string, number>();
    for (const i of items) {
      if (i.id) {
        qtyByProduct.set(i.id, (qtyByProduct.get(i.id) ?? 0) + (Number(i.qty) || 1));
      }
    }

    const productIds = Array.from(qtyByProduct.keys());

    // Restore stock and reactivate product if it was zero-stock.
    // Uses the atomic SQL function so concurrent cancels/restores cannot
    // overwrite each other (lost update).
    if (productIds.length > 0) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        for (const productId of productIds) {
          const returnQty = qtyByProduct.get(productId) ?? 0;
          if (returnQty > 0) {
            const { error: restoreErr } = await (supabaseAdmin as any).rpc(
              "restore_product_stock",
              {
                p_product_id: productId,
                p_qty: returnQty,
                p_reason: "order_cancel",
                p_order_id: orderToCancel.id,
                p_note: `возврат при отмене заказа №${String(orderToCancel.id).slice(0, 8)}`,
              },
            );
            if (restoreErr) {
              console.warn("[cancelOrder] atomic restore failed:", restoreErr);
            }
          }
        }
      } catch (err) {
        console.warn("[cancelOrder] Failed to restore stock:", err);
      }
    }

    try {
      const { invalidateProductsCache } = await import("./products");
      invalidateProductsCache();
    } catch (err) {
      console.warn("[cancelOrder] cache invalidation failed:", err);
    }

    const cached = ordersCache.get(data.token);
    if (cached) {
      cached.status = "cancelled";
      ordersCache.set(data.token, cached);
    }

    // Send Telegram cancellation notice
    try {
      await sendTelegramCancellationNotification({
        orderId: orderToCancel.id,
        customerName: orderToCancel.customer_name,
        customerAddress: orderToCancel.customer_address,
        items,
        total: orderToCancel.total_amount,
      });
    } catch (err) {
      console.warn("[cancelOrder] telegram cancel notification failed:", err);
    }

    return { success: true, alreadyCancelled: false };
  });

export const getMeetingTimes = createServerFn({ method: "GET" }).handler(async () => {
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

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin
      .from("admin_telegram_users" as any)
      .select("note")
      .eq("telegram_username", "__meeting_times__")
      .maybeSingle() as any);

    if (!error && data && data.note) {
      try {
        const parsed = JSON.parse(data.note);
        if (
          Array.isArray(parsed) &&
          parsed.length > 0 &&
          parsed.every((item) => typeof item === "string")
        ) {
          return parsed;
        }
      } catch (e) {
        console.error("Failed to parse meeting times:", e);
      }
    }
  } catch (e) {
    console.error("Failed to load meeting times:", e);
  }

  return defaults;
});

export const debugEnv = createServerFn({ method: "GET" }).handler(async ({ context }) => {
  const keys = {
    contextKeys: Object.keys(context || {}),
    cloudflareKeys: Object.keys((context as any)?.cloudflare || {}),
    cloudflareEnvKeys: Object.keys((context as any)?.cloudflare?.env || {}),
    envKeys: Object.keys((context as any)?.env || {}),
    processEnvKeys: [],
    globalThisKeys: Object.keys(globalThis).filter(
      (k) =>
        k.includes("TELEGRAM") ||
        k.includes("env") ||
        k.includes("process") ||
        k.includes("SUPABASE"),
    ),
    globalThisEnvKeys: Object.keys((globalThis as any).env || {}),
  };
  return keys;
});
export { getCategoryOrder } from "./admin.functions";
