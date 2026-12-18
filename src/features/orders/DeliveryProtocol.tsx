import { useState } from "react";
import { safeImageDataUrl } from "@/lib/safe-url";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MapPin, AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { SignaturePad } from "@/components/ui/SignaturePad";
import { EvidencePicker, EvidenceList } from "@/features/sourcing/Collaboration";
import { ordersRepository } from "@/lib/repositories";
import { pushToast } from "@/lib/toast-store";
import { handoverFlags, handoverProblem, receiptConcern, reportsDisagree, orderQuantity, type Condition, type GeoPoint } from "@/lib/handover";
import type { EvidenceItem, EvidenceKind } from "@/lib/collaboration";
import type { Order } from "@/types/domain";

const inputCls = "min-h-10 w-full rounded-control border border-border px-3 text-[13.5px]";
const CONDITIONS: Condition[] = ["good", "partial", "damaged"];
function useRefresh(orderId: string) {
  const qc = useQueryClient();
  return () => { qc.invalidateQueries({ queryKey: ["order", orderId] }); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["payments"] }); qc.invalidateQueries({ queryKey: ["notifications"] }); };
}
const deliveryPoint = (o: Order) => (o.deliveryLat != null && o.deliveryLng != null ? { lat: o.deliveryLat, lng: o.deliveryLng } : null);
const EVIDENCE_KINDS = new Set<EvidenceKind>(["photo", "video", "document", "receipt", "bank_transfer_proof", "pos_receipt", "cash_receipt", "invoice", "other"]);
function evidenceForDisplay(items: { kind: string; caption: string; fileName: string | null; storagePath: string | null; mime: string | null; sizeBytes: number | null }[]): EvidenceItem[] {
  return items.flatMap((item) => EVIDENCE_KINDS.has(item.kind as EvidenceKind) ? [{ ...item, kind: item.kind as EvidenceKind }] : []);
}

function ConditionPicker({ value, onChange }: { value: Condition; onChange: (c: Condition) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Condition of goods">
      {CONDITIONS.map((c) => <button key={c} type="button" aria-pressed={value === c} onClick={() => onChange(c)} className={`min-h-10 rounded-control border px-3 text-[13px] font-medium capitalize ${value === c ? "border-primary/40 bg-primary-subtle text-primary" : "border-border bg-surface text-body hover:bg-canvas"}`}>{c}</button>)}
    </div>
  );
}

/** What the buyer asked for at delivery (§7) — shown to the transporter and the seller. */
export function DeliveryRequirements({ order }: { order: Order }) {
  if (!order.deliveryRequirements && !order.specialHandling) return null;
  return (
    <Card className="space-y-1">
      <h2>Delivery instructions</h2>
      {order.deliveryRequirements && <p className="whitespace-pre-wrap text-[13.5px]">{order.deliveryRequirements}</p>}
      {order.specialHandling && <p className="text-[13px] text-body"><b>Special handling:</b> {order.specialHandling}</p>}
    </Card>
  );
}

/** Transporter: attest the handover. Not payment, and not the buyer's receipt. */
export function HandoverForm({ order }: { order: Order }) {
  const refresh = useRefresh(order.id);
  const ordered = orderQuantity(order);
  const [otp, setOtp] = useState(""); const [condition, setCondition] = useState<Condition>("good");
  const [qty, setQty] = useState(String(ordered)); const [recipient, setRecipient] = useState(order.buyerName);
  const [noteText, setNoteText] = useState(""); const [signature, setSignature] = useState<string | null>(null);
  const [photos, setPhotos] = useState<EvidenceItem[]>([]); const [location, setLocation] = useState<GeoPoint | null>(null); const [locMsg, setLocMsg] = useState("");
  const report = { otp, condition, quantityDelivered: qty.trim() === "" ? null : Number(qty), recipientName: recipient, note: noteText, signature, evidence: photos, location };
  const problem = handoverProblem(report, ordered);
  const flags = handoverFlags(report, ordered, deliveryPoint(order));
  const capture = () => {
    if (!navigator.geolocation) { setLocMsg("This device can't share its location."); return; }
    setLocMsg("Finding you…");
    navigator.geolocation.getCurrentPosition((p) => { setLocation({ lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: Math.round(p.coords.accuracy) }); setLocMsg(""); }, () => setLocMsg("Couldn't get your location. You can still record the handover."), { enableHighAccuracy: true, timeout: 10000 });
  };
  const record = useMutation({
    mutationFn: () => ordersRepository.recordHandover(order.id, report),
    onSuccess: () => { refresh(); pushToast("success", "Handover recorded. The buyer now confirms receipt."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>Record handover</h2>
      <p className="text-[13px] text-body">Hand over the goods, then ask the buyer for the 6-digit code from their TES app. Your report is kept separately from the buyer's own receipt.</p>
      <div>
        <label htmlFor="otp" className="mb-1 block text-[13px] font-medium">Buyer's handover code</label>
        <input id="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} placeholder="000000" className="min-h-11 w-40 rounded-control border border-border px-3 font-mono text-[18px] tracking-[0.25em]" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="ho-qty" className="mb-1 block text-[13px] font-medium">Handed over (ordered {ordered})</label><input id="ho-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} className={inputCls} /></div>
        <div><label htmlFor="ho-who" className="mb-1 block text-[13px] font-medium">Received by</label><input id="ho-who" value={recipient} onChange={(e) => setRecipient(e.target.value)} className={inputCls} /></div>
      </div>
      <ConditionPicker value={condition} onChange={setCondition} />
      <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={condition === "good" ? "Optional note" : "What's wrong? (required)"} aria-label="Note" className={inputCls} />
      <div><p className="mb-1 text-[13px] font-medium">Photos {condition === "damaged" ? "(required for damage)" : "(optional)"}</p>
        <EvidencePicker requestId={order.id} items={photos} onChange={setPhotos} kind="photo" label="Add photos" max={8} accept="image/*" upload={(f) => ordersRepository.uploadDeliveryPhoto(order.id, f)} /></div>
      <SignaturePad onChange={setSignature} />
      <div className="space-y-1">
        <Button type="button" variant="secondary" onClick={capture}><MapPin className="mr-1.5 h-4 w-4" aria-hidden />{location ? "Update my location" : "Add my location"}</Button>
        {location && <p className="text-[12.5px] text-body">Location saved{location.accuracyM != null ? ` (±${location.accuracyM} m)` : ""}.</p>}
        {locMsg && <p role="status" className="text-[12.5px] text-body">{locMsg}</p>}
      </div>
      {flags.length > 0 && <ul className="space-y-1 rounded-control bg-canvas p-2.5 text-[12.5px] text-body">{flags.map((f) => <li key={f.code}>• {f.text}</li>)}</ul>}
      {otp.length === 6 && problem && <p role="alert" className="text-[12.5px] text-danger">{problem}</p>}
      <Button disabled={Boolean(problem)} loading={record.isPending} onClick={() => record.mutate()}>Record handover</Button>
    </Card>
  );
}

/** The transporter's report, as the buyer (and seller) see it. Flags are information — they never block or settle anything. */
export function HandoverSummary({ order, viewer }: { order: Order; viewer: "buyer" | "seller" | "agent" | "admin" }) {
  const h = order.handoverReport; if (!h) return null;
  const flags = handoverFlags({ condition: h.condition, quantityDelivered: h.quantityDelivered, signature: h.signature ?? null, location: h.location ? { lat: h.location.lat, lng: h.location.lng, accuracyM: h.location.accuracyM ?? null } : null }, orderQuantity(order), deliveryPoint(order));
  return (
    <Card className="space-y-2">
      <h2>Transporter's report</h2>
      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[13.5px]">
        <dt className="text-body">Handed over</dt><dd>{h.quantityDelivered ?? "—"} of {orderQuantity(order)}</dd>
        <dt className="text-body">Received by</dt><dd>{h.recipientName || "—"}</dd>
        <dt className="text-body">Condition</dt><dd className="capitalize">{h.condition}</dd>
        {h.note && <><dt className="text-body">Note</dt><dd>{h.note}</dd></>}
        <dt className="text-body">Signature</dt><dd>{safeImageDataUrl(h.signature) ? <img src={safeImageDataUrl(h.signature)!} alt="Recipient's signature" className="h-14 rounded border border-border bg-white" /> : h.hasSignature ? "Signed" : "Not signed"}</dd>
        {h.location && <><dt className="text-body">Location</dt><dd>{h.location.lat.toFixed(4)}, {h.location.lng.toFixed(4)}{h.location.accuracyM != null ? ` (±${h.location.accuracyM} m)` : ""}</dd></>}
      </dl>
      <EvidenceList items={evidenceForDisplay(h.evidence)} />
      {flags.length > 0 && viewer !== "agent" && <ul className="space-y-1 rounded-control bg-warning-subtle p-2.5 text-[12.5px]">{flags.map((f) => <li key={f.code} className="flex gap-1.5"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{f.text}</li>)}</ul>}
    </Card>
  );
}

/** Buyer: what actually arrived. Receipt is not automatic payment — what happens next depends on the agreed terms. */
export function ReceiptForm({ order, onReport, inspection }: { order: Order; onReport: () => void; inspection: boolean }) {
  const refresh = useRefresh(order.id);
  const ordered = orderQuantity(order);
  const confirmed = Boolean(order.receiptConfirmedAt);
  const [knowingly, setKnowingly] = useState(false);
  const [qty, setQty] = useState(String(order.handoverReport?.quantityDelivered ?? ordered)); const [condition, setCondition] = useState<Condition>("good"); const [noteText, setNoteText] = useState("");
  const report = { quantityReceived: qty.trim() === "" ? null : Number(qty), condition, note: noteText };
  const concern = receiptConcern(report, ordered);
  const confirm = useMutation({
    mutationFn: () => ordersRepository.confirmDelivery(order.id, confirmed ? undefined : report),
    onSuccess: (r) => { refresh(); pushToast("success", r.settled ? "Receipt confirmed. The provider release was recorded." : "Receipt confirmed. Your 24-hour inspection period has started."); },
    onError: (e: Error) => pushToast("error", e.message),
  });
  return (
    <Card className="space-y-3">
      <h2>{confirmed ? "Inspection period" : "Confirm what you received"}</h2>
      <p className="text-[13px] text-body">
        {confirmed ? "Your 24-hour inspection period is active. Confirm payment release if you're satisfied, or report a problem before it ends."
          : inspection ? "Check the goods first. Confirming starts the agreed 24-hour inspection period. In live mode, the payment provider holds the order payment until the period ends unless you report a problem."
            : "Check the goods first. In live mode, confirming receipt triggers the payment provider's release of the order payment; there is no inspection period on this order."}
      </p>
      {!confirmed && <>
        <div><label htmlFor="rc-qty" className="mb-1 block text-[13px] font-medium">How many arrived? (ordered {ordered})</label><input id="rc-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} className={`${inputCls} w-32`} /></div>
        <ConditionPicker value={condition} onChange={setCondition} />
        <input value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Optional note" aria-label="Note" className={inputCls} />
        {concern && <p role="status" className="flex gap-1.5 rounded-control bg-warning-subtle p-2.5 text-[12.5px]"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{concern}</p>}
        {concern && <label className="flex items-start gap-2 text-[13px]"><input type="checkbox" checked={knowingly} onChange={(e) => setKnowingly(e.target.checked)} className="mt-1 h-4 w-4" />I understand, and I still want to confirm receipt and move toward releasing payment.</label>}
      </>}
      <div className="flex flex-wrap gap-2">
        <Button loading={confirm.isPending} disabled={!confirmed && Boolean(concern) && !knowingly} onClick={() => confirm.mutate()}>{confirmed ? "Confirm payment release" : inspection ? "I received it — start inspection" : "I received it — confirm payment release"}</Button>
        <Button variant="destructive" onClick={onReport}>Report a problem</Button>
      </div>
    </Card>
  );
}

/** For admins resolving a dispute: where the transporter's and the buyer's reports differ. */
export function ReportsComparison({ order }: { order: Order }) {
  if (!order.handoverReport || !order.receiptReport) return null;
  const diffs = reportsDisagree(order.handoverReport, order.receiptReport);
  return (
    <div className="rounded-control border border-border p-3 text-[13px]">
      <p className="mb-1 font-medium">Transporter vs buyer</p>
      {diffs.length ? <ul className="space-y-1">{diffs.map((d) => <li key={d}>• {d}</li>)}</ul> : <p className="text-body">The two reports agree.</p>}
    </div>
  );
}
