/** Demo-only place list (approximate city/district centres). Production geocodes through the
 *  geocode-address Edge Function; this exists so the location flow is fully usable without an API key. */
export interface GazetteerEntry { name: string; city: string; lat: number; lng: number }
export const GAZETTEER: GazetteerEntry[] = [
  { name: "Lagos", city: "Lagos", lat: 6.5244, lng: 3.3792 }, { name: "Ikeja, Lagos", city: "Lagos", lat: 6.6018, lng: 3.3515 },
  { name: "Lekki, Lagos", city: "Lagos", lat: 6.4698, lng: 3.5852 }, { name: "Victoria Island, Lagos", city: "Lagos", lat: 6.4281, lng: 3.4219 },
  { name: "Abuja", city: "Abuja", lat: 9.0765, lng: 7.3986 }, { name: "Port Harcourt", city: "Port Harcourt", lat: 4.8156, lng: 7.0498 },
  { name: "Kano", city: "Kano", lat: 12.0022, lng: 8.592 }, { name: "Ibadan", city: "Ibadan", lat: 7.3775, lng: 3.947 },
  { name: "Kaduna", city: "Kaduna", lat: 10.5105, lng: 7.4165 }, { name: "Enugu", city: "Enugu", lat: 6.4584, lng: 7.5464 },
  { name: "Benin City", city: "Benin City", lat: 6.335, lng: 5.6037 }, { name: "Onitsha", city: "Onitsha", lat: 6.1498, lng: 6.7857 },
  { name: "Aba", city: "Aba", lat: 5.1066, lng: 7.3667 }, { name: "Owerri", city: "Owerri", lat: 5.4836, lng: 7.0333 },
  { name: "Jos", city: "Jos", lat: 9.8965, lng: 8.8583 }, { name: "Abeokuta", city: "Abeokuta", lat: 7.1475, lng: 3.3619 },
];
export function searchGazetteer(q: string): GazetteerEntry[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const exact = GAZETTEER.filter((g) => g.name.toLowerCase() === needle);
  return exact.length ? exact : GAZETTEER.filter((g) => g.name.toLowerCase().includes(needle));
}
