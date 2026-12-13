-- Log the client IP and User-Agent with each order for future reference.
-- These are request-metadata fields only; they do not identify a person on their own.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS client_ip text;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS user_agent text;
