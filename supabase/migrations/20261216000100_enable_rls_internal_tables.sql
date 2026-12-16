-- Internal audit/journal tables must not be exposed directly through PostgREST.
-- The application reads/writes them with the service role; end users have no
-- access. RLS is enabled without policies for anon/authenticated, and direct
-- table grants are revoked. Service role keeps full access and bypasses RLS.

alter table public.stock_movements enable row level security;
alter table public.order_notification_log enable row level security;
alter table public.product_image_history enable row level security;

revoke all on public.stock_movements from anon, authenticated;
revoke all on public.order_notification_log from anon, authenticated;
revoke all on public.product_image_history from anon, authenticated;

grant all on public.stock_movements to service_role;
grant all on public.order_notification_log to service_role;
grant all on public.product_image_history to service_role;

-- The movement/low-stock helpers are server-only. They are SECURITY DEFINER,
-- so leaving them executable by anon would bypass RLS on stock_movements.
revoke all on function public.list_stock_movements(integer) from public;
revoke all on function public.list_low_stock(integer) from public;
grant execute on function public.list_stock_movements(integer) to service_role;
grant execute on function public.list_low_stock(integer) to service_role;