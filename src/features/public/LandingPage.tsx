import { Link } from "@/lib/router-compat";
import { ArrowRight, ArrowUpRight, ShieldCheck, Truck, Scale, MessagesSquare, Check, ShoppingCart, Store, ShoppingBasket, LockKeyhole, CircleHelp } from "lucide-react";
import { PublicLayout } from "./PublicLayout";

const STEPS = [
  { n: "01", title: "Agree on the details", text: "Settle the item, price and delivery with the other party inside the order." },
  { n: "02", title: "Follow the payment steps", text: "The buyer follows the provider shown on the order. TES records the payment status." },
  { n: "03", title: "Hand over the goods", text: "A transporter moves the goods and records the handover in TES." },
  { n: "04", title: "Confirm or raise a concern", text: "The buyer checks the goods. The payment provider handles any release under its terms and the order outcome." },
];
const ROLES = [
  { icon: ShoppingCart, who: "Buyers", text: "Find goods, agree terms and pay through an order with a clear record." },
  { icon: Store, who: "Sellers", text: "Respond to requests and ship with visibility into the order's payment status." },
  { icon: Truck, who: "Transporters", text: "Accept delivery work, record handovers and track each active job." },
  { icon: ShoppingBasket, who: "Sourcers", text: "Find and purchase goods on a buyer's behalf with the work recorded." },
];
const FAQ = [
  ["Do I pay TES for the goods?", "No. You pay through the provider shown on the order. The provider’s terms govern how funds are held and released; TES keeps the order details and outcome on record."],
  ["What if the seller doesn't deliver?", "Report a problem on the order so a mediator can review the record. The payment provider’s terms and the dispute process determine how the payment is handled while the case is reviewed."],
  ["Does TES refund me if I change my mind?", "TES doesn't sell goods and doesn't issue discretionary refunds. Any return of funds follows the payment provider’s terms and the applicable order, cancellation or dispute process."],
  ["Why must everything happen inside TES?", "TES can only assess the record it holds. Keep agreements, messages, files and handover evidence inside the order."],
  ["Can I delete my account and data?", "You can make a request under Settings → Privacy. Records that must be retained for financial or legal reasons are handled according to the privacy policy."],
];

/** Public front door: explain the value, make the next step obvious, and set honest expectations. */
export function LandingPage() {
  if (typeof document !== "undefined") document.title = "TES — Trade with a clear record";
  return (
    <PublicLayout>
      <section className="relative isolate overflow-hidden bg-navigation text-navigation-foreground">
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-32 h-[520px] w-[520px] rounded-full border border-navigation-border/70" />
        <div aria-hidden className="pointer-events-none absolute right-[-8rem] top-[-5rem] h-[400px] w-[400px] rounded-full bg-primary/15 blur-3xl" />
        <div className="relative mx-auto grid w-full max-w-[1240px] items-center gap-12 px-5 pb-20 pt-16 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,1.05fr)_minmax(360px,0.95fr)] lg:gap-16 lg:pb-28 lg:pt-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-navigation-border bg-navigation-active/80 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-navigation-muted"><ShieldCheck className="h-3.5 w-3.5 text-accent-on-dark" aria-hidden />Trade with a clear record</p>
            <h1 className="mt-6 max-w-[13ch] !text-[42px] !font-semibold !leading-[1.04] !tracking-[-0.045em] !text-navigation-foreground sm:!text-[58px] lg:!text-[66px]">Good trade starts with trust.</h1>
            <p className="mt-6 max-w-xl text-[16px] leading-[1.8] text-navigation-muted sm:text-[18px]">Buy, sell, source and deliver with the important details in one place. Follow the payment steps provided for each order, while TES keeps the agreement, status and handover evidence together.</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link to="/sign-up" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control bg-primary px-5 text-[14px] font-semibold text-primary-foreground shadow-lg shadow-black/15 transition-all hover:-translate-y-0.5 hover:bg-primary-hover">Create your account <ArrowRight className="h-4 w-4" aria-hidden /></Link>
              <Link to="/funds-policy" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-control border border-navigation-border px-5 text-[14px] font-medium text-navigation-foreground transition-colors hover:bg-navigation-active">How payments work <ArrowUpRight className="h-4 w-4" aria-hidden /></Link>
            </div>
            <p className="mt-4 max-w-xl rounded-control border border-navigation-border bg-navigation-active/70 px-3 py-2 text-[12.5px] text-navigation-muted">Live payments are not available yet. Test checkout does not collect real money.</p>
            <p className="mt-4 flex items-center gap-2 text-[12px] text-navigation-muted"><LockKeyhole className="h-3.5 w-3.5" aria-hidden />Keep agreements and handover evidence inside TES.</p>
          </div>

          <figure aria-label="Illustration of an order journey" className="relative mx-auto w-full max-w-[510px]">
            <div className="absolute -inset-3 rounded-[28px] border border-navigation-border/60" />
            <div className="relative overflow-hidden rounded-[22px] border border-navigation-border bg-navigation-active p-5 shadow-2xl shadow-black/25 sm:p-7">
              <figcaption className="flex items-center justify-between gap-3 border-b border-navigation-border pb-5">
                <div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-navigation-muted">THE ORDER JOURNEY</p><p className="mt-1 text-[16px] font-semibold text-navigation-foreground">One clear process</p></div>
                <span className="rounded-full bg-accent-on-dark-subtle px-3 py-1 text-[11px] font-semibold text-accent-on-dark">Illustrative</span>
              </figcaption>
              <ol className="mt-6 space-y-0">
                {[
                  ["Order agreed", "Item, price and delivery confirmed", true],
                  ["Payment status recorded", "The order shows the provider status", true],
                  ["Goods in transit", "Handover recorded by transporter", true],
                  ["Buyer checks goods", "Confirm delivery or raise a concern", false],
                ].map(([title, detail, done], index) => (
                  <li key={String(title)} className="relative flex gap-4 pb-7 last:pb-0">
                    {index < 3 && <span aria-hidden className="absolute left-[15px] top-8 h-[calc(100%-1rem)] w-px bg-navigation-border" />}
                    <span aria-hidden className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${done ? "bg-accent-on-dark text-navigation" : "border border-navigation-border bg-navigation-active text-navigation-muted"}`}>{done ? <Check className="h-4 w-4" strokeWidth={3} /> : <span className="text-[11px] font-semibold">{String(index + 1).padStart(2, "0")}</span>}</span>
                    <span className="min-w-0 pt-0.5"><span className="block text-[14px] font-semibold text-navigation-foreground">{String(title)}</span><span className="mt-1 block text-[12px] leading-relaxed text-navigation-muted">{String(detail)}</span></span>
                    {done && <span className="ml-auto pt-1 text-[10px] font-semibold uppercase tracking-wide text-accent-on-dark">Recorded</span>}
                  </li>
                ))}
              </ol>
              <div className="mt-7 rounded-xl border border-navigation-border bg-navigation/70 p-4">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-navigation-foreground"><ShieldCheck className="h-4 w-4 text-accent-on-dark" />A record both sides can refer to</div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-navigation-muted">Messages, payment status and handover evidence stay connected to the order.</p>
              </div>
            </div>
          </figure>
        </div>
      </section>

      <section aria-labelledby="how" className="bg-canvas">
        <div className="mx-auto w-full max-w-[1240px] px-5 py-16 sm:px-8 lg:py-24">
          <div className="max-w-2xl"><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">A simpler way to trade</p><h2 id="how" className="mt-3 !text-[30px] !font-semibold !tracking-[-0.035em] sm:!text-[38px]">Every step has a place.</h2><p className="mt-3 text-[15px] leading-relaxed text-body">From the first agreement to the final handover, everyone knows what happens next.</p></div>
          <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s) => (
              <li key={s.n} className="group rounded-[16px] border border-border bg-surface p-5 transition-all duration-local hover:-translate-y-1 hover:border-primary/40 hover:shadow-subtle sm:p-6">
                <span className="text-[12px] font-semibold tracking-[0.12em] text-primary tabular-nums">{s.n}</span>
                <h3 className="mt-5 text-[16px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-2 text-[13.5px] leading-[1.7] text-body">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-label="Trust principles" className="bg-surface">
        <div className="mx-auto grid w-full max-w-[1240px] gap-8 px-5 py-16 sm:px-8 lg:grid-cols-3 lg:gap-12 lg:py-20">
          {[
            { icon: ShieldCheck, t: "Payment follows the process", x: "The order records when payment is secured and when it can be released under the agreed process." },
            { icon: MessagesSquare, t: "One shared record", x: "Keep messages, files and agreements with the order so both sides can refer to the same history." },
            { icon: Scale, t: "A path when things go wrong", x: "Raise a concern from the order. A mediator reviews the evidence and determines the next step." },
          ].map((c) => (
            <div key={c.t} className="border-t-2 border-primary/20 pt-5">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-subtle"><c.icon className="h-5 w-5 text-primary" aria-hidden /></span>
              <h2 className="mt-5 !text-[18px] !tracking-tight">{c.t}</h2>
              <p className="mt-2 text-[13.5px] leading-[1.75] text-body">{c.x}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="roles" className="border-y border-border bg-canvas">
        <div className="mx-auto w-full max-w-[1240px] px-5 py-16 sm:px-8 lg:py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Built around the work</p><h2 id="roles" className="mt-3 !text-[30px] !font-semibold !tracking-[-0.035em] sm:!text-[38px]">One platform. Four ways to move trade.</h2></div><p className="max-w-sm text-[13.5px] leading-relaxed text-body">Choose the role that matches what you do. Your workspace is shaped around your work.</p></div>
          <dl className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map((r) => <div key={r.who} className="rounded-[16px] border border-border bg-surface p-5"><r.icon className="h-5 w-5 text-primary" aria-hidden /><dt className="mt-4 text-[15px] font-semibold text-ink">{r.who}</dt><dd className="mt-1.5 text-[12.5px] leading-relaxed text-body">{r.text}</dd></div>)}
          </dl>
        </div>
      </section>

      <section aria-labelledby="faq" className="bg-surface">
        <div className="mx-auto w-full max-w-[1240px] px-5 py-16 sm:px-8 lg:grid lg:grid-cols-[0.7fr_1.3fr] lg:gap-20 lg:py-24">
          <div><p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Good to know</p><h2 id="faq" className="mt-3 !text-[30px] !font-semibold !tracking-[-0.035em] sm:!text-[38px]">Questions, answered.</h2><p className="mt-4 max-w-sm text-[14px] leading-relaxed text-body">Clear expectations make better trades. Read how the order and funds process works before you begin.</p><Link to="/funds-policy" className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold text-primary hover:underline">Read the funds policy <ArrowUpRight className="h-4 w-4" /></Link></div>
          <div className="mt-8 divide-y divide-border border-y border-border lg:mt-0">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14px] font-semibold text-ink [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border text-body transition-colors group-open:border-primary group-open:bg-primary-subtle group-open:text-primary">+</span></summary>
                <p className="mt-3 max-w-[68ch] text-[13.5px] leading-[1.8] text-body">{a}</p>
              </details>
            ))}
          </div>
          <div className="mt-12 flex flex-col gap-5 rounded-[20px] bg-navigation p-6 text-navigation-foreground sm:flex-row sm:items-center sm:justify-between sm:p-8 lg:col-span-2">
            <div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-on-dark">Start with clarity</p><p className="mt-2 text-[22px] font-semibold tracking-tight">Make your next trade a better one.</p><p className="mt-1 text-[13px] text-navigation-muted">Create an account and choose your workspace.</p></div>
            <Link to="/sign-up" className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-control bg-primary px-5 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover">Get started <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </div>
      </section>
      <section className="border-t border-border bg-canvas"><div className="mx-auto flex max-w-[1240px] items-center gap-2 px-5 py-5 text-[12px] text-body sm:px-8"><CircleHelp className="h-4 w-4 shrink-0" />Need help? Review the <Link to="/terms" className="font-medium text-primary hover:underline">terms</Link> and <Link to="/privacy" className="font-medium text-primary hover:underline">privacy policy</Link>.</div></section>
    </PublicLayout>
  );
}
