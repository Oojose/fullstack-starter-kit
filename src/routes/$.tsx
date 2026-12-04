import { createFileRoute } from "@tanstack/react-router";
import { AppEntry } from "@/app/AppEntry";

export const Route = createFileRoute("/$")({
  head: () => ({
    meta: [
      { title: "TES — Your workspace" },
      { name: "description", content: "Your TES workspace for orders, deliveries and payments." },
      { property: "og:title", content: "TES — Your workspace" },
      { property: "og:description", content: "Your TES workspace for orders, deliveries and payments." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AppEntry,
});
