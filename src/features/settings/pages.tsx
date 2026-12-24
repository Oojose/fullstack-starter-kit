import { useParams, NavLink } from "@/lib/router-compat";
import { useState } from "react";
import { useQueryClient, useMutation, useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { Button } from "@/components/ui/Button";
import { clsx } from "clsx";
import { isCryptoEnabled, setCryptoEnabled } from "@/lib/payment-prefs";
import { FEATURES } from "@/lib/feature-flags";
import { channelsRepository, agentProfileRepository, sellersRepository } from "@/lib/repositories";
import { LocationPicker, type PickedLocation } from "@/components/ui/LocationPicker";
import { pushToast } from "@/lib/toast-store";
import type { Role, VehicleMode } from "@/types/domain";
import { routeBase } from "@/app/nav";
import { ProfileSection, SecuritySection, PrivacySection } from "./AccountSections";
import { NotificationPreferences } from "@/features/agent/NotificationsPage";
import { openExternal } from "@/lib/safe-url";
import { CategoryMultiPicker } from "@/components/ui/CategoryPicker";
import { ClaimAccountCard } from "@/features/transporters/ClaimAccountCard";
import { EscrowPaySetupPanel } from "@/features/orders/EscrowPaySetupPanel";

const VEHICLE_OPTIONS: { id: VehicleMode; label: string }[] = [
  { id: "bicycle", label: "Bicycle" }, { id: "bike", label: "Motorbike" }, { id: "car", label: "Car" },
  { id: "van", label: "Van" }, { id: "truck", label: "Truck" },
];

function sectionsFor(role: Role): string[] {
  const base = ["profile", "payments", "channels", "notifications", "security", "privacy"];
  if (role === "agent") return ["capabilities", "delivery", ...base];
  if (role === "seller") return ["pickup", "catalogue", ...base];
  return base;
}

function Toggle({ on, onChange, label, disabled = false }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      disabled={disabled}
      className={clsx("relative h-6 w-11 shrink-0 rounded-full transition-colors duration-local disabled:cursor-wait disabled:opacity-50", on ? "bg-primary" : "bg-border")}
    >
      <span className={clsx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-subtle transition-transform duration-local", on ? "translate-x-5" : "translate-x-0.5")} />
    </button>
  );
}

const CHANNEL_LABEL = { whatsapp: "WhatsApp", telegram: "Telegram" } as const;

/** §21: capability (FEATURES.*) and connection are different. A "Connect" click starts the
 *  flow and opens the returned deep link; the row flips to `connected` once the provider's
 *  webhook confirms it. */
function ChannelsSection({ role }: { role: Role }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["channels"], queryFn: () => channelsRepository.list() });

  const connect = useMutation({
    mutationFn: (channel: "whatsapp" | "telegram") => channelsRepository.connect(channel),
    onSuccess: (res, channel) => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      if (res.deepLink && res.deepLink !== "#") openExternal(res.deepLink);
      pushToast("success", `${CHANNEL_LABEL[channel]} connection started.`);
    },
    onError: (e: Error) => pushToast("error", e.message),
  });
  const disconnect = useMutation({
    mutationFn: (channel: "whatsapp" | "telegram") => channelsRepository.disconnect(channel),
    onSuccess: (_r, channel) => { qc.invalidateQueries({ queryKey: ["channels"] }); pushToast("info", `${CHANNEL_LABEL[channel]} disconnected.`); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-24" /><SkeletonRows height="h-14" /></Card>;
  if (isError) return <ErrorState message="Your connected channels couldn’t load." onRetry={() => void refetch()} />;
  const channels = data ?? [];
  const statusFor = (c: "whatsapp" | "telegram") => channels.find((d) => d.channel === c)?.status ?? "disconnected";

  return (
    <Card className="space-y-3">
      <h2>Channels</h2>
      {(["whatsapp", "telegram"] as const).map((c) => {
        const status = statusFor(c);
        const enabled = FEATURES[c];
        return (
          <div key={c} className="flex items-center justify-between rounded-xl border border-border/75 bg-canvas/45 p-3.5">
            <div>
              <span className="text-[13.5px]">{CHANNEL_LABEL[c]}</span>
              {!enabled && <p className="text-[12px] text-body">Not available yet.</p>}
              {enabled && status === "connected" && <p className="text-[12px] text-success">Connected</p>}
              {enabled && status === "pending" && <p className="text-[12px] text-warning">Waiting for confirmation…</p>}
            </div>
            {status === "connected" ? (
              <Button variant="secondary" loading={disconnect.isPending} onClick={() => disconnect.mutate(c)}>Disconnect</Button>
            ) : (
              <Button variant="secondary" disabled={!enabled} loading={connect.isPending} onClick={() => connect.mutate(c)}>Connect</Button>
            )}
          </div>
        );
      })}
      {role === "agent" && <p className="text-[12.5px] text-body">Once connected, choose which alerts go here under Notifications.</p>}
    </Card>
  );
}

/**
 * docs/JOURNEYS.md: "this will be an option when the transporter is registering" — vehicle type,
 * service city and availability, which delivery matching reads directly.
 */
/** Seller: where deliveries start. Changing it affects NEW orders only (distance, fee, ETA, which agents are offered). */
function PickupSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-pickup"], queryFn: () => sellersRepository.getPickup() });
  const [draft, setDraft] = useState<PickedLocation | null | undefined>(undefined); // undefined = untouched
  const save = useMutation({
    mutationFn: (p: PickedLocation) => sellersRepository.setPickup({ city: p.city, latitude: p.latitude, longitude: p.longitude }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["seller-pickup"] }); setDraft(undefined); pushToast("success", "Pickup location saved. It applies to new orders."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-36" /><Skeleton className="h-11 w-full" /></Card>;
  if (isError) return <ErrorState message="Your pickup location couldn’t load." onRetry={() => void refetch()} />;
  const saved: PickedLocation | null = data ? { city: data.city, label: data.city, latitude: data.latitude ?? undefined, longitude: data.longitude ?? undefined, precise: data.latitude != null } : null;
  const shown = draft === undefined ? saved : draft;
  const dirty = draft !== undefined && draft !== null;
  return (
    <Card className="space-y-4">
      <h2>Pickup location</h2>
      <p className="text-[12.5px] text-body">This is the collection point used for new orders. TES uses the city and map coordinates to match transporters and estimate delivery distance, fees and ETA. Existing orders keep their original pickup details.</p>
      {!saved && <p role="status" className="rounded-control bg-warning-subtle px-3 py-2 text-[13px]">No pickup location yet — orders can't be matched to a transporter until you set one.</p>}
      <LocationPicker id="pickup-place" label="Pickup address" placeholder="Street, area or city" value={shown} onChange={setDraft} hint="Press Enter to look it up." />
      {dirty && <div className="flex gap-2"><Button loading={save.isPending} onClick={() => save.mutate(draft!)}>Save pickup location</Button><Button variant="ghost" onClick={() => setDraft(undefined)}>Cancel</Button></div>}
    </Card>
  );
}

/** Seller: what you sell. Catalogue categories plus anything in your own words; buyers' broadcasts are matched against both. */
function CatalogueSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-catalogue"], queryFn: () => sellersRepository.getCatalog() });
  const [draft, setDraft] = useState<{ categories: string[]; offerings: string[] } | null>(null);
  const save = useMutation({
    mutationFn: (v: { categories: string[]; offerings: string[] }) => sellersRepository.saveCatalog(v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["seller-catalogue"] }); qc.invalidateQueries({ queryKey: ["sellers"] }); setDraft(null); pushToast("success", "Saved. Buyers can now find you for these."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-36" /><SkeletonRows height="h-12" /></Card>;
  if (isError || !data) return <ErrorState message="Your catalogue settings couldn’t load." onRetry={() => void refetch()} />;
  const v = draft ?? data;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2>What you sell</h2><span className="text-[12px] text-body">{v.categories.length} categories · {v.offerings.length} custom offerings</span></div>
      <p className="text-[12.5px] text-body">Pick every category that fits — goods, market items or services — and add anything else in your own words. There is no fixed product list.</p>
      <CategoryMultiPicker value={v.categories} onChange={(categories) => setDraft({ ...v, categories })} offerings={v.offerings} onOfferingsChange={(offerings) => setDraft({ ...v, offerings })} error={draft && draft.categories.length === 0 ? "Choose at least one category." : undefined} />
      <p className="text-[12px] text-body" aria-live="polite">{draft ? "You have unsaved catalogue changes. Save to update how buyers can find you." : "Your saved categories and custom offerings are used to match relevant buyer requests."}</p>
      {draft && <div className="flex gap-2"><Button loading={save.isPending} disabled={draft.categories.length === 0} onClick={() => save.mutate(draft)}>Save</Button><Button variant="ghost" onClick={() => setDraft(null)}>Cancel</Button></div>}
    </Card>
  );
}

/** What this transporter does on TES. Delivery off = no job offers and not shown as a delivery option; deal broker off = can't propose deals. */
function CapabilitiesSection() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["agent-capabilities"], queryFn: () => agentProfileRepository.getCapabilities() });
  const save = useMutation({
    mutationFn: (caps: ("deal_broker" | "delivery")[]) => agentProfileRepository.setCapabilities(caps),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["agent-capabilities"] }); qc.invalidateQueries({ queryKey: ["deliveryOffers"] }); pushToast("success", "Saved."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-36" /><SkeletonRows height="h-14" /></Card>;
  if (isError || !data) return <ErrorState message="Your transporter capabilities couldn’t load." onRetry={() => void refetch()} />;
  const has = (c: "deal_broker" | "delivery") => data.includes(c);
  const flip = (c: "deal_broker" | "delivery") => save.mutate(has(c) ? data.filter((x) => x !== c) : [...data, c]);
  const row = (c: "deal_broker" | "delivery", title: string, text: string) => (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border/75 bg-canvas/45 p-3.5">
      <div><p className="text-[13.5px] font-medium">{title}</p><p className="text-[12.5px] text-body">{text}</p></div>
      <Toggle on={has(c)} onChange={() => flip(c)} label={title} disabled={save.isPending} />
    </div>
  );
  return (
    <Card className="space-y-3">
      <h2>What you do on TES</h2>
      <p className="text-[12.5px] text-body">You can do both. At least one must stay on.</p>
      {row("deal_broker", "Deal broker", "Broker deals between buyers and sellers and earn the agreed commission.")}
      {row("delivery", "Transporter", "Pick up and deliver goods, record handovers, and earn the delivery fee. Turn this off to stop receiving delivery jobs.")}
      {data.length === 1 && <p className="text-[12px] text-body">{data[0] === "delivery" ? "You won't be able to propose deals while Deal broker is off." : "You won't receive delivery jobs while Transporter is off."}</p>}
    </Card>
  );
}

function DeliverySection() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["agent-delivery-profile"], queryFn: () => agentProfileRepository.get() });
  const [serviceCity, setServiceCity] = useState("");

  const update = useMutation({
    mutationFn: (patch: Parameters<typeof agentProfileRepository.update>[0]) => agentProfileRepository.update(patch),
    onSuccess: (profile) => { qc.setQueryData(["agent-delivery-profile"], profile); pushToast("success", "Delivery profile updated."); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (isLoading) return <Card className="space-y-3"><Skeleton className="h-5 w-36" /><SkeletonRows height="h-14" /></Card>;
  if (isError || !data) return <ErrorState message="Your delivery profile couldn’t load." onRetry={() => void refetch()} />;
  const city = serviceCity || data.serviceCity || "";

  return (
    <Card className="space-y-4">
      <h2>Delivery profile</h2>
      <p className="text-[12.5px] text-body">Buyers and sellers never see this directly — it's what TES uses to match you to delivery jobs in your city.</p>

      <div>
        <p className="mb-1.5 text-[13px] font-medium">Vehicle</p>
        <div className="flex flex-wrap gap-2">
          {VEHICLE_OPTIONS.map((v) => (
            <button key={v.id} type="button" disabled={update.isPending}
              onClick={() => update.mutate({ vehicleType: v.id })}
              className={clsx("rounded-control border px-3 py-1.5 text-[13px] font-medium", data.vehicleType === v.id ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body hover:bg-canvas")}>
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="mb-1 block text-[13px] font-medium" htmlFor="service-city">Service city</label>
        <div className="flex gap-2">
          <input id="service-city" value={city} onChange={(e) => setServiceCity(e.target.value)} placeholder="e.g. Lagos" className="flex-1 rounded-control border border-border px-3 py-2 text-[13.5px]" />
          <Button variant="secondary" loading={update.isPending} onClick={() => update.mutate({ serviceCity: city })} disabled={!city.trim() || update.isPending}>Save</Button>
        </div>
        <p className="mt-1 text-[12px] text-body">You're matched to jobs picking up from this city — set it to wherever you're actually based.</p>
      </div>

      <div className="flex items-center justify-between rounded-control border border-border p-3">
        <div>
          <p className="text-[13.5px] font-medium">Available for deliveries</p>
          <p className="text-[12px] text-body">Turn this off when you're offline — you won't be offered new jobs.</p>
        </div>
        <Toggle on={data.isAvailable} onChange={(v) => update.mutate({ isAvailable: v })} label="Available for deliveries" disabled={update.isPending} />
      </div>
    </Card>
  );
}

/** Settings is per-role but shares the same section shape. Payments defaults to fiat; crypto is opt-in. */
export function SettingsPage({ role }: { role: Role }) {
  const { section = role === "agent" ? "capabilities" : role === "seller" ? "pickup" : "profile" } = useParams();
  const [crypto, setCrypto] = useState(isCryptoEnabled);
  const SECTIONS = sectionsFor(role);

  return (
    <div className="space-y-6">
      <ScreenHeader eyebrow="ACCOUNT PREFERENCES" title="Settings" description="Your settings are organised around the work you do. Changes are saved to your account and affect only the relevant workspace." />
      <div className="grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)]">
      <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto rounded-[14px] border border-border bg-surface p-1.5 lg:flex-col lg:self-start">
        {SECTIONS.map((s) => (
          <NavLink key={s} to={`/${routeBase(role)}/settings/${s}`} className={clsx("whitespace-nowrap rounded-control px-3 py-2 text-[13.5px] capitalize", s === section ? "bg-primary-subtle text-primary" : "text-body hover:bg-canvas")}>{s}</NavLink>
        ))}
      </nav>
      <div className="min-w-0 space-y-4">
      {section === "payments" && role === "agent" && <ClaimAccountCard />}
      {section === "payments" && (
        <>
        <Card className="space-y-4">
          <h2>Payments</h2>
          <div className="rounded-control border border-border p-3">
            <p className="mb-2 text-[13px] font-medium text-body">Default rail</p>
            <p className="text-[13.5px]">Order payments are processed through the provider shown at checkout. Available payment options depend on the provider and your country. TES wallet deposits and withdrawals have been retired; order payments use EscrowPay.</p>
          </div>
          {FEATURES.ton ? (
            <div className="flex items-center justify-between rounded-control border border-border p-3">
              <div>
                <p className="text-[13.5px] font-medium">Enable crypto payments (TON)</p>
                <p className="text-[12.5px] text-body">Adds a crypto payment option alongside the default rail. Off by default.</p>
              </div>
              <Toggle on={crypto} onChange={(v) => { setCrypto(v); setCryptoEnabled(v); }} label="Enable crypto payments" />
            </div>
          ) : (
            <p className="text-[12.5px] text-body">Crypto payments are not currently supported.</p>
          )}
        </Card>
        <EscrowPaySetupPanel role={role} />
        </>
      )}

      {section === "capabilities" && <CapabilitiesSection />}
      {section === "delivery" && <DeliverySection />}
      {section === "pickup" && <PickupSection />}
      {section === "catalogue" && <CatalogueSection />}
      {section === "channels" && <ChannelsSection role={role} />}

      {section === "profile" && <ProfileSection />}
      {section === "notifications" && <Card><NotificationPreferences withHeading={false} /></Card>}
      {section === "security" && <SecuritySection />}
      {section === "privacy" && <PrivacySection />}
      </div>
      </div>
    </div>
  );
}
