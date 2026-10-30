import { useId, useMemo, useState } from "react";
import { X } from "lucide-react";
import { CATALOG_GROUPS, CATALOG, OTHER_CATEGORY, categoriesByGroup, categoryLabel, cleanFreeText, suggestCategories, type CatalogCategory } from "@/shared/catalog";

const inputCls = "w-full rounded-control border border-border bg-surface px-3 py-2 text-[13.5px]";

/** Only offer categories the database currently has active (admins can retire some); the catalogue is the fallback when that list is unavailable. */
function visibleGroups(allowed?: string[]) {
  const ok = (c: CatalogCategory) => !allowed || allowed.includes(c.id);
  return categoriesByGroup().map((g) => ({ group: g.group, items: g.items.filter(ok) })).filter((g) => g.items.length > 0);
}

/** One category, grouped, with a plain "Something else" way out. `productText` (what the person typed as the item) drives a suggestion. */
export function CategorySelect({ id, label = "Category", value, onChange, allowed, productText = "", help }: {
  id: string; label?: string; value: string; onChange: (id: string) => void; allowed?: string[]; productText?: string; help?: string;
}) {
  const hintId = useId();
  const suggestions = useMemo(() => suggestCategories(productText).filter((s) => s.id !== value && (!allowed || allowed.includes(s.id))), [productText, value, allowed]);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium">{label}</label>
      <select id={id} className={inputCls} value={value} aria-describedby={help || suggestions.length ? hintId : undefined} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Choose a category…</option>
        {visibleGroups(allowed).map(({ group, items }) => (
          <optgroup key={group.id} label={group.label}>{items.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</optgroup>
        ))}
      </select>
      <div id={hintId} aria-live="polite" className="mt-1 text-[12px] text-body">
        {help && <p>{help}</p>}
        {suggestions.length > 0 && (
          <p>Looks like: {suggestions.map((s, i) => (
            <span key={s.id}>{i > 0 && ", "}<button type="button" className="text-primary underline underline-offset-2" onClick={() => onChange(s.id)}>{s.label}</button></span>
          ))}</p>
        )}
      </div>
    </div>
  );
}

/** Many categories (what a seller sells / a sourcer can buy), searchable, plus free-text "other things I handle". */
export function CategoryMultiPicker({ value, onChange, offerings, onOfferingsChange, allowed, error }: {
  value: string[]; onChange: (ids: string[]) => void; offerings: string[]; onOfferingsChange: (o: string[]) => void; allowed?: string[]; error?: string;
}) {
  const [q, setQ] = useState(""); const [draft, setDraft] = useState("");
  const groups = visibleGroups(allowed);
  const needle = q.trim().toLowerCase();
  const match = (c: CatalogCategory) => !needle || c.label.toLowerCase().includes(needle) || c.keywords.some((k) => k.includes(needle));
  const toggle = (cid: string) => onChange(value.includes(cid) ? value.filter((x) => x !== cid) : [...value, cid]);
  const addOffering = () => {
    const t = cleanFreeText(draft, 60);
    if (t.length < 2 || offerings.length >= 30 || offerings.some((o) => o.toLowerCase() === t.toLowerCase())) { setDraft(""); return; }
    onOfferingsChange([...offerings, t]); setDraft("");
  };
  const shown = groups.map((g) => ({ ...g, items: g.items.filter(match) })).filter((g) => g.items.length > 0);
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="cat-search" className="mb-1 block text-[13px] font-medium">Find a category</label>
        <input id="cat-search" type="search" className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. generator, tomatoes, tailoring" autoComplete="off" />
        <p className="mt-1 text-[12px] text-body" aria-live="polite">{value.length} selected{needle && shown.length === 0 ? " · nothing matches — add it below in your own words" : ""}</p>
      </div>
      {shown.map(({ group, items }) => (
        <fieldset key={group.id} className="rounded-control border border-border p-3">
          <legend className="px-1 text-[13px] font-semibold">{group.label} <span className="font-normal text-body">· {group.help}</span></legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {items.map((c) => (
              <label key={c.id} className="flex min-h-10 cursor-pointer items-center gap-2 rounded-control px-2 text-[13.5px] hover:bg-canvas">
                <input type="checkbox" className="h-4 w-4" checked={value.includes(c.id)} onChange={() => toggle(c.id)} />{c.label}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div>
        <label htmlFor="offering-input" className="mb-1 block text-[13px] font-medium">Anything else you handle <span className="font-normal text-body">(your own words, optional)</span></label>
        <div className="flex gap-2">
          <input id="offering-input" className={inputCls} value={draft} maxLength={60} placeholder="e.g. church uniforms, cold-room hire"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); addOffering(); } }} />
          <button type="button" onClick={addOffering} className="min-h-10 shrink-0 rounded-control border border-border px-3 text-[13px] font-medium hover:bg-canvas">Add</button>
        </div>
        {offerings.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Things you added">
            {offerings.map((o) => (
              <li key={o} className="flex items-center gap-1 rounded-full border border-border bg-surface py-1 pl-3 pr-1 text-[13px]">
                {o}<button type="button" aria-label={`Remove ${o}`} onClick={() => onOfferingsChange(offerings.filter((x) => x !== o))} className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-canvas"><X className="h-3.5 w-3.5" aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    </div>
  );
}

export { CATALOG_GROUPS, CATALOG, OTHER_CATEGORY, categoryLabel };
