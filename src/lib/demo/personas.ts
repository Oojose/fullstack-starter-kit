import type { Role, VehicleMode } from "@/types/domain";
import type { SourcerServiceArea, SourcerStats } from "@/lib/sourcing";

/** Named people for demo mode. Each browser tab picks ONE (sessionStorage), so two tabs can be two
 *  different people transacting through the same shared store — instead of one simulated user. */
export interface Persona {
  id: string; role: Role; name: string; email: string; blurb: string;
  agent?: { vehicleType: VehicleMode; serviceCity: string; serviceRadiusKm: number; stats: AgentStats };
  /** People who buy goods in open markets on a client's behalf. */
  sourcer?: { categories: string[]; areas: SourcerServiceArea[]; languages: string[]; handling: string[]; verification: "unverified" | "pending" | "verified"; stats: SourcerStats };
}
export interface AgentStats { totalOffered: number; totalAccepted: number; totalDeclined: number; totalExpired: number; totalCompleted: number; totalFailed: number; rating: number }

const veteran: AgentStats = { totalOffered: 80, totalAccepted: 72, totalDeclined: 6, totalExpired: 2, totalCompleted: 70, totalFailed: 2, rating: 4.8 };
const flaky: AgentStats = { totalOffered: 40, totalAccepted: 38, totalDeclined: 1, totalExpired: 1, totalCompleted: 28, totalFailed: 10, rating: 4.1 };
const fresh: AgentStats = { totalOffered: 0, totalAccepted: 0, totalDeclined: 0, totalExpired: 0, totalCompleted: 0, totalFailed: 0, rating: 0 };

const sStats = (o: Partial<SourcerStats>): SourcerStats => ({ offered: 0, accepted: 0, rejected: 0, expired: 0, cancelledAfterAccept: 0, completed: 0, failed: 0, disputes: 0, avgResponseMinutes: null, rating: null, activeJobs: 0, lastFailureAt: null, ...o });
const area = (marketId: string | null, state: string, o: Partial<SourcerServiceArea> = {}): SourcerServiceArea => ({ marketId, country: "NG", state, lga: null, city: null, radiusKm: null, ...o });

export const PERSONAS: Persona[] = [
  { id: "usr_buyer_1", role: "buyer", name: "Chidinma Foods Ltd", email: "chidinma@demo.tes", blurb: "Restaurant supplier in Lagos" },
  { id: "usr_buyer_2", role: "buyer", name: "Delta Mart", email: "deltamart@demo.tes", blurb: "Retail chain in Warri" },
  { id: "sel_01", role: "seller", name: "Lagos Fresh Farms", email: "lagosfresh@demo.tes", blurb: "Produce, picks up from Lagos" },
  { id: "sel_02", role: "seller", name: "Abuja AgroPack", email: "abujaagro@demo.tes", blurb: "Packaging, picks up from Abuja" },
  { id: "sel_03", role: "seller", name: "Port Harcourt Cold Chain", email: "phcold@demo.tes", blurb: "Frozen goods, picks up from Port Harcourt" },
  { id: "usr_agent_1", role: "agent", name: "Tunde A.", email: "tunde@demo.tes", blurb: "Lagos · motorbike · veteran, 4.8★", agent: { vehicleType: "bike", serviceCity: "Lagos", serviceRadiusKm: 20, stats: veteran } },
  { id: "usr_agent_2", role: "agent", name: "Amaka O.", email: "amaka@demo.tes", blurb: "Lagos · motorbike · fast but flaky, 4.1★", agent: { vehicleType: "bike", serviceCity: "Lagos", serviceRadiusKm: 20, stats: flaky } },
  { id: "usr_agent_3", role: "agent", name: "Emeka N.", email: "emeka@demo.tes", blurb: "Abuja · van · brand new", agent: { vehicleType: "van", serviceCity: "Abuja", serviceRadiusKm: 30, stats: fresh } },
  { id: "usr_sourcer_1", role: "sourcer", name: "Ngozi E.", email: "ngozi@demo.tes", blurb: "Lagos markets · electronics, food · verified, 4.8★",
    sourcer: { categories: ["electronics", "food", "general"], areas: [area("mkt_computer_village", "Lagos"), area("mkt_mile12", "Lagos"), area("mkt_tejuosho", "Lagos")], languages: ["en", "yo"], handling: [], verification: "verified", stats: sStats({ offered: 50, accepted: 46, rejected: 3, expired: 1, completed: 44, failed: 1, disputes: 1, avgResponseMinutes: 8, rating: 4.8 }) } },
  { id: "usr_sourcer_2", role: "sourcer", name: "Bako M.", email: "bako@demo.tes", blurb: "Abuja & Aba · food, meat · verification pending",
    sourcer: { categories: ["food", "meat", "general"], areas: [area("mkt_wuse", "FCT"), area("mkt_ariaria", "Abia")], languages: ["en", "ha"], handling: ["cold_chain"], verification: "pending", stats: sStats({ offered: 20, accepted: 15, rejected: 4, expired: 1, completed: 13, failed: 2, avgResponseMinutes: 25, rating: 4.2 }) } },
  { id: "usr_sourcer_3", role: "sourcer", name: "Kemi A.", email: "kemi@demo.tes", blurb: "Computer Village · electronics · brand new",
    sourcer: { categories: ["electronics"], areas: [area("mkt_computer_village", "Lagos")], languages: ["en", "yo"], handling: [], verification: "unverified", stats: sStats({}) } },
];

export const personaById = (id: string | null | undefined) => PERSONAS.find((p) => p.id === id) ?? null;
export const personaByEmail = (email: string) => PERSONAS.find((p) => p.email.toLowerCase() === email.trim().toLowerCase()) ?? null;
