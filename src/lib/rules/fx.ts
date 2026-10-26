/** Exact decimal currency conversion on integers. No floating point touches money: rates are decimal STRINGS, math uses BigInt. */
export interface ConvertInput { baseMinor: bigint; baseMinorUnits: number; quoteMinorUnits: number; rate: string; feeBps: number }
export interface Conversion { grossMinor: bigint; feeMinor: bigint; netMinor: bigint }

function parseRate(rate: string): { n: bigint; scale: number } {
  if (!/^\d+(\.\d+)?$/.test(rate)) throw new Error("Rate must be a positive decimal.");
  const [i, f = ""] = rate.split(".");
  const n = BigInt(i + f);
  if (n === 0n) throw new Error("Rate must be positive.");
  return { n, scale: f.length };
}
/** Round half away from zero for non-negative values, like Postgres numeric round(). */
function divRound(a: bigint, b: bigint): bigint { return (a * 2n + b) / (b * 2n); }

export function convert(i: ConvertInput): Conversion {
  if (i.baseMinor <= 0n) throw new Error("Amount must be positive.");
  if (!Number.isInteger(i.feeBps) || i.feeBps < 0 || i.feeBps > 10000) throw new Error("Fee must be 0..10000 basis points.");
  const { n, scale } = parseRate(i.rate);
  // gross(minor_q) = base_minor / 10^mb * rate * 10^mq
  const num = i.baseMinor * n * 10n ** BigInt(i.quoteMinorUnits);
  const den = 10n ** BigInt(i.baseMinorUnits + scale);
  const grossExact = { num, den };
  const grossMinor = divRound(grossExact.num, grossExact.den);
  const feeMinor = divRound(grossExact.num * BigInt(i.feeBps), grossExact.den * 10000n);
  const net = grossMinor - feeMinor;
  return { grossMinor, feeMinor, netMinor: net > 0n ? net : 0n };
}
