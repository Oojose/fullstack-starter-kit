import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

/** Finger / mouse signature capture → a small PNG data URL (null while empty). Pointer events cover touch, pen and mouse. */
export function SignaturePad({ onChange, label = "Recipient's signature" }: { onChange: (png: string | null) => void; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);
  useEffect(() => { const c = ref.current; const x = c?.getContext("2d"); if (c && x) { x.lineWidth = 2.2; x.lineCap = "round"; x.strokeStyle = "#111"; } }, []);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * 300, y: ((e.clientY - r.top) / r.height) * 120 }; };
  const down = (e: React.PointerEvent) => { drawing.current = true; ref.current!.setPointerCapture(e.pointerId); const x = ref.current!.getContext("2d")!; const p = pos(e); x.beginPath(); x.moveTo(p.x, p.y); };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const x = ref.current!.getContext("2d")!; const p = pos(e); x.lineTo(p.x, p.y); x.stroke(); };
  const up = () => { if (!drawing.current) return; drawing.current = false; setEmpty(false); onChange(ref.current!.toDataURL("image/png")); };
  const clear = () => { const c = ref.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setEmpty(true); onChange(null); };
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium" id="sig-label">{label} <span className="font-normal text-body">(optional)</span></p>
      <canvas ref={ref} width={300} height={120} aria-labelledby="sig-label" role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className="h-[120px] w-full max-w-[300px] touch-none rounded-control border border-border bg-white" />
      <Button type="button" variant="secondary" disabled={empty} onClick={clear}>Clear signature</Button>
    </div>
  );
}
