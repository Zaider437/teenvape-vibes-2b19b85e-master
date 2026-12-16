-- Атомарное создание заказа: проверка остатка + списание + вставка заказа
-- в одной транзакции (защита от пересорта при параллельных заказах).
-- Идемпотентность: уникальный idempotency_key — повторная отправка не создаёт
-- второй заказ.
-- Журнал уведомлений: order_notification_log для повторной доставки из админки.

-- Журнал движений склада (если миграция stock_movements ещё не применена).
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  delta integer not null,
  stock_after integer,
  reason text not null,
  order_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id, created_at desc);

alter table public.orders
  add column if not exists idempotency_key text;

create unique index if not exists orders_idempotency_key_key
  on public.orders (idempotency_key)
  where idempotency_key is not null;

create table if not exists public.order_notification_log (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  channel text not null check (channel in ('telegram', 'email')),
  success boolean not null,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists order_notification_log_order_idx
  on public.order_notification_log (order_id, created_at desc);

create or replace function public.create_order_with_stock(p_order jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_id uuid := (p_order->>'id')::uuid;
  v_item jsonb;
  v_available int;
  v_existing public.orders;
  v_after int;
begin
  -- Идемпотентность: если заказ с таким ключом уже есть — возвращаем его.
  if p_order->>'idempotency_key' is not null then
    select * into v_existing from public.orders
    where idempotency_key = p_order->>'idempotency_key'
    limit 1;
    if found then
      return jsonb_build_object(
        'ok', true,
        'existing', true,
        'id', v_existing.id,
        'cancellation_token', v_existing.cancellation_token
      );
    end if;
  end if;

  -- Проверка и списание остатка для каждой позиции.
  for v_item in select * from jsonb_array_elements(p_order->'items')
  loop
    select stock_quantity into v_available
    from public.products
    where id = (v_item->>'id')::uuid
    for update;

    if v_available is null then
      return jsonb_build_object('ok', false, 'error',
        'Товар не найден в каталоге: ' || coalesce(v_item->>'name', v_item->>'id'));
    end if;

    if v_available < coalesce((v_item->>'qty')::int, 0) then
      return jsonb_build_object('ok', false, 'error',
        'Недостаточно товара "' || coalesce(v_item->>'name', '') || '" на складе. Доступно: '
        || v_available || ', запрошено: ' || coalesce((v_item->>'qty')::int, 0) || '.');
    end if;

    update public.products
    set stock_quantity = stock_quantity - coalesce((v_item->>'qty')::int, 0),
        is_active = case when stock_quantity - coalesce((v_item->>'qty')::int, 0) <= 0
                         then false else is_active end
    where id = (v_item->>'id')::uuid
    returning stock_quantity into v_after;

    -- Журнал движения склада: списание по заказу.
    insert into public.stock_movements (product_id, delta, stock_after, reason, order_id, note)
    values (
      (v_item->>'id')::uuid,
      -coalesce((v_item->>'qty')::int, 0),
      v_after,
      'order',
      v_id,
      'списание по заказу №' || left(v_id::text, 8)
    );
  end loop;

  insert into public.orders (
    id, customer_name, customer_phone, customer_address, customer_note,
    items, total_amount, status, cancellation_token, client_ip, user_agent,
    idempotency_key
  ) values (
    v_id,
    p_order->>'customer_name',
    p_order->>'customer_phone',
    p_order->>'customer_address',
    p_order->>'customer_note',
    p_order->'items',
    (p_order->>'total_amount')::numeric,
    'new',
    (p_order->>'cancellation_token')::uuid,
    p_order->>'client_ip',
    p_order->>'user_agent',
    p_order->>'idempotency_key'
  );

  return jsonb_build_object('ok', true, 'existing', false, 'id', v_id);
end;
$$;

-- История версий картинок товаров: автосохранение старого изображения перед
-- заменой (вместо «восстановления из логов»).
create table if not exists public.product_image_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  image_url text not null,
  created_at timestamptz not null default now()
);

create index if not exists product_image_history_product_idx
  on public.product_image_history (product_id, created_at desc);
