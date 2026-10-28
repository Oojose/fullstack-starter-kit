import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "destructive" | "ghost";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

/** States: default, hover, focus, pressed, loading, disabled, destructive — per §23. */
export const Button = forwardRef<HTMLButtonElement, Props>(
  ({ variant = "primary", loading, disabled, className, children, ...rest }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading}
      className={clsx(
        // min-h-10 (40px): a deliberate middle ground between Material Design's 48dp touch
        // target and the blueprint's explicit "compact, not huge controls" direction (§4) —
        // 40px clears WCAG 2.5.5 AA (24px) with real margin without the bulk of full Material sizing.
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-3.5 py-2 text-[14px] font-medium transition-colors duration-local active:scale-[0.98]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary-hover",
        variant === "secondary" && "border border-border bg-surface text-ink hover:bg-canvas",
        variant === "destructive" && "bg-danger text-primary-foreground hover:bg-danger/90",
        variant === "ghost" && "text-body hover:bg-canvas hover:text-ink",
        className
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  )
);
Button.displayName = "Button";
