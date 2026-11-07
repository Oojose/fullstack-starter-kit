/**
 * Configurable category schemas for "Request a Sourcer" (spec §18). These are DEFAULTS: production reads
 * `category_schemas` (jsonb, admin-editable) and falls back to these. Nothing about a category is hard-coded in the UI.
 */
import { CATALOG } from "./catalog.ts";
export type FieldType = "text" | "textarea" | "number" | "select" | "boolean";
export interface SchemaField { key: string; label: string; type: FieldType; required?: boolean; options?: string[]; unit?: string; help?: string; min?: number; showIf?: { key: string; equals: string | boolean } }
export interface CategorySchema { id: string; label: string; fields: SchemaField[]; allowCustomAttributes: boolean }

const GENERAL_SCHEMA: CategorySchema = { id: "general", label: "General goods", allowCustomAttributes: true, fields: [] };
export const DEFAULT_CATEGORY_SCHEMAS: CategorySchema[] = [
  { id: "electronics", label: "Phones & electronics", allowCustomAttributes: true, fields: [
    { key: "brand", label: "Brand", type: "text", required: true },
    { key: "model", label: "Model", type: "text", required: true },
    { key: "specification", label: "Specification", type: "textarea", help: "Storage, RAM, screen size, colour…" },
    { key: "condition", label: "Condition", type: "select", required: true, options: ["new", "used", "refurbished"] },
    { key: "serialNumberRequired", label: "Record the serial number / IMEI", type: "boolean" },
    { key: "warrantyMonths", label: "Warranty wanted", type: "number", unit: "months", min: 0, showIf: { key: "condition", equals: "new" } },
  ] },
  { id: "food", label: "Food & groceries", allowCustomAttributes: true, fields: [
    { key: "productType", label: "Product type", type: "text", required: true },
    { key: "freshness", label: "Freshness", type: "select", required: true, options: ["fresh", "chilled", "frozen", "dried / shelf-stable"] },
    { key: "packaging", label: "Packaging", type: "text" },
    { key: "minShelfLifeDays", label: "Minimum shelf life", type: "number", unit: "days", min: 0, help: "Expiry requirement" },
    { key: "unit", label: "Unit", type: "select", required: true, options: ["kg", "bag", "crate", "carton", "piece"] },
    { key: "inspectionRequirements", label: "Inspection requirements", type: "textarea" },
  ] },
  { id: "meat", label: "Meat, fish & poultry", allowCustomAttributes: true, fields: [
    { key: "animal", label: "Animal / type", type: "select", required: true, options: ["beef", "goat", "chicken", "pork", "fish", "other"] },
    { key: "cut", label: "Cut", type: "text", required: true },
    { key: "weightKg", label: "Weight", type: "number", unit: "kg", required: true, min: 0.1 },
    { key: "freshness", label: "Freshness", type: "select", required: true, options: ["fresh", "chilled", "frozen"] },
    { key: "processing", label: "Processing", type: "select", options: ["whole", "portioned", "boneless", "minced"] },
    { key: "hygieneRequirements", label: "Hygiene requirements", type: "textarea" },
    { key: "packaging", label: "Packaging", type: "text" },
  ] },
  GENERAL_SCHEMA,
];
// The rest of the broad catalogue (see catalog.ts) uses the plain form: product name, quantity, budget, free-text details, plus custom attributes.
for (const cat of CATALOG) {
  if (!DEFAULT_CATEGORY_SCHEMAS.some((x) => x.id === cat.id)) DEFAULT_CATEGORY_SCHEMAS.push({ id: cat.id, label: cat.label, allowCustomAttributes: true, fields: [] });
}

export function getCategorySchema(id: string, schemas: CategorySchema[] = DEFAULT_CATEGORY_SCHEMAS): CategorySchema {
  return schemas.find((s) => s.id === id) ?? schemas.find((s) => s.id === "general") ?? GENERAL_SCHEMA;
}

export function visibleFields(schema: CategorySchema, attrs: Record<string, unknown>): SchemaField[] {
  return schema.fields.filter((f) => !f.showIf || attrs[f.showIf.key] === f.showIf.equals);
}

export function validateCategoryAttributes(schema: CategorySchema, attrs: Record<string, unknown>, custom: { key: string; value: string }[] = []): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  for (const f of visibleFields(schema, attrs)) {
    const v = attrs[f.key];
    const empty = v === undefined || v === null || (typeof v === "string" && v.trim() === "");
    if (f.required && empty) { errors[f.key] = `${f.label} is required.`; continue; }
    if (empty) continue;
    if (f.type === "number") { const n = Number(v); if (!Number.isFinite(n)) errors[f.key] = `${f.label} must be a number.`; else if (f.min != null && n < f.min) errors[f.key] = `${f.label} must be at least ${f.min}.`; }
    if (f.type === "select" && f.options && !f.options.includes(String(v))) errors[f.key] = `Choose one of the listed options for ${f.label}.`;
  }
  if (custom.length && !schema.allowCustomAttributes) errors.custom = "This category doesn't take custom attributes.";
  const seen = new Set<string>();
  custom.forEach((c, i) => {
    const k = c.key.trim().toLowerCase();
    if (!k || !c.value.trim()) errors[`custom_${i}`] = "Fill in both the name and the value, or remove the row.";
    else if (seen.has(k)) errors[`custom_${i}`] = `"${c.key}" is listed twice.`;
    seen.add(k);
  });
  return { ok: Object.keys(errors).length === 0, errors };
}
