/**
 * In-app voice / video calls (spec §24) through Daily.co rooms. NOT run against a live Daily account in this build.
 *
 *  - Off unless DAILY_API_KEY and DAILY_DOMAIN are set; then every call attempt says so plainly.
 *  - Rooms are PRIVATE: joining needs a short-lived meeting token that TES only mints for a participant of the order/deal.
 *  - Rooms expire on their own (1 hour) so a leaked link goes dead.
 *  - TES does not record calls. What it keeps is the call record (who, when, how long, answered or not).
 */
type Env = { get(k: string): string | undefined };
const denoEnv: Env = { get: (k) => (globalThis as { Deno?: { env: Env } }).Deno?.env.get(k) };
export interface CallConfig { apiKey: string; domain: string; baseUrl: string }
export const callConfig = (env: Env = denoEnv): CallConfig | null => {
  const apiKey = env.get("DAILY_API_KEY"), domain = env.get("DAILY_DOMAIN");
  return apiKey && domain ? { apiKey, domain: domain.replace(/^https?:\/\//, "").replace(/\.daily\.co.*$/, ""), baseUrl: env.get("DAILY_BASE_URL") ?? "https://api.daily.co/v1" } : null;
};

export type CallKind = "audio" | "video";
export const ROOM_LIFETIME_SECONDS = 3600;
/** Daily room names: letters, digits, - and _ . Derived from our session id so it can't be guessed from an order id. */
export const roomNameFor = (sessionId: string) => `tes-${sessionId.replace(/[^a-z0-9]/gi, "").toLowerCase()}`.slice(0, 40);

export function roomBody(o: { name: string; kind: CallKind; nowSeconds: number }) {
  return { name: o.name, privacy: "private", properties: { exp: o.nowSeconds + ROOM_LIFETIME_SECONDS, max_participants: 4, enable_chat: false, enable_screenshare: false, start_video_off: o.kind === "audio", start_audio_off: false, eject_at_room_exp: true } };
}
export function tokenBody(o: { room: string; userName: string; kind: CallKind; nowSeconds: number; roomExp: number }) {
  return { properties: { room_name: o.room, user_name: o.userName.slice(0, 60), is_owner: false, exp: Math.min(o.roomExp, o.nowSeconds + 1800), start_video_off: o.kind === "audio", eject_at_token_exp: true } };
}
export const joinUrl = (cfg: CallConfig, room: string, token: string) => `https://${cfg.domain}.daily.co/${room}?t=${encodeURIComponent(token)}`;

export type SessionStatus = "ringing" | "active" | "ended";
export interface CallParticipantsInput { userId: string; participants: (string | null | undefined)[]; subjectStatus: string }
const DEAD_ORDER = ["SETTLED", "REFUNDED", "CANCELLED", "REJECTED"];
export function startCallProblem(i: CallParticipantsInput): string | null {
  const ps = i.participants.filter((p): p is string => Boolean(p));
  if (!ps.includes(i.userId)) return "You're not part of this conversation.";
  if (ps.filter((p) => p !== i.userId).length === 0) return "There is nobody else to call yet.";
  if (DEAD_ORDER.includes(i.subjectStatus)) return "This order is closed, so calls are no longer available.";
  return null;
}
export function joinProblem(s: { status: SessionStatus; expiresAt: string; participants: string[] }, userId: string, now: Date): string | null {
  if (!s.participants.includes(userId)) return "You're not part of this call.";
  if (s.status === "ended") return "This call has ended.";
  if (new Date(s.expiresAt) <= now) return "This call link has expired. Start a new call.";
  return null;
}
/** Outcome + duration for the call record. Never claims "completed" for a call nobody else joined. */
export function callRecord(s: { answeredAt: string | null; startedAt: string }, endedAt: Date): { outcome: "completed" | "no_answer"; durationSeconds: number } {
  if (!s.answeredAt) return { outcome: "no_answer", durationSeconds: 0 };
  return { outcome: "completed", durationSeconds: Math.max(0, Math.round((endedAt.getTime() - new Date(s.answeredAt).getTime()) / 1000)) };
}

async function call(cfg: CallConfig, path: string, body: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; message: string }> {
  let res: Response;
  try { res = await fetch(`${cfg.baseUrl}${path}`, { method: "POST", headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
  catch { return { ok: false, message: "The calling service couldn't be reached." }; }
  const j = await res.json().catch(() => null);
  return res.ok && j ? { ok: true, data: j } : { ok: false, message: String(j?.info ?? j?.error ?? `Calling service error (${res.status}).`).slice(0, 200) };
}
export const createRoom = (cfg: CallConfig, body: ReturnType<typeof roomBody>) => call(cfg, "/rooms", body);
export const createToken = (cfg: CallConfig, body: ReturnType<typeof tokenBody>) => call(cfg, "/meeting-tokens", body);

/** Validate the server-side API key and ensure it belongs to the configured Daily domain. */
export async function checkProvider(cfg: CallConfig): Promise<boolean> {
  try {
    const response = await fetch(`${cfg.baseUrl}/`, {
      method: "GET",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
    });
    if (!response.ok) return false;
    const payload = await response.json().catch(() => null) as { domain_name?: string } | null;
    const reportedDomain = String(payload?.domain_name ?? "").replace(/\.daily\.co$/i, "").toLowerCase();
    return Boolean(reportedDomain) && reportedDomain === cfg.domain.toLowerCase();
  } catch {
    return false;
  }
}
/** Best-effort cleanup for a room whose session could not be committed or has ended. */
export async function deleteRoom(cfg: CallConfig, room: string): Promise<void> {
  try {
    await fetch(`${cfg.baseUrl}/rooms/${encodeURIComponent(room)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
    });
  } catch {
    // The room has a one-hour expiry even if provider cleanup is temporarily unavailable.
  }
}
