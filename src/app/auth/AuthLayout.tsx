import type { ReactNode } from "react";
import { Brand } from "@/components/ui/Brand";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex min-h-screen flex-col bg-surface">
    <header className="flex h-24 items-center border-b border-border px-6 sm:px-10"><Brand /></header>
    <main className="flex flex-1 justify-center px-5 pb-16 pt-14 sm:pt-20">
      <div className="w-full max-w-[420px]">
        <div className="mb-8"><p className="mb-3 text-meta font-medium uppercase text-body">Your TES account</p><h1>{title}</h1></div>
        {children}
      </div>
    </main>
    <footer className="border-t border-border px-6 py-5 text-meta text-body">TES / Trade, escrow & delivery</footer>
  </div>;
}