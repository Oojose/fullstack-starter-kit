/**
 * Broad catalogue of goods, market items and services. This is a *guide*, never a gate:
 *  - every product name is free text (the catalogue only helps people and matching find each other);
 *  - anything that doesn't fit picks "Something else" (`other`) and describes it in their own words;
 *  - the ids below are seeded into `category_schemas` (see migration 20261030100000) so every existing check that
 *    validates a category id keeps working. Admins can add or retire categories there without a release.
 * Mirrored byte-for-byte in supabase/functions/_shared/catalog.ts (a test keeps them identical).
 */
export type CatalogGroupId = "goods" | "market" | "services" | "other";
export interface CatalogGroup { id: CatalogGroupId; label: string; help: string }
export interface CatalogCategory { id: string; label: string; group: CatalogGroupId; keywords: string[] }

export const OTHER_CATEGORY = "other";
export const GENERAL_CATEGORY = "general";

export const CATALOG_GROUPS: CatalogGroup[] = [
  { id: "goods", label: "Goods", help: "Things that are made, grown or imported" },
  { id: "market", label: "Market & wholesale", help: "Open-market, bulk and trader stock" },
  { id: "services", label: "Services", help: "Work done for you" },
  { id: "other", label: "Something else", help: "Anything not listed — describe it in your own words" },
];

const c = (id: string, label: string, group: CatalogGroupId, keywords: string[] = []): CatalogCategory => ({ id, label, group, keywords });

export const CATALOG: CatalogCategory[] = [
  // Goods
  c("electronics", "Phones & electronics", "goods", ["phone", "iphone", "samsung", "tv", "speaker", "camera", "headphone", "tablet", "gadget", "imei"]),
  c("computers", "Computers & office technology", "goods", ["laptop", "desktop", "printer", "router", "monitor", "keyboard", "server", "toner", "thinkpad"]),
  c("fashion", "Clothing & fashion", "goods", ["clothes", "dress", "shirt", "jeans", "ankara", "lace", "uniform", "suit", "native wear"]),
  c("footwear-bags", "Footwear & bags", "goods", ["shoe", "sneaker", "sandal", "handbag", "backpack", "luggage"]),
  c("beauty", "Beauty & personal care", "goods", ["cosmetic", "perfume", "hair", "wig", "skincare", "soap", "makeup"]),
  c("health-supplies", "Health & wellness supplies (non-prescription)", "goods", ["vitamin", "supplement", "sanitiser", "mask", "first aid", "mobility"]),
  c("home-furniture", "Home & furniture", "goods", ["sofa", "bed", "mattress", "chair", "table", "curtain", "rug", "wardrobe"]),
  c("appliances", "Kitchen & home appliances", "goods", ["fridge", "freezer", "cooker", "blender", "air conditioner", "ac", "microwave", "fan", "washing machine"]),
  c("building", "Building & hardware", "goods", ["cement", "tile", "paint", "pipe", "roofing", "nail", "door", "window", "plumbing", "sand", "granite"]),
  c("electrical-energy", "Electrical, solar & power", "goods", ["solar", "inverter", "battery", "generator", "cable", "transformer", "bulb", "panel"]),
  c("industrial", "Industrial & machinery", "goods", ["machine", "pump", "tool", "welding", "forklift", "bearing", "equipment"]),
  c("auto-parts", "Vehicles & spare parts", "goods", ["car", "tyre", "tire", "engine", "brake", "motorcycle", "spare part", "tricycle"]),
  c("agri-inputs", "Farm inputs & equipment", "goods", ["fertiliser", "seed", "feed", "tractor", "sprayer", "irrigation", "chick", "pesticide"]),
  c("baby-kids", "Baby & children", "goods", ["diaper", "toy", "stroller", "baby", "school bag"]),
  c("stationery-books", "Books, stationery & school supplies", "goods", ["book", "pen", "paper", "notebook", "textbook", "exercise book"]),
  c("sports-leisure", "Sports, music & leisure", "goods", ["ball", "gym", "guitar", "keyboard instrument", "bicycle", "game"]),
  c("jewellery", "Jewellery & watches", "goods", ["gold", "ring", "necklace", "watch", "bead"]),
  c("art-crafts", "Art, crafts & collectibles", "goods", ["painting", "sculpture", "antique", "handmade", "carving"]),
  c("textiles", "Fabrics & textiles", "goods", ["fabric", "cotton", "aso oke", "lace material", "thread", "wholesale cloth"]),
  c("packaging-print", "Packaging & printing materials", "goods", ["carton", "bottle", "label", "nylon", "ink", "branding"]),
  c("pets", "Pets & pet supplies", "goods", ["dog", "cat", "pet food", "cage", "aquarium"]),
  c("rare-imported", "Scarce or imported items", "goods", ["rare", "imported", "scarce", "hard to find", "discontinued", "overseas"]),
  // Market & wholesale
  c("food", "Food & groceries", "market", ["rice", "beans", "garri", "oil", "flour", "sugar", "spice", "pepper", "tomato", "yam", "provisions", "beverage"]),
  c("produce", "Fresh produce (fruit, vegetables, tubers)", "market", ["vegetable", "fruit", "plantain", "onion", "cassava", "ugu", "okra"]),
  c("meat", "Meat, fish & poultry", "market", ["beef", "goat", "chicken", "fish", "turkey", "egg", "ponmo", "crayfish", "catfish"]),
  c("market-wholesale", "Wholesale & bulk stock", "market", ["bulk", "carton", "bag", "wholesale", "bale", "pallet", "trader"]),
  c("market-stall", "Market-stall goods (mixed)", "market", ["stall", "shop", "retail", "mixed", "provision store"]),
  c("thrift", "Second-hand & thrift", "market", ["used", "thrift", "okrika", "second hand", "refurbished"]),
  // Services
  c("svc-repairs", "Repairs & maintenance", "services", ["repair", "fix", "mechanic", "plumber", "electrician", "technician", "servicing"]),
  c("svc-installation", "Installation & fitting", "services", ["install", "fit", "mount", "wiring", "solar installation", "cctv"]),
  c("svc-cleaning", "Cleaning & facility services", "services", ["clean", "laundry", "fumigation", "gardening", "security"]),
  c("svc-events", "Events, catering & hospitality", "services", ["catering", "event", "decor", "mc", "dj", "party", "venue", "photography"]),
  c("svc-design-print", "Design, printing & media", "services", ["design", "logo", "printing", "branding", "video", "photography", "website"]),
  c("svc-professional", "Professional & business services", "services", ["legal", "accounting", "consulting", "tax", "survey", "architect", "translation"]),
  c("svc-tech", "Software & IT services", "services", ["software", "app", "web", "it support", "network", "data"]),
  c("svc-moving", "Moving, hauling & errands", "services", ["moving", "relocation", "haulage", "errand", "pickup", "dispatch rider"]),
  c("svc-personal", "Beauty, tailoring & personal services", "services", ["tailor", "barber", "makeup artist", "hair", "massage", "sewing"]),
  c("svc-education", "Training & tutoring", "services", ["lesson", "tutor", "training", "coaching", "course"]),
  c("svc-construction", "Construction & renovation work", "services", ["build", "renovate", "paint job", "tiling", "carpentry", "pop ceiling", "welding"]),
  // Catch-alls
  c(GENERAL_CATEGORY, "General goods", "other", ["general", "mixed", "assorted"]),
  c(OTHER_CATEGORY, "Something else — I'll describe it", "other", ["other", "anything", "custom"]),
];

const BY_ID = new Map(CATALOG.map((x) => [x.id, x]));
export const isKnownCategory = (id: string) => BY_ID.has(id);
export const categoryLabel = (id: string) => BY_ID.get(id)?.label ?? (id ? id.replace(/[-_]/g, " ") : "Uncategorised");
export const categoriesByGroup = (): { group: CatalogGroup; items: CatalogCategory[] }[] => CATALOG_GROUPS.map((g) => ({ group: g, items: CATALOG.filter((x) => x.group === g.id) })).filter((x) => x.items.length > 0);

/** Trim, collapse whitespace, drop control characters, cap length. Applied to every free-text product/offer field before it is stored or matched. */
export function cleanFreeText(s: unknown, max = 200): string {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Rank categories for what someone typed ("fix my fridge" → Repairs, Appliances). Empty query → []. Never returns more than `limit`. */
export function suggestCategories(text: string, limit = 3): CatalogCategory[] {
  const q = norm(text); if (!q) return [];
  const words = q.split(" ").filter((w) => w.length > 1);
  const scored = CATALOG.filter((x) => x.id !== OTHER_CATEGORY && x.id !== GENERAL_CATEGORY).map((x) => {
    const label = norm(x.label); let s = 0;
    if (label.includes(q)) s += 5;
    for (const k of x.keywords) { const nk = norm(k); if (q.includes(nk)) s += nk.includes(" ") ? 4 : 3; else if (words.some((w) => w.length > 2 && (nk.startsWith(w) || w.startsWith(nk)))) s += 1; }
    for (const w of words) if (w.length > 2 && label.includes(w)) s += 1;
    return { x, s };
  }).filter((r) => r.s > 0).sort((a, b) => b.s - a.s || a.x.label.localeCompare(b.x.label));
  return scored.slice(0, limit).map((r) => r.x);
}

/** A category id the system can store: a known id, else "other". Free text is never used as an id. */
export const resolveCategoryId = (id: unknown): string => (typeof id === "string" && BY_ID.has(id) ? id : OTHER_CATEGORY);

/** Does a sourcer/seller who lists `offered` category ids and free-text `offerings` cover a request? "other" requests are open to everyone available; keyword hits on free text count. */
export function coversRequest(offered: string[], offerings: string[], category: string, productText: string): { covers: boolean; strength: number } {
  if (offered.includes(category)) return { covers: true, strength: 1 };
  const q = norm(productText);
  if (q && offerings.some((o) => { const n = norm(o); return n.length > 2 && (q.includes(n) || n.includes(q)); })) return { covers: true, strength: 0.8 };
  if (category === OTHER_CATEGORY || category === GENERAL_CATEGORY) return { covers: true, strength: 0.4 };
  if (offered.includes(GENERAL_CATEGORY) || offered.includes(OTHER_CATEGORY)) return { covers: true, strength: 0.5 };
  return { covers: false, strength: 0 };
}
