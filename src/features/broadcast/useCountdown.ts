import { useEffect, useState } from "react";
import { countdownLabel, secondsLeft } from "./helpers";

/** Ticks once a second while `active`; label like "12 min". Stops ticking when closed. */
export function useCountdown(expiresAt: string, active = true) {
  const [sec, setSec] = useState(() => secondsLeft(expiresAt));
  useEffect(() => {
    setSec(secondsLeft(expiresAt));
    if (!active) return;
    const t = setInterval(() => setSec(secondsLeft(expiresAt)), 1000);
    return () => clearInterval(t);
  }, [expiresAt, active]);
  return { seconds: sec, label: countdownLabel(sec) };
}
