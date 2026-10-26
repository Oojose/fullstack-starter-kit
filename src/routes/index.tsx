import { createFileRoute } from "@tanstack/react-router";
import { AppEntry } from "@/app/AppEntry";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "TES — Trade, escrow & delivery" },
      { name: "description", content: "Buy, sell, source and deliver goods with protected payments." },
      { property: "og:title", content: "TES — Trade, escrow & delivery" },
      { property: "og:description", content: "Buy, sell, source and deliver goods with protected payments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AppEntry,
});
