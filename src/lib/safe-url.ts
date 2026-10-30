/** URLs that come from a server response or from user-entered data are checked before they become a link, a popup or an image source.
 *  `javascript:`, `data:text/html` and similar schemes are what turn stored text into script, so only these shapes pass. */
const EXTERNAL = new Set(["https:", "tg:"]);

export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  try { const u = new URL(raw); return EXTERNAL.has(u.protocol) ? u.toString() : null; } catch { return null; }
}
/** A raster image the app itself produced (for example the signature pad). Anything else is not rendered. */
export function safeImageDataUrl(raw: unknown): string | null {
  return typeof raw === "string" && raw.length < 500_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw) ? raw : null;
}
/** Opens a link in a new tab without giving the new page a handle back to this one. Returns false when the URL isn't acceptable. */
export function openExternal(raw: unknown): boolean {
  const url = safeExternalUrl(raw); if (!url) return false;
  window.open(url, "_blank", "noopener,noreferrer"); return true;
}
