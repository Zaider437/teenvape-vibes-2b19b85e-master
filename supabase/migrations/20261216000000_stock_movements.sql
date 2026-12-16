-- Журнал движений склада: каждое изменение stock_quantity фиксируется с
-- причиной (заказ / возврат / ручная правка / корректировка) и связанным
-- заказом. Позволяет ответить на вопрос «почему остаток стал таким».

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  -- дельта изменения: -3 (списание по заказу), +3 (возврат), +5 (ручная правка)
  delta integer not null,
  stock_after integer not null,
  reason text not null check (reason in ('order', 'order_cancel', 'manual', 'bulk', 'adjust')),
  order_id uuid references public.orders(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_product_idx
  on public.stock_movements (product_id, created_at desc);
create index if not exists stock_movements_order_idx
  on public.stock_movements (order_id);
create index if not exists stock_movements_created_idx
  on public.stock_movements (created_at desc);

-- Триггер: фиксирует любое изменение stock_quantity. Причину определяем по
-- session/GUC переменной, которую выставляет приложение (reason, order_id);
-- по умолчанию — 'manual'.
create or replace function public.log_stock_movement()
returns trigger
language plpgsql
security definer
as $$
declare
  v_reason text := coalesce(current_setting('app.stock_reason', true), 'manual');
  v_order_id uuid := nullif(current_setting('app.stock_order_id', true), '')::uuid;
  v_note text := nullif(current_setting('app.stock_note', true), '');
  v_delta integer;
begin
  if new.stock_quantity = old.stock_quantity then
    return new;
  end if;
  v_delta := new.stock_quantity - old.stock_quantity;
  insert into public.stock_movements (product_id, delta, stock_after, reason, order_id, note)
  values (new.id, v_delta, new.stock_quantity, v_reason, v_order_id, v_note);
  return new;
end;
$$;

drop trigger if exists stock_movement_trigger on public.products;
create trigger stock_movement_trigger
  after update of stock_quantity on public.products
  for each row
  execute function public.log_stock_movement();

-- RPC: журнал движений для страницы склада.
create or replace function public.list_stock_movements(p_limit integer default 300)
returns table (
  id uuid,
  product_id uuid,
  product_name text,
  delta integer,
  stock_after integer,
  reason text,
  order_id uuid,
  note text,
  created_at timestamptz
)
language sql
security definer
as $$
  select m.id, m.product_id, p.name, m.delta, m.stock_after, m.reason, m.order_id, m.note, m.created_at
  from public.stock_movements m
  left join public.products p on p.id = m.product_id
  order by m.created_at desc
  limit p_limit;
$$;

-- RPC: товары с низким остатком (алерты). Порог по умолчанию 5.
create or replace function public.list_low_stock(p_threshold integer default 5)
returns table (
  product_id uuid,
  name text,
  brand text,
  category text,
  stock_quantity integer,
  is_active boolean
)
language sql
security definer
as $$
  select id, name, brand, category, stock_quantity, is_active
  from public.products
  where stock_quantity <= p_threshold
  order by stock_quantity asc, name asc;
$$;
