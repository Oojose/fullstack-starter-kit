import { Link } from "@/lib/router-compat";
import { ArrowRight, ShieldCheck, Truck, Scale, MessagesSquare, Check, ShoppingCart, Store, ShoppingBasket } from "lucide-react";
import { PublicLayout } from "./PublicLayout";

const STEPS = [
  { n: "01", title: "Agree in TES", text: "Buyer and seller settle the item, price and delivery in the order's messages." },
  { n: "02", title: "Buyer funds escrow", text: "The money is held by TES. The seller can see it's secured, but can't touch it yet." },
  { n: "03", title: "Seller ships", text: "A transporter picks up and hands over; every step is recorded." },
  { n: "04", title: "Buyer confirms", text: "Accept the delivery and the seller is paid. Or report a problem and a mediator steps in." },
];
const ROLES = [
  { icon: ShoppingCart, who: "Buyers", text: "Pay without handing money to a stranger first." },
  { icon: Store, who: "Sellers", text: "Ship knowing the payment is already secured." },
  { icon: Truck, who: "Transporters", text: "Take deliveries, hand over with proof, get paid your fee." },
  { icon: ShoppingBasket, who: "Sourcers", text: "Find and buy goods on behalf of a buyer, protected the same way." },
];
const FAQ = [
  ["Do I pay TES for the goods?", "No. The price goes to the seller. TES only holds it while both sides do their part, then releases it."],
  ["What if the seller doesn't deliver?", "Funds stay in escrow. You report a problem on the order, a mediator reviews the record, and the decision decides where the held money goes."],
  ["Does TES refund me if I change my mind?", "No. TES doesn't sell anything, so it doesn't refund. Money held in escrow returns to a buyer only through the process, for example when an order is cancelled before dispatch or a dispute is decided in their favour."],
  ["Why must everything happen inside TES?", "Because TES can only rely on its own record. Mediators and support consider messages, files and handover records inside TES, not what was said on other apps."],
  ["Can I delete my account and data?", "Yes. Ask under Settings → Privacy. Records we must keep for financial or legal reasons are kept, with personal details minimised."],
];

/** Public front door for signed-out visitors. Says only what the product does: no invented numbers, logos, reviews or guarantees. */
export function LandingPage() {
  if (typeof document !== "undefined") document.title = "TES — Trade without trusting a stranger first";
  return (
    <PublicLayout dark>
      <section className="bg-navigation text-navigation-foreground">
        <div className="mx-auto grid w-full max-w-[1200px] items-center gap-12 px-5 pb-20 pt-14 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:pb-28 lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-navigation-active px-3 py-1 text-[12.5px] font-medium text-navigation-muted"><ShieldCheck className="h-3.5 w-3.5 text-accent-on-dark" aria-hidden />Escrow for buyers, sellers and transporters</p>
            <h1 className="mt-5 !text-[38px] !font-semibold !leading-[1.08] !tracking-tight !text-navigation-foreground sm:!text-[52px]">Trade with people you don’t know yet.</h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-navigation-muted">TES holds the payment while the seller ships and the buyer checks the goods. Both sides’ money stays protected until each has done their part — and if they disagree, a mediator decides from the record kept inside TES.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link to="/sign-up" className="inline-flex min-h-12 items-center gap-2 rounded-control bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary-hover">Create an account <ArrowRight className="h-4 w-4" aria-hidden /></Link>
              <Link to="/funds-policy" className="inline-flex min-h-12 items-center rounded-control border border-navigation-border px-5 text-[15px] font-medium text-navigation-foreground hover:bg-navigation-active">How funds are protected</Link>
            </div>
          </div>
          {/* Illustration of the escrow states — labelled as an example, no real data */}
          <figure aria-label="Example of an order moving through escrow" className="rounded-card border border-navigation-border bg-navigation-active p-5">
            <figcaption className="mb-4 flex items-center justify-between text-[12.5px] text-navigation-muted"><span>Example order</span><span className="rounded bg-accent-on-dark-subtle px-2 py-0.5 font-medium text-accent-on-dark">Funds held</span></figcaption>
            <ol className="space-y-3">
              {[["Order agreed", true], ["Buyer funded escrow", true], ["Seller shipped", true], ["Delivered — inspection open", false], ["Funds released to seller", false]].map(([t, done]) => (
                <li key={String(t)} className="flex items-center gap-3 text-[14px]">
                  <span aria-hidden className={`flex h-5 w-5 items-center justify-center rounded-full ${done ? "bg-accent-on-dark text-navigation" : "border border-navigation-border"}`}>{done && <Check className="h-3 w-3" strokeWidth={3} />}</span>
                  <span className={done ? "text-navigation-foreground" : "text-navigation-muted"}>{String(t)}</span>
                </li>
              ))}
            </ol>
          </figure>
        </div>
      </section>

      <section aria-labelledby="how" className="bg-canvas">
        <div className="mx-auto w-full max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
          <h2 id="how" className="!text-[28px] !tracking-tight">How an order works</h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="rounded-card border border-border bg-surface p-5">
                <span className="text-[13px] font-semibold text-primary tabular-nums">{s.n}</span>
                <h3 className="mt-2 text-[16px]">{s.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-body">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-label="Principles" className="bg-surface">
        <div className="mx-auto grid w-full max-w-[1200px] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-3 lg:py-20">
          {[
            { icon: ShieldCheck, t: "TES doesn’t sell anything", x: "So it doesn’t issue refunds. It protects both sides’ money until the work is done, then releases it according to the outcome." },
            { icon: MessagesSquare, t: "Keep it all in TES", x: "Mediators and support only consider messages, files and records inside TES. Agreements made elsewhere don’t count." },
            { icon: Scale, t: "Disagreements have a process", x: "Report a problem on the order. Funds stay held while a mediator, and if needed a community panel, reviews both sides." },
          ].map((c) => (
            <div key={c.t}>
              <span className="flex h-10 w-10 items-center justify-center rounded-control bg-primary-subtle"><c.icon className="h-5 w-5 text-primary" aria-hidden /></span>
              <h2 className="mt-4 !text-[18px]">{c.t}</h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-body">{c.x}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="roles" className="border-y border-border bg-canvas">
        <div className="mx-auto w-full max-w-[1200px] px-5 py-16 sm:px-8">
          <h2 id="roles" className="!text-[28px] !tracking-tight">One platform, four roles</h2>
          <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {ROLES.map((r) => <div key={r.who} className="flex gap-4"><r.icon className="mt-1 h-5 w-5 shrink-0 text-primary" aria-hidden /><div><dt className="text-[16px] font-semibold text-ink">{r.who}</dt><dd className="mt-0.5 text-[14.5px] text-body">{r.text}</dd></div></div>)}
          </dl>
        </div>
      </section>

      <section aria-labelledby="faq" className="bg-surface">
        <div className="mx-auto w-full max-w-[820px] px-5 py-16 sm:px-8 lg:py-20">
          <h2 id="faq" className="!text-[28px] !tracking-tight">Questions</h2>
          <div className="mt-6 divide-y divide-border border-y border-border">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-medium text-ink [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="text-body transition-transform group-open:rotate-45">+</span></summary>
                <p className="mt-2 max-w-[68ch] text-[14.5px] leading-relaxed text-body">{a}</p>
              </details>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-card bg-navigation p-6 text-navigation-foreground">
            <p className="text-[18px] font-semibold">Ready to trade with protection?</p>
            <Link to="/sign-up" className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-[14.5px] font-semibold text-primary-foreground hover:bg-primary-hover">Create an account</Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
