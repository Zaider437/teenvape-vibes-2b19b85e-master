import { createFileRoute } from "@tanstack/react-router";
import { CartProvider } from "../lib/cart";
import { Toaster } from "sonner";
import { Shop } from "./index";

export const Route = createFileRoute("/event")({
  head: () => ({
    meta: [
      { title: "LoveVape — Новый год" },
      {
        name: "description",
        content: "Новогодний ивент LoveVape.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>) => ({
    category: typeof search.category === "string" ? search.category : "all",
    brand: typeof search.brand === "string" ? search.brand : "all",
    flavor: typeof search.flavor === "string" ? search.flavor : "all",
    q: typeof search.q === "string" ? search.q : "",
    sort: typeof search.sort === "string" ? search.sort : "default",
  }),
  component: () => (
    <CartProvider>
      <Shop basePath="/event" />
      <Toaster position="top-center" theme="dark" richColors />
    </CartProvider>
  ),
});
