import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

const BASE_URL = "https://vape-vibe.lovable.app";

interface SitemapEntry {
  path: string;
  lastmod?: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: string;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async () => {
        const entries: SitemapEntry[] = [{ path: "/", changefreq: "weekly", priority: "1.0" }];

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: manufacturers } = await (supabaseAdmin
            .from("manufacturers" as any)
            .select("slug, updated_at")
            .eq("is_active", true) as any);
          for (const m of manufacturers ?? []) {
            entries.push({
              path: `/b/${m.slug}`,
              lastmod: m.updated_at,
              changefreq: "weekly",
              priority: "0.8",
            });
          }
        } catch {
          // ignore
        }

        // Категории каталога и недавние товары (по updated_at).
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: products } = await (supabaseAdmin
            .from("products" as any)
            .select("category, updated_at")
            .eq("is_active", true)
            .order("updated_at", { ascending: false })
            .limit(500) as any);
          const seenCategories = new Set<string>();
          for (const p of products ?? []) {
            if (p.category && !seenCategories.has(p.category)) {
              seenCategories.add(p.category);
              entries.push({
                path: `/?category=${encodeURIComponent(p.category)}`,
                changefreq: "daily",
                priority: "0.6",
              });
            }
          }
        } catch {
          // ignore
        }

        const urls = entries.map((e) =>
          [
            `  <url>`,
            `    <loc>${BASE_URL}${e.path}</loc>`,
            e.lastmod ? `    <lastmod>${e.lastmod}</lastmod>` : null,
            e.changefreq ? `    <changefreq>${e.changefreq}</changefreq>` : null,
            e.priority ? `    <priority>${e.priority}</priority>` : null,
            `  </url>`,
          ]
            .filter(Boolean)
            .join("\n"),
        );

        const xml = [
          `<?xml version="1.0" encoding="UTF-8"?>`,
          `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
          ...urls,
          `</urlset>`,
        ].join("\n");

        return new Response(xml, {
          headers: {
            "Content-Type": "application/xml",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
