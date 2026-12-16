-- One stock change = one movement. The trigger is the only writer; the
-- application passes reason/order/note through transaction-local GUCs.

create or replace function public.create_order_with_stock(p_order jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_id uuid := (p_order->>'id')::uuid;
  v_item jsonb;
  v_available int;
  v_existing public.orders;
begin
  -- Идемпотентность: повторная отправка не создаёт заказ и списание.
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

  -- Триггер log_stock_movement должен записать 'order', а не 'manual'.
  perform set_config('app.stock_reason', 'order', true);
  perform set_config('app.stock_order_id', v_id::text, true);
  perform set_config(
    'app.stock_note',
    'списание по заказу #' || left(v_id::text, 8),
    true
  );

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
    where id = (v_item->>'id')::uuid;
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

-- Старые функции с двумя аргументами удаляем, чтобы не остался дубль,
-- который писал 'manual' без контекста заказа.
drop function if exists public.decrement_product_stock(uuid, integer);
drop function if exists public.restore_product_stock(uuid, integer);

create function public.decrement_product_stock(
  p_product_id uuid,
  p_qty integer,
  p_reason text default 'manual',
  p_order_id uuid default null,
  p_note text default null
) returns void
language plpgsql
as $$
begin
  if p_reason not in ('order', 'order_cancel', 'manual', 'bulk', 'adjust') then
    raise exception 'Недопустимая причина движения склада: %', p_reason;
  end if;

  perform set_config('app.stock_reason', p_reason, true);
  perform set_config('app.stock_order_id', coalesce(p_order_id::text, ''), true);
  perform set_config('app.stock_note', coalesce(p_note, ''), true);

  update public.products
  set stock_quantity = greatest(0, stock_quantity - greatest(p_qty, 0)),
      is_active = case
        when greatest(0, stock_quantity - greatest(p_qty, 0)) = 0 then false
        else is_active
      end
  where id = p_product_id;
end;
$$;

create function public.restore_product_stock(
  p_product_id uuid,
  p_qty integer,
  p_reason text default 'manual',
  p_order_id uuid default null,
  p_note text default null
) returns void
language plpgsql
as $$
begin
  if p_reason not in ('order', 'order_cancel', 'manual', 'bulk', 'adjust') then
    raise exception 'Недопустимая причина движения склада: %', p_reason;
  end if;

  perform set_config('app.stock_reason', p_reason, true);
  perform set_config('app.stock_order_id', coalesce(p_order_id::text, ''), true);
  perform set_config('app.stock_note', coalesce(p_note, ''), true);

  update public.products
  set stock_quantity = stock_quantity + greatest(p_qty, 0),
      is_active = true
  where id = p_product_id;
end;
$$;

-- Эти функции использует только сервер. Анонимный клиент не должен
-- уметь менять склад в обход заказа.
revoke all on function public.create_order_with_stock(jsonb) from public;
grant execute on function public.create_order_with_stock(jsonb) to service_role;

revoke all on function public.decrement_product_stock(uuid, integer, text, uuid, text) from public;
grant execute on function public.decrement_product_stock(uuid, integer, text, uuid, text) to service_role;

revoke all on function public.restore_product_stock(uuid, integer, text, uuid, text) from public;
grant execute on function public.restore_product_stock(uuid, integer, text, uuid, text) to service_role;