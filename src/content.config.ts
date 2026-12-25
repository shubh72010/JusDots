import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const products = defineCollection({
  loader: glob({ pattern: "**/[^_]*.md", base: "./src/content/products" }),
  schema: z.object({
    title: z.string(),
    tagline: z.string(),
    description: z.string(),
    // version/updated/size/license are fetched live from GitHub; frontmatter kept only as optional offline fallback
    version: z.string().optional(),
    updated: z.coerce.date().optional(),
    platforms: z.array(z.string()),
    size: z.string().optional(),
    license: z.string().optional(),
    repo: z.url().optional(),
    status: z.enum(["stable", "beta", "soon"]),
    featured: z.boolean().default(false),
    order: z.number().default(0),
    kind: z.enum(["app", "library", "toolkit"]).default("app"),
    icon: z.string().optional(),
    screenshots: z.array(z.string()).default([]),
  }),
});

export const collections = { products };
