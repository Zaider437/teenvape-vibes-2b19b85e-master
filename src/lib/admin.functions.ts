/* eslint-disable @typescript-eslint/no-explicit-any, no-empty */
// Файл работает с нетипизированными ответами Supabase.
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const adminCache = new Map<string, { expires: number }>();

/**
 * Удаляет картинку из Cloudinary только если на неё больше не ссылается ни один товар
 * (и никакая запись news). Раньше картинка удалялась безусловно, из-за чего она
 * «исчезала» у других товаров, использующих тот же URL.
 */
async function cleanupOrphanedImage(
  imageUrl: string | null | undefined,
  excludeProductId?: string,
): Promise<void> {
  if (!imageUrl) return;
  const { getCloudinaryPublicId, deleteCloudinaryImage } = await import("./cloudinary.server");
  const publicId = getCloudinaryPublicId(imageUrl);
  if (!publicId) return; // не Cloudinary — удалять нечего

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Товары с той же ссылкой
    let stillUsed = false;
    {
      const query = supabaseAdmin
        .from("products" as any)
        .select("id")
        .eq("image_url", imageUrl)
        .limit(1);
      if (excludeProductId) query.neq("id", excludeProductId);
      const { data, error } = await query;
      if (error) {
        console.warn("[cleanupOrphanedImage] products check failed, keeping image", error);
        return; // при ошибке безопаснее НЕ удалять
      }
      if (data && data.length > 0) stillUsed = true;
    }

    // Новости с той же ссылкой
    if (!stillUsed) {
      const { data, error } = await supabaseAdmin
        .from("news" as any)
        .select("id")
        .eq("image_url", imageUrl)
        .limit(1);
      if (!error && data && data.length > 0) stillUsed = true;
    }

    if (stillUsed) {
      console.log("[cleanupOrphanedImage] image still referenced, skipping delete", publicId);
      return;
    }

    await deleteCloudinaryImage(publicId);
  } catch (imageError) {
    console.warn("[cleanupOrphanedImage] cleanup failed", imageError);
  }
}

async function assertAdmin(context: { supabase: any; userId: string }) {
  const now = Date.now();
  const cached = adminCache.get(context.userId);
  if (cached && cached.expires > now) {
    return;
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let isAuthorized = false;

  // 1) Service-role read bypasses RLS (most reliable when service key is valid).
  try {
    const { data, error } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!error && data) {
      isAuthorized = true;
    } else if (error) {
      console.warn("[assertAdmin] Service-role role check failed", error);
    }
  } catch (e) {
    console.warn("[assertAdmin] Service-role role check failed", e);
  }

  // 2) User-scoped read works when RLS policy "Users can view their own roles" is present.
  if (!isAuthorized) {
    try {
      const { data, error } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId)
        .eq("role", "admin")
        .maybeSingle();
      if (!error && data) {
        isAuthorized = true;
      } else if (error) {
        console.warn("[assertAdmin] User-scoped role check failed", error);
      }
    } catch (e) {
      console.warn("[assertAdmin] User-scoped role check failed", e);
    }
  }

  // 3) has_role RPC (SECURITY DEFINER) as an extra fallback.
  if (!isAuthorized) {
    try {
      const { data, error } = await supabaseAdmin.rpc("has_role", {
        _user_id: context.userId,
        _role: "admin",
      });
      if (!error && data === true) {
        isAuthorized = true;
      } else if (error) {
        console.warn("[assertAdmin] has_role RPC failed", error);
      }
    } catch (e) {
      console.warn("[assertAdmin] has_role RPC failed", e);
    }
  }

  if (!isAuthorized) {
    try {
      const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(
        context.userId,
      );
      if (!userErr && userRes?.user) {
        const username = userRes.user.user_metadata?.telegram_username;
        if (username) {
          const { data: allowed, error: whitelistErr } = await supabaseAdmin.rpc(
            "is_admin_telegram_username",
            { _username: username },
          );
          if (!whitelistErr && allowed) {
            console.log(
              `[assertAdmin] Bypassed role check for whitelisted Telegram user: @${username}`,
            );
            isAuthorized = true;
          } else {
            console.warn("[assertAdmin] Telegram whitelist denied", {
              userId: context.userId,
              username,
              allowed,
              whitelistErr,
            });
          }
        } else {
          console.warn("[assertAdmin] No telegram_username in user_metadata", {
            userId: context.userId,
          });
        }
      } else {
        console.warn("[assertAdmin] getUserById failed", {
          userId: context.userId,
          userErr,
        });
      }
    } catch (e) {
      console.warn("[assertAdmin] Telegram whitelist fallback failed", e);
    }
  }

  // 4) Optional env allowlist (server-only). Useful when user_roles row is missing.
  if (!isAuthorized) {
    try {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const email = userRes?.user?.email?.toLowerCase().trim();
      const raw = (
        process.env.ADMIN_EMAILS ||
        process.env.ADMIN_EMAIL ||
        (globalThis as any).env?.ADMIN_EMAILS ||
        (globalThis as any).env?.ADMIN_EMAIL ||
        ""
      ).toString();
      const allow = raw
        .split(",")
        .map((v: string) => v.trim().toLowerCase())
        .filter(Boolean);
      if (email && allow.includes(email)) {
        isAuthorized = true;
      }
    } catch (e) {
      console.warn("[assertAdmin] Email allowlist fallback failed", e);
    }
  }

  // 5) user/app metadata role flag
  if (!isAuthorized) {
    try {
      const { data: userRes } = await supabaseAdmin.auth.admin.getUserById(context.userId);
      const u = userRes?.user as any;
      const role = u?.app_metadata?.role || u?.user_metadata?.role;
      const isAdminMeta = u?.app_metadata?.is_admin === true || u?.user_metadata?.is_admin === true;
      if (role === "admin" || isAdminMeta) isAuthorized = true;
    } catch (e) {
      console.warn("[assertAdmin] Metadata role fallback failed", e);
    }
  }

  if (isAuthorized) {
    adminCache.set(context.userId, { expires: now + 10 * 60 * 1000 });
    return;
  }

  throw new Error("Нет прав администратора");
}

const productSchema = z.object({
  id: z.string().optional().nullable(),
  slug: z.string().trim().min(1).max(1000),
  name: z.string().trim().min(1).max(1000),
  brand: z.string().trim().min(1).max(1000),
  category: z.string().trim().min(1).max(1000),
  subcategory: z.string().trim().max(1000).optional().nullable(),
  price: z.number().nonnegative(),
  flavor: z.string().trim().max(1000).optional().nullable(),
  puffs: z.string().trim().max(1000).optional().nullable(),
  volume: z.string().trim().max(1000).optional().nullable(),
  emoji: z.string().trim().min(1).max(100),
  color: z.string().trim().min(1).max(100),
  image_url: z.string().trim().max(2000).optional().nullable(),
  description: z.string().trim().max(4000).optional().nullable(),
  is_active: z.boolean(),
  sort_order: z.number().int(),
  stock_quantity: z.number().int().nonnegative(),
});

type ProductField =
  | "slug"
  | "name"
  | "brand"
  | "category"
  | "subcategory"
  | "price"
  | "flavor"
  | "puffs"
  | "volume"
  | "emoji"
  | "color"
  | "image_url"
  | "description"
  | "is_active"
  | "sort_order"
  | "stock_quantity";

function diffProductFields(
  oldData: Record<string, any>,
  newData: Record<string, any>,
): { field: string; oldValue: any; newValue: any }[] {
  const fields: ProductField[] = [
    "slug",
    "name",
    "brand",
    "category",
    "subcategory",
    "price",
    "flavor",
    "puffs",
    "volume",
    "emoji",
    "color",
    "image_url",
    "description",
    "is_active",
    "sort_order",
    "stock_quantity",
  ];
  const changes: { field: string; oldValue: any; newValue: any }[] = [];
  for (const f of fields) {
    const oldVal = oldData[f];
    const newVal = newData[f];
    if (oldVal !== newVal) {
      changes.push({ field: f, oldValue: oldVal, newValue: newVal });
    }
  }
  return changes;
}

async function logProductActivity(
  context: { supabase: any },
  payload: {
    product_id?: string | null;
    action: string;
    details: Record<string, any>;
    product_snapshot?: Record<string, any> | null;
  },
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("product_activity_log" as any).insert({
    product_id: payload.product_id || null,
    action: payload.action,
    details: payload.details,
    product_snapshot: payload.product_snapshot || null,
  });
}

export const adminListProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("products" as any)
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    const { getZombieSweetFlavorImage } = await import("./products");
    const { formatImageUrl, buildDescription, getSignedImageUrl } =
      await import("./product-helpers");
    const { readProductDiscounts } = await import("./discounts");
    const discounts = await readProductDiscounts();
    const mapped = await Promise.all(
      (data ?? []).map(async (p: any) => ({
        ...p,
        image_url: p.image_url,
        display_image_url:
          getZombieSweetFlavorImage(p) ||
          (await getSignedImageUrl(p.image_url)) ||
          formatImageUrl(p.image_url) ||
          null,
        description: buildDescription(p),
        is_active: p.is_active !== false,
        discount_price: discounts[p.id] ?? null,
      })),
    );
    return mapped;
  });

/** Установить/снять скидку на товар (цена со скидкой в BYN, null — убрать). */
export const adminSetProductDiscount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().trim().min(1),
        discountPrice: z.number().nonnegative().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { PRODUCT_DISCOUNTS_KEY, readProductDiscounts, invalidateDiscountsCache } =
      await import("./discounts");

    const map = { ...(await readProductDiscounts()) };
    if (data.discountPrice === null || data.discountPrice <= 0) {
      delete map[data.id];
    } else {
      map[data.id] = data.discountPrice;
    }

    const { error } = await supabaseAdmin
      .from("app_settings" as any)
      .upsert({ key: PRODUCT_DISCOUNTS_KEY, value: map });
    if (error) throw error;

    invalidateDiscountsCache();
    return { ok: true };
  });

export const adminUpsertProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => productSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let previousSnapshot: Record<string, any> | null = null;
    let changes: { field: string; oldValue: any; newValue: any }[] = [];

    if (data.id && data.id.trim() !== "") {
      const { data: existing, error: fetchError } = await supabaseAdmin
        .from("products" as any)
        .select("*")
        .eq("id", data.id)
        .single();
      if (!fetchError && existing) {
        previousSnapshot = existing as any;
        changes = diffProductFields(existing as any, data);
      }
    }

    const row = {
      ...data,
      flavor: data.flavor?.trim() || null,
      puffs: data.puffs?.trim() || null,
      volume: data.volume?.trim() || null,
      subcategory: data.subcategory?.trim() || null,
      image_url: data.image_url?.trim() || null,
      description: data.description?.trim() || null,
    };

    if (data.id && data.id.trim() !== "") {
      const { id, ...updateFields } = row;
      // Сохраняем старую картинку в историю версий до обновления.
      if (previousSnapshot?.image_url && previousSnapshot.image_url !== row.image_url) {
        try {
          await supabaseAdmin.from("product_image_history" as any).insert({
            product_id: id,
            image_url: previousSnapshot.image_url,
          });
        } catch (e) {
          console.warn("[adminUpsertProduct] image history insert failed:", e);
        }
      }

      const { error } = await supabaseAdmin
        .from("products" as any)
        .update(updateFields)
        .eq("id", id);
      if (error) throw error;

      if (previousSnapshot?.image_url && previousSnapshot.image_url !== row.image_url) {
        await cleanupOrphanedImage(previousSnapshot.image_url, data.id);
      }

      if (changes.length > 0) {
        await logProductActivity(context, {
          product_id: id,
          action: "update",
          details: { changed_fields: changes.map((c) => c.field), changes },
          product_snapshot: previousSnapshot,
        });
      }

      return { id: data.id };
    }

    const { id, ...insertFields } = row;
    const { data: inserted, error } = await supabaseAdmin
      .from("products" as any)
      .insert(insertFields)
      .select("id")
      .single();
    if (error) throw error;

    const newId = (inserted as unknown as { id: string }).id;
    await logProductActivity(context, {
      product_id: newId,
      action: "create",
      details: { name: row.name, category: row.category },
      product_snapshot: { ...row, id: newId },
    });

    return { id: newId };
  });

export const adminUploadProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    await assertAdmin(context);

    const formData = data as FormData | undefined;
    if (!(formData instanceof FormData)) {
      throw new Error("Ожидается FormData");
    }

    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      throw new Error("Файл не выбран");
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/heic",
      "image/heif",
      "image/tiff",
      "image/bmp",
    ];
    const originalName = file.name || `image.${Date.now()}`;
    const ext = originalName.split(".").pop()?.toLowerCase() || "";
    const knownImageExts = new Set([
      "jpg",
      "jpeg",
      "png",
      "webp",
      "gif",
      "heic",
      "heif",
      "tiff",
      "bmp",
    ]);
    const hasKnownImageExt = knownImageExts.has(ext);

    if (file.type && !allowedTypes.includes(file.type) && !hasKnownImageExt) {
      throw new Error(
        `Недопустимый формат файла: ${file.type || "неизвестный"}. Разрешены: JPEG, PNG, WebP, GIF, HEIC, TIFF, BMP.`,
      );
    }

    const maxSize = 2 * 1024 * 1024;
    if (file.size > maxSize) {
      throw new Error(
        `Файл слишком большой (макс. 2MB). Ваш файл: ${(file.size / 1024 / 1024).toFixed(1)}MB.`,
      );
    }

    const { uploadCloudinaryImage } = await import("./cloudinary.server");
    const uploaded = await uploadCloudinaryImage(file);

    console.log("[adminUploadProductImage] uploaded successfully", {
      publicId: uploaded.publicId,
      fileType: file.type,
      fileSize: file.size,
    });
    return { path: uploaded.url };
  });

export const adminDeleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("products" as any)
      .select("*")
      .eq("id", data.id)
      .single();

    if (fetchError) throw fetchError;

    const { error } = await supabaseAdmin
      .from("products" as any)
      .delete()
      .eq("id", data.id);
    if (error) throw error;

    if (existing) {
      await cleanupOrphanedImage((existing as any).image_url, data.id);

      await logProductActivity(context, {
        product_id: (existing as any).id,
        action: "delete",
        details: {
          name: (existing as any).name,
          category: (existing as any).category,
          brand: (existing as any).brand,
        },
        product_snapshot: existing as any,
      });
    }

    return { ok: true };
  });

export const adminToggleActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string(), is_active: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("products" as any)
      .select("name, category, brand")
      .eq("id", data.id)
      .single();

    const { error } = await supabaseAdmin
      .from("products" as any)
      .update({ is_active: data.is_active })
      .eq("id", data.id);
    if (error) throw error;

    if (!fetchError && existing) {
      await logProductActivity(context, {
        product_id: data.id,
        action: data.is_active ? "activate" : "deactivate",
        details: {
          name: (existing as any).name,
          category: (existing as any).category,
          brand: (existing as any).brand,
        },
        product_snapshot: null,
      });
    }

    return { ok: true };
  });

export const adminUpdateStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string(), stock_quantity: z.number().int().nonnegative() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from("products" as any)
      .select("name, category, brand, stock_quantity")
      .eq("id", data.id)
      .single();

    const oldStock = fetchError ? null : (existing as any)?.stock_quantity;

    const { error } = await supabaseAdmin
      .from("products" as any)
      .update({
        stock_quantity: data.stock_quantity,
        ...(data.stock_quantity === 0
          ? { is_active: false }
          : oldStock === 0 && data.stock_quantity > 0
            ? { is_active: true }
            : {}),
      })
      .eq("id", data.id);
    if (error) throw error;

    // Триггер на products.stock_quantity сам пишет одну запись reason='manual'.

    if (!fetchError && existing) {
      await logProductActivity(context, {
        product_id: data.id,
        action: "stock_update",
        details: {
          name: (existing as any).name,
          category: (existing as any).category,
          brand: (existing as any).brand,
          old_stock_quantity: oldStock,
          new_stock_quantity: data.stock_quantity,
        },
        product_snapshot: null,
      });
    }

    return { ok: true };
  });

export const adminBulkUpdatePrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string()).min(1),
        mode: z.enum(["set", "percent"]),
        value: z.number(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: rows, error: fetchError } = await supabaseAdmin
      .from("products" as any)
      .select("id, name, price")
      .in("id", data.ids);
    if (fetchError) throw fetchError;

    const updates = (rows ?? []).map((r: any) => {
      const current = Number(r.price) || 0;
      let next: number;
      if (data.mode === "set") {
        next = data.value;
      } else {
        next = Math.round(current * (1 + data.value / 100) * 100) / 100;
      }
      next = Math.max(0, Number(next.toFixed(2)));
      return { id: r.id, name: r.name, oldPrice: current, newPrice: next };
    });

    // Обновляем по одному, чтобы у каждого товара была своя цена
    for (const u of updates) {
      const { error } = await supabaseAdmin
        .from("products" as any)
        .update({ price: u.newPrice })
        .eq("id", u.id);
      if (error) throw error;
    }

    await logProductActivity(context, {
      product_id: null,
      action: "bulk_update_price",
      details: {
        mode: data.mode,
        value: data.value,
        count: updates.length,
        changes: updates.map((u) => ({
          id: u.id,
          name: u.name,
          oldPrice: u.oldPrice,
          newPrice: u.newPrice,
        })),
      },
      product_snapshot: null,
    });

    return { ok: true, updated: updates.length, changes: updates };
  });

export const adminExportOrdersCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("orders" as any)
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw error;

    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const header = [
      "id",
      "created_at",
      "customer_name",
      "customer_phone",
      "customer_address",
      "customer_note",
      "items",
      "total_amount",
      "status",
    ];
    const lines = [header.join(";")];
    for (const o of data ?? []) {
      const r = o as Record<string, any>;
      lines.push(
        [
          r.id,
          r.created_at,
          r.customer_name,
          r.customer_phone,
          r.customer_address,
          r.customer_note,
          typeof r.items === "string" ? r.items : JSON.stringify(r.items),
          r.total_amount,
          r.status,
        ]
          .map(esc)
          .join(";"),
      );
    }

    return { csv: "\ufeff" + lines.join("\n"), count: (data ?? []).length };
  });

function getEmailNotificationConfig() {
  const env = (globalThis as any).env || {};
  const emailApiUrl = env.EMAIL_API_URL || process.env.EMAIL_API_URL;
  const notifyEmail = env.NOTIFY_EMAIL || process.env.NOTIFY_EMAIL || "375333631370moroz@gmail.com";
  return { emailApiUrl, notifyEmail, configured: Boolean(emailApiUrl) };
}

export const adminListOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        onlyFailedTelegram: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let query = supabaseAdmin
      .from("orders" as any)
      .select(
        "id, created_at, customer_name, customer_phone, customer_address, customer_note, items, total_amount, status, cancellation_token, client_ip, user_agent, email_sent",
      )
      .order("created_at", { ascending: false });

    if (data.onlyFailedTelegram) {
      query = query.eq("status", "notification_failed");
    }

    const { data: rows, error } = await query;
    if (error) throw error;

    // Журнал попыток доставки по всем заказам (для отображения в админке).
    const orderIds = (rows ?? []).map((o: any) => o.id);
    const logsByOrder = new Map<string, any[]>();
    if (orderIds.length > 0) {
      const { data: logs } = await supabaseAdmin
        .from("order_notification_log" as any)
        .select("order_id, channel, success, detail, created_at")
        .in("order_id", orderIds)
        .order("created_at", { ascending: false });
      for (const l of logs ?? []) {
        const list = logsByOrder.get((l as any).order_id) || [];
        list.push(l);
        logsByOrder.set((l as any).order_id, list);
      }
    }

    const emailConfig = getEmailNotificationConfig();

    return {
      rows: (rows ?? []).map((o: any) => ({
        id: o.id,
        created_at: o.created_at,
        customer_name: o.customer_name,
        customer_phone: o.customer_phone,
        customer_address: o.customer_address,
        customer_note: o.customer_note,
        items: typeof o.items === "string" ? JSON.parse(o.items) : o.items,
        total_amount: o.total_amount,
        status: o.status,
        cancellation_token: o.cancellation_token,
        client_ip: o.client_ip,
        user_agent: o.user_agent,
        email_sent: o.email_sent,
        telegram_failed: o.status === "notification_failed",
        notification_log: logsByOrder.get(o.id) ?? [],
      })),
      email_configured: emailConfig.configured,
    };
  });

/** Повторная отправка уведомления по заказу (Telegram/email) с записью в журнал. */
export const adminRetryOrderNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().trim().min(1),
        channel: z.enum(["telegram", "email"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: order, error: fetchError } = await supabaseAdmin
      .from("orders" as any)
      .select(
        "id, items, status, customer_name, customer_phone, customer_address, customer_note, total_amount, cancellation_token",
      )
      .eq("id", data.id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!order) throw new Error("Заказ не найден");

    const o = order as any;
    const items = typeof o.items === "string" ? JSON.parse(o.items) : o.items || [];

    let success = false;
    let detail: string | null = null;

    if (data.channel === "telegram") {
      try {
        const { sendTelegramNotificationForOrder } = await import("./orders.functions");
        const cancelUrl = o.cancellation_token
          ? `https://vape-vibe.lovable.app/order-cancel?token=${o.cancellation_token}`
          : undefined;
        success = await sendTelegramNotificationForOrder({
          orderId: o.id,
          customerName: o.customer_name,
          customerPhone: o.customer_phone,
          customerAddress: o.customer_address,
          customerNote: o.customer_note,
          items,
          total: Number(o.total_amount) || 0,
          cancelUrl,
        });
        if (!success) detail = "Telegram API вернул ошибку";
      } catch (e: any) {
        detail = e?.message || "исключение при отправке";
      }

      if (success) {
        await supabaseAdmin
          .from("orders" as any)
          .update({ status: "new" })
          .eq("id", data.id)
          .eq("status", "notification_failed");
      }
    } else {
      // email-ретрай через тот же внешний API, что использует createOrder.
      try {
        const emailConfig = getEmailNotificationConfig();
        const emailApiUrl = emailConfig.emailApiUrl;
        const notifyEmail = emailConfig.notifyEmail;
        if (!emailApiUrl) {
          detail = "EMAIL_API_URL не настроен";
        } else {
          const html = `<h1>New Order LoveVape #${String(o.id).slice(0, 8)}</h1><p>Customer: ${o.customer_name}</p><ul>${items.map((i: any) => `<li>${i.name} × ${i.qty} — ${(Number(i.price) * Number(i.qty)).toFixed(2)} BYN</li>`).join("")}</ul><p><strong>Total: ${Number(o.total_amount).toFixed(2)} BYN</strong></p>`;
          const res = await fetch(emailApiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: notifyEmail,
              subject: `🔥 Повторная доставка LoveVape #${String(o.id).slice(0, 8)}`,
              html,
            }),
            signal: AbortSignal.timeout(6000),
          });
          success = res.ok;
          if (!res.ok) detail = `email API вернул ${res.status}`;
          if (success) {
            await supabaseAdmin
              .from("orders" as any)
              .update({ email_sent: true })
              .eq("id", data.id);
          }
        }
      } catch (e: any) {
        detail = e?.message || "исключение при отправке";
      }
    }

    try {
      await supabaseAdmin.from("order_notification_log" as any).insert({
        order_id: data.id,
        channel: data.channel,
        success,
        detail: success ? "manual retry" : detail,
      });
    } catch (logErr) {
      console.warn("[adminRetryOrderNotification] log insert failed:", logErr);
    }

    if (!success) throw new Error(`Не удалось отправить: ${detail || "неизвестная ошибка"}`);
    return { ok: true };
  });

export const adminCancelOrderById = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().trim().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: order, error: fetchError } = await supabaseAdmin
      .from("orders" as any)
      .select("id, items, status, cancellation_token, customer_name, total_amount")
      .eq("id", data.id)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!order) throw new Error("Заказ не найден");

    const o = order as any;
    if (o.status === "cancelled") {
      return {
        id: o.id,
        alreadyCancelled: true,
        cancelUrl: `/order-cancel?token=${o.cancellation_token}`,
      };
    }

    // Restore stock for every ordered item.
    const items = typeof o.items === "string" ? JSON.parse(o.items) : (o.items ?? []);
    for (const item of items) {
      if (!item.id) continue;
      const qty = Math.max(0, Number(item.qty) || 0);
      if (qty > 0) {
        const { error: restoreErr } = await (supabaseAdmin as any).rpc("restore_product_stock", {
          p_product_id: item.id,
          p_qty: qty,
          p_reason: "order_cancel",
          p_order_id: o.id,
          p_note: `возврат по отмене заказа №${String(o.id).slice(0, 8)}`,
        });
        if (restoreErr) {
          console.warn("[adminCancelOrderById] restore stock failed:", restoreErr);
        }
      }
    }

    const { error: statusError } = await supabaseAdmin
      .from("orders" as any)
      .update({ status: "cancelled" })
      .eq("id", data.id)
      .neq("status", "cancelled");

    if (statusError) throw statusError;

    try {
      const { invalidateProductsCache } = await import("./products");
      invalidateProductsCache();
    } catch {}

    return {
      id: o.id,
      alreadyCancelled: false,
      cancelUrl: `/order-cancel?token=${o.cancellation_token}`,
    };
  });

export const adminBulkUpdateImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ ids: z.array(z.string()).min(1), image_url: z.string().trim().max(2000) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Поштучно: собираем отчёт сколько успешно/сколько упало и почему.
    const results: { id: string; ok: boolean; error?: string }[] = [];
    for (const id of data.ids) {
      const { error } = await supabaseAdmin
        .from("products" as any)
        .update({ image_url: data.image_url })
        .eq("id", id);
      results.push({ id, ok: !error, error: error?.message });
    }

    const failed = results.filter((r) => !r.ok);

    await logProductActivity(context, {
      product_id: null,
      action: "bulk_update_image",
      details: {
        product_ids: data.ids,
        image_url: data.image_url,
        count: data.ids.length,
        succeeded: results.length - failed.length,
        failed: failed.length,
        failures: failed,
      },
      product_snapshot: null,
    });

    return {
      ok: true,
      updated: results.length - failed.length,
      total: data.ids.length,
      failures: failed.map((f) => ({ id: f.id, error: f.error || "неизвестная ошибка" })),
    };
  });

/**
 * Сохраняет предыдущую версию картинки товара в image_history перед сменой.
 * Вызывается из adminUpsertProduct/adminApplyImageRestore — позволяет
 * восстановить старое фото без логов.
 */
export const adminSaveImageHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        product_id: z.string().min(1),
        image_url: z.string().max(2000).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (!data.image_url) return { ok: true, skipped: true };
    const { error } = await supabaseAdmin.from("product_image_history" as any).insert({
      product_id: data.product_id,
      image_url: data.image_url,
    });
    if (error) console.warn("[adminSaveImageHistory] insert failed:", error);
    return { ok: true };
  });

export const adminBulkUpdateBrand = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ ids: z.array(z.string()).min(1), brand: z.string().trim().min(1).max(1000) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("products" as any)
      .update({ brand: data.brand })
      .in("id", data.ids);

    if (error) throw error;

    await logProductActivity(context, {
      product_id: null,
      action: "bulk_update_brand",
      details: { product_ids: data.ids, brand: data.brand, count: data.ids.length },
      product_snapshot: null,
    });

    return { ok: true, updated: data.ids.length };
  });

export const adminBulkUpdateDescription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        ids: z.array(z.string()).min(1),
        description: z.string().trim().max(4000).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const description = (data.description || "").trim() || null;

    const { error } = await supabaseAdmin
      .from("products" as any)
      .update({ description })
      .in("id", data.ids);

    if (error) throw error;

    await logProductActivity(context, {
      product_id: null,
      action: "bulk_update_description",
      details: { product_ids: data.ids, description, count: data.ids.length },
      product_snapshot: null,
    });

    return { ok: true, updated: data.ids.length };
  });

export function calculateCopySortOrder(
  srcSortOrder: number | null | undefined,
  catProducts: Array<{ id: string; sort_order: number }> | null | undefined,
  sourceId: string,
): number {
  const normalizedSrcSort =
    typeof srcSortOrder === "number" && !isNaN(srcSortOrder) ? Math.round(srcSortOrder) : 0;

  const productsList = catProducts || [];
  const sourceIndex = productsList.findIndex((p: any) => p.id === sourceId);

  let newSortOrder: number;
  if (sourceIndex >= 0) {
    if (sourceIndex < productsList.length - 1) {
      const nextSortOrder = Math.round(Number(productsList[sourceIndex + 1]?.sort_order) || 0);
      if (nextSortOrder > normalizedSrcSort + 1) {
        newSortOrder = Math.floor((normalizedSrcSort + nextSortOrder) / 2);
      } else {
        newSortOrder = normalizedSrcSort;
      }
    } else {
      newSortOrder = normalizedSrcSort + 1;
    }
  } else {
    if (productsList.length > 0) {
      const maxSort = Math.round(Number(productsList[productsList.length - 1]?.sort_order) || 0);
      newSortOrder = maxSort + 1;
    } else {
      newSortOrder = normalizedSrcSort;
    }
  }

  return Math.round(newSortOrder);
}

export const adminMoveOrCopyProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string(),
        targetCategory: z.string().trim().min(1),
        targetSubcategory: z.string().trim().max(1000).optional().nullable(),
        mode: z.enum(["move", "copy"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const targetSubcategory = (data.targetSubcategory || "").trim() || null;

    const { data: source, error: fetchError } = await supabaseAdmin
      .from("products" as any)
      .select("*")
      .eq("id", data.id)
      .single();
    if (fetchError) throw fetchError;
    if (!source) throw new Error("Товар не найден");

    const src = source as any;

    if (data.mode === "move") {
      const updatePayload: Record<string, any> = { category: data.targetCategory };
      updatePayload.subcategory = targetSubcategory;
      const { error } = await supabaseAdmin
        .from("products" as any)
        .update(updatePayload)
        .eq("id", data.id);
      if (error) throw error;

      await logProductActivity(context, {
        product_id: data.id,
        action: "move",
        details: {
          name: src.name,
          oldCategory: src.category,
          oldSubcategory: src.subcategory,
          targetCategory: data.targetCategory,
          targetSubcategory,
        },
        product_snapshot: src,
      });

      return { ok: true, mode: "move" };
    }

    const baseSlug = (src.slug || "").trim() || `product-${Date.now()}`;
    const newSlug = `${baseSlug}-copy-${Date.now()}`;

    const { data: categoryProducts } = await supabaseAdmin
      .from("products" as any)
      .select("id, sort_order")
      .eq("category", data.targetCategory)
      .order("sort_order", { ascending: true });

    const newSortOrder = calculateCopySortOrder(src.sort_order, categoryProducts as any, data.id);

    const { error: insertError } = await supabaseAdmin.from("products" as any).insert({
      slug: newSlug,
      name: "Копия: " + src.name,
      brand: src.brand,
      category: data.targetCategory,
      subcategory: targetSubcategory ?? src.subcategory,
      price: src.price,
      flavor: src.flavor,
      puffs: src.puffs,
      volume: src.volume,
      emoji: src.emoji,
      color: src.color,
      image_url: src.image_url,
      description: src.description,
      is_active: src.is_active,
      sort_order: newSortOrder,
      stock_quantity:
        typeof src.stock_quantity === "number" && !isNaN(src.stock_quantity)
          ? Math.round(src.stock_quantity)
          : 0,
      manufacturer_id: src.manufacturer_id ?? null,
    });
    if (insertError) throw insertError;

    await logProductActivity(context, {
      product_id: data.id,
      action: "copy",
      details: {
        name: src.name,
        sourceCategory: src.category,
        sourceSubcategory: src.subcategory,
        targetCategory: data.targetCategory,
        targetSubcategory,
        newSlug,
      },
      product_snapshot: src,
    });

    return { ok: true, mode: "copy" };
  });

// ---- Admin Telegram whitelist ----

export const adminListTelegramUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("admin_telegram_users" as any)
      .select("*")
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
  });

export const adminAddTelegramUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        telegram_username: z
          .string()
          .trim()
          .min(3)
          .max(60)
          .transform((s) => s.replace(/^@+/, "")),
        note: z.string().trim().max(200).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase.from("admin_telegram_users" as any).insert({
      telegram_username: data.telegram_username,
      note: data.note?.trim() || null,
    });
    if (error) throw error;
    return { ok: true };
  });

export const adminRemoveTelegramUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { error } = await context.supabase
      .from("admin_telegram_users" as any)
      .delete()
      .eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });

export const DEFAULT_CATEGORY_ORDER = [
  "all",
  "disposable",
  "device",
  "liquid",
  "consumable",
  "snus",
];

function ensureAllIncluded(arr: string[]): string[] {
  if (!arr.includes("all")) {
    return ["all", ...arr];
  }
  return arr;
}

export const adminGetCategoryOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    try {
      const { data, error } = await (supabaseAdmin
        .from("app_settings" as any)
        .select("value")
        .eq("key", "category_order")
        .maybeSingle() as any);

      if (!error && data && data.value && Array.isArray(data.value)) {
        return ensureAllIncluded(data.value as string[]);
      }
    } catch {
      // fallback
    }

    try {
      const { data, error } = await (supabaseAdmin
        .from("admin_telegram_users" as any)
        .select("note")
        .eq("telegram_username", "__category_order__")
        .maybeSingle() as any);

      if (!error && data && data.note) {
        const parsed = JSON.parse(data.note);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return ensureAllIncluded(parsed as string[]);
        }
      }
    } catch {
      // fallback
    }

    return DEFAULT_CATEGORY_ORDER;
  });

export const adminUpdateCategoryOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ categories: z.array(z.string().trim().min(1)) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    try {
      await supabaseAdmin
        .from("app_settings" as any)
        .upsert({ key: "category_order", value: data.categories });
    } catch (e) {
      console.warn("[categoryOrder] Failed to save to app_settings:", e);
    }

    try {
      const { data: existing } = await (supabaseAdmin
        .from("admin_telegram_users" as any)
        .select("id")
        .eq("telegram_username", "__category_order__")
        .maybeSingle() as any);

      if (existing) {
        await supabaseAdmin
          .from("admin_telegram_users" as any)
          .update({ note: JSON.stringify(data.categories) })
          .eq("telegram_username", "__category_order__");
      } else {
        await supabaseAdmin.from("admin_telegram_users" as any).insert({
          telegram_username: "__category_order__",
          note: JSON.stringify(data.categories),
        });
      }
    } catch (e) {
      console.warn("[categoryOrder] Failed to backup to admin_telegram_users:", e);
    }

    return { ok: true };
  });

export const getCategoryOrder = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    try {
      const { data, error } = await (supabaseAdmin
        .from("app_settings" as any)
        .select("value")
        .eq("key", "category_order")
        .maybeSingle() as any);

      if (!error && data && data.value && Array.isArray(data.value)) {
        return ensureAllIncluded(data.value as string[]);
      }
    } catch {
      // fallback
    }

    try {
      const { data, error } = await (supabaseAdmin
        .from("admin_telegram_users" as any)
        .select("note")
        .eq("telegram_username", "__category_order__")
        .maybeSingle() as any);

      if (!error && data && data.note) {
        const parsed = JSON.parse(data.note);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return ensureAllIncluded(parsed as string[]);
        }
      }
    } catch {
      // fallback
    }
  } catch (err) {
    console.warn("[categoryOrder] Failed to fetch category order, using defaults", err);
  }

  return DEFAULT_CATEGORY_ORDER;
});

export const adminGetMeetingTimes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await (context.supabase
      .from("admin_telegram_users" as any)
      .select("note")
      .eq("telegram_username", "__meeting_times__")
      .maybeSingle() as any);
    if (error) throw error;
    if (data && data.note) {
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
    return [
      "15:00",
      "16:00",
      "17:00",
      "18:00",
      "20:20",
      "21:00",
      "После 21:00 — отдам там, где буду находиться. Закажите заранее!",
      "Для заказа Яндекс Доставки",
    ];
  });

export const adminUpdateMeetingTimes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ times: z.array(z.string()) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);

    const { data: existing } = await (context.supabase
      .from("admin_telegram_users" as any)
      .select("id")
      .eq("telegram_username", "__meeting_times__")
      .maybeSingle() as any);

    if (existing) {
      const { error } = await context.supabase
        .from("admin_telegram_users" as any)
        .update({ note: JSON.stringify(data.times) })
        .eq("telegram_username", "__meeting_times__");
      if (error) throw error;
    } else {
      const { error } = await context.supabase.from("admin_telegram_users" as any).insert({
        telegram_username: "__meeting_times__",
        note: JSON.stringify(data.times),
      });
      if (error) throw error;
    }
    return { ok: true };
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
        return JSON.parse(data.note) as string[];
      } catch (e) {
        console.error("Failed to parse meeting times:", e);
      }
    }
  } catch (err) {
    console.warn("[meetingTimes] Failed to fetch meeting times, using defaults", err);
  }

  return defaults;
});

export const getAnimationSettings = createServerFn({ method: "GET" }).handler(async () => {
  const defaults = {
    leaves: { enabled: true, from: 1, to: 12, count: 30 },
    snow: { enabled: true, from: 1, to: 12, count: 40 },
  };

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin
      .from("app_settings" as any)
      .select("value")
      .eq("key", "animation_settings")
      .maybeSingle() as any);

    if (!error && data && data.value) {
      try {
        return data.value as {
          leaves: { enabled: boolean; from: number; to: number; count: number };
          snow: { enabled: boolean; from: number; to: number; count: number };
        };
      } catch {
        // keep defaults on parse error
      }
    }
  } catch {
    // table may not exist yet or RPC failed; return defaults
  }

  return defaults;
});

export const adminUpdateAnimationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        leaves: z.object({
          enabled: z.boolean(),
          from: z.number().min(1).max(12),
          to: z.number().min(1).max(12),
          count: z.number().min(0).max(200),
        }),
        snow: z.object({
          enabled: z.boolean(),
          from: z.number().min(1).max(12),
          to: z.number().min(1).max(12),
          count: z.number().min(0).max(200),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("app_settings" as any)
      .upsert({ key: "animation_settings", value: data });

    if (error) throw error;

    return { ok: true };
  });

export const adminListProductActivity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("product_activity_log" as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return data ?? [];
  });

/** Журнал движений склада: почему изменился остаток (заказ / возврат / ручная правка). */
export const adminListStockMovements = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("stock_movements" as any)
      .select(
        "id, product_id, delta, stock_after, reason, order_id, note, created_at, products(name, brand, category, subcategory)",
      )
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw error;

    return (data ?? []).map((m: any) => ({
      id: m.id,
      product_id: m.product_id,
      product_name: m.products?.name ?? null,
      brand: m.products?.brand ?? null,
      category: m.products?.category ?? null,
      subcategory: m.products?.subcategory ?? null,
      delta: m.delta,
      stock_after: m.stock_after,
      reason: m.reason,
      order_id: m.order_id,
      note: m.note,
      created_at: m.created_at,
    }));
  });

/** Алерты низкого склада: товары с остатком ≤ порога. */
export const adminListLowStock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ threshold: z.number().int().min(0).max(1000).optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const threshold = data.threshold ?? 5;
    const { data: rows, error } = await supabaseAdmin
      .from("products" as any)
      .select("id, name, brand, category, stock_quantity, is_active")
      .lte("stock_quantity", threshold)
      .order("stock_quantity", { ascending: true })
      .order("name", { ascending: true })
      .limit(200);
    if (error) throw error;
    return rows ?? [];
  });

/** История версий изображений товара. */
export const adminListImageHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ productId: z.string().min(1) }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("product_image_history" as any)
      .select("id, image_url, created_at")
      .eq("product_id", data.productId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw error;
    return rows ?? [];
  });

/** Восстановление изображения из истории версий. */
export const adminRestoreImageVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        productId: z.string().min(1),
        historyId: z.string().min(1),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: hist, error: histErr } = await supabaseAdmin
      .from("product_image_history" as any)
      .select("id, product_id, image_url")
      .eq("id", data.historyId)
      .eq("product_id", data.productId)
      .maybeSingle();
    if (histErr) throw histErr;
    if (!hist) throw new Error("Версия изображения не найдена");

    // Текущее изображение сохраняем в историю перед откатом.
    const { data: product } = await supabaseAdmin
      .from("products" as any)
      .select("image_url")
      .eq("id", data.productId)
      .single();
    const currentUrl = (product as any)?.image_url as string | null;
    if (currentUrl && currentUrl !== (hist as any).image_url) {
      try {
        await supabaseAdmin.from("product_image_history" as any).insert({
          product_id: data.productId,
          image_url: currentUrl,
        });
      } catch (e) {
        console.warn("[adminRestoreImageVersion] history insert failed:", e);
      }
    }

    const { error: updErr } = await supabaseAdmin
      .from("products" as any)
      .update({ image_url: (hist as any).image_url })
      .eq("id", data.productId);
    if (updErr) throw updErr;

    await logProductActivity(context, {
      product_id: data.productId,
      action: "update",
      details: {
        name: "Восстановление изображения из истории",
        restored_image_url: (hist as any).image_url,
      },
      product_snapshot: null,
    });

    const { invalidateProductsCache } = await import("./products");
    invalidateProductsCache();
    return { ok: true, image_url: (hist as any).image_url };
  });

export const adminClearProductActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("product_activity_log" as any)
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) throw error;
    return { ok: true };
  });

export const adminRestoreProductFromActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: activity, error: fetchError } = await supabaseAdmin
      .from("product_activity_log" as any)
      .select("*")
      .eq("id", data.id)
      .eq("action", "delete")
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!activity) throw new Error("Запись не найдена или товар не был удалён");

    const snapshot = (activity as any).product_snapshot;
    if (!snapshot) throw new Error("Нет данных товара для восстановления");

    const restored = {
      slug: (snapshot.slug || "") + "-restored-" + Date.now(),
      name: snapshot.name,
      brand: snapshot.brand,
      category: snapshot.category,
      subcategory: snapshot.subcategory,
      price: snapshot.price,
      flavor: snapshot.flavor,
      puffs: snapshot.puffs,
      volume: snapshot.volume,
      emoji: snapshot.emoji || "🔥",
      color: snapshot.color || "pink",
      image_url: snapshot.image_url,
      description: snapshot.description,
      is_active: true,
      sort_order: snapshot.sort_order ?? 0,
      stock_quantity: snapshot.stock_quantity ?? 0,
    };

    const { data: inserted, error: insertError } = await supabaseAdmin
      .from("products" as any)
      .insert(restored)
      .select("id")
      .single();

    if (insertError) throw insertError;

    await logProductActivity(context, {
      product_id: (inserted as any).id,
      action: "restore",
      details: {
        name: snapshot.name,
        category: snapshot.category,
        brand: snapshot.brand,
        restored_from_activity_id: data.id,
      },
      product_snapshot: { ...restored, id: (inserted as any).id },
    });

    return { id: (inserted as any).id };
  });

// ---- News management ----

const newsSchema = z.object({
  id: z.string().optional().nullable(),
  title: z.string().trim().min(1).max(1000),
  text: z.string().trim().min(1).max(4000),
  image_url: z.string().trim().max(2000).optional().nullable(),
  sort_order: z.number().int(),
  is_active: z.boolean(),
});

export const adminListNews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { data, error } = await context.supabase
      .from("news" as any)
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
  });

export const adminUpsertNews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => newsSchema.parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const row = {
      title: data.title.trim(),
      text: data.text.trim(),
      image_url: data.image_url?.trim() || null,
      sort_order: Math.round(data.sort_order) || 0,
      is_active: data.is_active,
    };

    if (data.id && data.id.trim() !== "") {
      const { error } = await supabaseAdmin
        .from("news" as any)
        .update(row)
        .eq("id", data.id);
      if (error) throw error;
      return { id: data.id };
    }

    const { data: inserted, error } = await supabaseAdmin
      .from("news" as any)
      .insert(row)
      .select("id")
      .single();
    if (error) throw error;
    return { id: (inserted as any).id };
  });

export const adminDeleteNews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error } = await supabaseAdmin
      .from("news" as any)
      .delete()
      .eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });

export const adminUploadNewsImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    await assertAdmin(context);

    const formData = data as FormData | undefined;
    if (!(formData instanceof FormData)) {
      throw new Error("Ожидается FormData");
    }

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      throw new Error("Файл не выбран");
    }

    const { uploadCloudinaryImage } = await import("./cloudinary.server");
    const uploaded = await uploadCloudinaryImage(file, "news");

    console.log("[adminUploadNewsImage] uploaded successfully", {
      publicId: uploaded.publicId,
      fileType: file.type,
      fileSize: file.size,
    });
    return { path: uploaded.url };
  });

export const getNews = createServerFn({ method: "GET" }).handler(async () => {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("news" as any)
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
  } catch (err) {
    console.warn("[getNews] Failed to fetch news", err);
    return [];
  }
});
export type EventPrize = {
  place: 1 | 2 | 3;
  title: string;
  description: string;
};

export type EventSettings = {
  enabled: boolean;
  name: string;
  start_at: string;
  end_at: string;
  theme: string;
  /** Призы за 1-е, 2-е и 3-е место в игровом лидерборде */
  prizes?: EventPrize[];
};

export const getEventSettings = createServerFn({ method: "GET" }).handler(async () => {
  const defaults: EventSettings = {
    enabled: false,
    name: "Новый год",
    start_at: "2026-12-25T00:00:00",
    end_at: "2027-01-08T00:00:00",
    theme: "newyear",
    prizes: [
      { place: 1, title: "1-е место", description: "" },
      { place: 2, title: "2-е место", description: "" },
      { place: 3, title: "3-е место", description: "" },
    ],
  };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin
      .from("app_settings" as any)
      .select("value")
      .eq("key", "event_settings")
      .maybeSingle() as any);
    if (!error && data && data.value) {
      return { ...defaults, ...(data.value as any) } as EventSettings;
    }
  } catch {
    // ignore
  }
  return defaults;
});

export const adminUpdateEventSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        enabled: z.boolean(),
        name: z.string().trim().min(1).max(100),
        start_at: z.string().trim().min(1),
        end_at: z.string().trim().min(1),
        theme: z.string().trim().min(1).max(50),
        prizes: z
          .array(
            z.object({
              place: z.union([z.literal(1), z.literal(2), z.literal(3)]),
              title: z.string().trim().max(100).default(""),
              description: z.string().trim().max(500).default(""),
            }),
          )
          .max(3)
          .optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing } = await supabaseAdmin
      .from("app_settings" as any)
      .select("value")
      .eq("key", "event_settings")
      .maybeSingle() as any;
    const merged = { ...(existing?.value as any), ...data };
    const { error } = await supabaseAdmin
      .from("app_settings" as any)
      .upsert({ key: "event_settings", value: merged }, { onConflict: "key" });
    if (error) throw error;
    return { ok: true };
  });

export const adminExportRevenueCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data, error } = await supabaseAdmin
      .from("orders" as any)
      .select("id, created_at, items, total_amount, status")
      .order("created_at", { ascending: true });
    if (error) throw error;

    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    type Agg = {
      date: string;
      name: string;
      brand: string;
      qty: number;
      revenue: number;
      cost: number;
      profit: number;
    };
    const map = new Map<string, Agg>();
    const dayTotals = new Map<string, number>();
    const dayProfits = new Map<string, number>();

    for (const o of data ?? []) {
      const r = o as Record<string, any>;
      if (r.status === "cancelled") continue;
      const date = String(r.created_at || "").slice(0, 10);
      const items = typeof r.items === "string" ? JSON.parse(r.items) : r.items || [];
      for (const i of items) {
        const key = `${date}|${i.id || ""}|${i.name || ""}`;
        const prev = map.get(key);
        const qty = Number(i.qty) || 0;
        const price = Number(i.price) || 0;
        const costPrice = Number(i.cost_price) || 0;
        const revenue = qty * price;
        const cost = qty * costPrice;
        const profit = revenue - cost;
        if (prev) {
          prev.qty += qty;
          prev.revenue += revenue;
          prev.cost += cost;
          prev.profit += profit;
        } else {
          map.set(key, {
            date,
            name: String(i.name || ""),
            brand: String(i.brand || ""),
            qty,
            revenue,
            cost,
            profit,
          });
        }
        dayTotals.set(date, (dayTotals.get(date) ?? 0) + revenue);
        dayProfits.set(date, (dayProfits.get(date) ?? 0) + profit);
      }
    }

    const header = [
      "Дата",
      "Товар",
      "Бренд",
      "Количество",
      "Закуп (BYN)",
      "Розница (BYN)",
      "Выручка (BYN)",
      "Прибыль (BYN)",
      "Итого за день (BYN)",
      "Прибыль за день (BYN)",
    ];
    const lines = [header.join(";")];
    const sorted = Array.from(map.values()).sort((a, b) =>
      a.date === b.date ? a.name.localeCompare(b.name) : a.date.localeCompare(b.date),
    );
    let lastDate = "";
    for (const a of sorted) {
      const dayTotal = a.date !== lastDate ? (dayTotals.get(a.date) ?? 0) : "";
      const dayProfit = a.date !== lastDate ? (dayProfits.get(a.date) ?? 0) : "";
      lines.push(
        [
          a.date,
          a.name,
          a.brand,
          a.qty,
          a.cost.toFixed(2),
          (a.revenue / (a.qty || 1)).toFixed(2),
          a.revenue.toFixed(2),
          a.profit.toFixed(2),
          dayTotal === "" ? "" : Number(dayTotal).toFixed(2),
          dayProfit === "" ? "" : Number(dayProfit).toFixed(2),
        ]
          .map(esc)
          .join(";"),
      );
      lastDate = a.date;
    }

    return { csv: "\ufeff" + lines.join("\n"), count: sorted.length };
  });

/**
 * Восстановление фотографий товаров из логов активности («бэкап по ссылкам»).
 * Собирает все image_url из снапшотов product_activity_log и возвращает отчёт:
 * какие товары сейчас показывают битую (недоступную) картинку и какая живая
 * ссылка на ту же картинку/аналог нашлась в истории.
 */
export const adminRestoreImagesFromLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { formatImageUrl } = await import("./product-helpers");

    // 1. Читаем весь журнал
    const { data: logs, error: logsError } = await supabaseAdmin
      .from("product_activity_log" as any)
      .select("product_id, action, details, product_snapshot, created_at")
      .order("created_at", { ascending: false })
      .limit(2000);
    if (logsError) throw logsError;

    // 2. Собираем пул всех image_url, когда-либо встречавшихся в истории
    const urlHistory = new Map<string, { name?: string; at: string; action: string }>();
    for (const l of (logs ?? []) as any[]) {
      const urls: { url: string; name?: string }[] = [];
      const snap = l.product_snapshot;
      if (snap?.image_url) urls.push({ url: snap.image_url, name: snap.name });
      const det = l.details;
      if (det?.image_url) urls.push({ url: det.image_url, name: det.name });
      if (Array.isArray(det?.changes)) {
        for (const c of det.changes) {
          if (c.field === "image_url") {
            if (c.oldValue) urls.push({ url: c.oldValue, name: det.name });
            if (c.newValue) urls.push({ url: c.newValue, name: det.name });
          }
        }
      }
      for (const { url, name } of urls) {
        if (!urlHistory.has(url)) urlHistory.set(url, { name, at: l.created_at, action: l.action });
      }
    }

    // 3. Проверяем живость каждого URL (HEAD-запрос)
    async function isAlive(url: string): Promise<boolean> {
      if (!url) return false;
      let absolute = url;
      if (url.startsWith("/")) {
        if (url.startsWith("/assets/") || url.startsWith("/__l5e/")) return true; // локальные ассеты всегда «живы»
        absolute = `${(globalThis as any).env?.SUPABASE_URL || ""}${url}`;
        if (!absolute.startsWith("http")) return false;
      }
      try {
        const res = await fetch(absolute, { method: "HEAD" });
        return res.ok;
      } catch {
        return false;
      }
    }

    const aliveUrls: string[] = [];
    const deadUrls: { url: string; name?: string; at: string; action: string }[] = [];
    for (const [url, meta] of urlHistory) {
      if (await isAlive(url)) aliveUrls.push(url);
      else deadUrls.push({ url, ...meta });
    }

    // 4. Все товары и их текущие картинки
    const { data: products, error: productsError } = await supabaseAdmin
      .from("products" as any)
      .select("id, slug, name, brand, image_url, is_active")
      .limit(5000);
    if (productsError) throw productsError;

    // Пул живых ссылок, сгруппированный по «имени файла» для подбора аналогов
    const aliveByFileName = new Map<string, string[]>();
    for (const u of aliveUrls) {
      const key = (u.split("/").pop() || u).toLowerCase();
      const list = aliveByFileName.get(key) ?? [];
      list.push(u);
      aliveByFileName.set(key, list);
    }

    // 5. Определяем битые ссылки среди актуальных товаров
    const brokenProducts: {
      id: string;
      slug: string;
      name: string;
      brand: string | null;
      current: string | null;
      candidates: { url: string; source: string }[];
    }[] = [];
    const brokenCache = new Map<string, boolean>();
    for (const p of (products ?? []) as any[]) {
      const cur = p.image_url;
      if (!cur || cur.startsWith("/assets/") || cur.startsWith("/__l5e/")) continue;
      let dead = brokenCache.get(cur);
      if (dead === undefined) {
        dead = !(await isAlive(cur));
        brokenCache.set(cur, dead);
      }
      if (!dead) continue;

      // Кандидаты: та же ссылка в истории (если она когда-то была живой) или живой файл с тем же именем
      const candidates: { url: string; source: string }[] = [];
      const fileName = (cur.split("/").pop() || "").toLowerCase();
      for (const [name, list] of aliveByFileName) {
        if (name === fileName) {
          for (const u of list) candidates.push({ url: u, source: "из логов (тот же файл)" });
        }
      }
      if (candidates.length === 0) {
        // нет точного совпадения — предлагаем все живые ссылки того же бренда не даём, чтобы не гадать;
        // но если текущая ссылка когда-то была в логах живой, она бы уже попала в aliveUrls
      }
      brokenProducts.push({
        id: p.id,
        slug: p.slug,
        name: p.name,
        brand: p.brand ?? null,
        current: cur,
        candidates: candidates.slice(0, 3),
      });
    }

    return {
      checked: (products ?? []).length,
      historyUrls: urlHistory.size,
      aliveHistoryUrls: aliveUrls.length,
      deadHistoryUrls: deadUrls.length,
      brokenProducts,
      deadHistory: deadUrls.slice(0, 20).map((d) => ({ ...d, url: d.url.slice(-60) })),
    };
  });

/** Применяет восстановление: назначает товарам выбранную живую ссылку из логов. */
export const adminApplyImageRestore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        updates: z
          .array(z.object({ id: z.string().min(1), image_url: z.string().min(1).max(2000) }))
          .min(1)
          .max(500),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let updated = 0;
    for (let i = 0; i < data.updates.length; i += 50) {
      const chunk = data.updates.slice(i, i + 50);
      // Обновляем по одному: разные товары получают разные ссылки
      for (const u of chunk) {
        const { error } = await supabaseAdmin
          .from("products" as any)
          .update({ image_url: u.image_url })
          .eq("id", u.id);
        if (error) throw error;
        updated++;
      }
    }

    await logProductActivity(context, {
      product_id: data.updates[0].id,
      action: "update",
      details: {
        name: "Восстановление фото из логов",
        restored_count: updated,
      },
      product_snapshot: null,
    });

    const { invalidateProductsCache } = await import("./products");
    invalidateProductsCache();
    return { ok: true, updated };
  });

export const requireAdminAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    return { ok: true };
  });
