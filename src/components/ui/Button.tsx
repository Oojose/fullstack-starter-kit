import { clsx } from "clsx";
import { Loader2 } from "lucide-react";
import { forwardRef, type ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "destructive" | "ghost";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  loading?: boolean;
}

/** States: default, hover, focus, pressed, loading, disabled, destructive. */
export const Button = forwardRef<HTMLButtonElement, Props>(
  ({ variant = "primary", loading, disabled, className, children, ...rest }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading}
      className={clsx(
        // 44px on touch screens (Material / Apple guidance), 36px from the `sm` breakpoint up. Both clear WCAG 2.5.8 (24px) with margin.
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 text-[15px] font-semibold tracking-[-0.01em] sm:min-h-10 sm:text-[14px] transition-[background-color,color,border-color,transform,box-shadow] duration-local active:scale-[0.98]",
        "disabled:cursor-not-allowed disabled:opacity-50",
        // One obvious primary action per screen: the only filled, bold button. Everything else is outlined or plain.
        variant === "primary" && "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover",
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
