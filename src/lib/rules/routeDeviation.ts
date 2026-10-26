/** Route-deviation rules, mirroring geo_point_segment_m() and shipment_record_point() in the database. */
export interface LatLng { lat: number; lng: number }
const R = 6371008.8;
export function distanceM(a: LatLng, b: LatLng): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function pointToSegmentM(p: LatLng, a: LatLng, b: LatLng): number {
  const kx = 111320 * Math.cos((p.lat * Math.PI) / 180), ky = 110540;
  const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * ky, bx = (b.lng - p.lng) * kx, by = (b.lat - p.lat) * ky;
  const dx = bx - ax, dy = by - ay;
  if (dx === 0 && dy === 0) return Math.hypot(ax, ay);
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
  return Math.hypot(ax + t * dx, ay + t * dy);
}
/** Distance from the planned path. With no route, a straight corridor between origin and destination is used. No data -> null (never an alert). */
export function offRouteM(p: LatLng, route: LatLng[] | null, origin?: LatLng, dest?: LatLng): number | null {
  if (route && route.length >= 2) { let m = Infinity; for (let i = 0; i < route.length - 1; i++) m = Math.min(m, pointToSegmentM(p, route[i], route[i + 1])); return m; }
  return origin && dest ? pointToSegmentM(p, origin, dest) : null;
}
/** Alert only after `consecutive` latest points all exceed the threshold: one noisy fix must not alarm anyone. */
export function shouldAlert(recentOffRoute: (number | null)[], thresholdM: number, consecutive: number): boolean {
  if (recentOffRoute.length < consecutive) return false;
  return recentOffRoute.slice(-consecutive).every((d) => d !== null && d > thresholdM);
}
export type PointVerdict = "accept" | "reject_time" | "reject_inaccurate" | "rate_limited" | "invalid";
export function judgePoint(o: { lat: number; lng: number; accuracyM: number | null; recordedAt: number; now: number; lastPointAt: number | null; maxAccuracyM: number; minIntervalS: number }): PointVerdict {
  if (!Number.isFinite(o.lat) || !Number.isFinite(o.lng) || Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180) return "invalid";
  if (o.recordedAt > o.now + 60_000 || o.recordedAt < o.now - 600_000) return "reject_time";
  if (o.accuracyM === null || o.accuracyM > o.maxAccuracyM) return "reject_inaccurate";
  if (o.lastPointAt !== null && o.recordedAt < o.lastPointAt + o.minIntervalS * 1000) return "rate_limited";
  return "accept";
}
