import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { clsx } from "clsx";
import { passwordStrength, isEmail } from "./passwordStrength";

export { isEmail };

const base = "w-full rounded-control border border-border bg-surface px-3 text-[14px] text-ink";

export function Field({ label, error, hint, children }: { label: string; error?: string | null; hint?: ReactNode; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId(); const msg = `${id}-msg`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-ink">{label}</label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": error || hint ? msg : undefined })}
      {error ? <p id={msg} role="alert" className="mt-1.5 text-[12.5px] text-danger">{error}</p> : hint ? <p id={msg} className="mt-1.5 text-[12.5px] text-body">{hint}</p> : null}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(base, "py-2", props["aria-invalid"] && "border-danger", props.className)} />;
}

export function PasswordInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? "text" : "password"} className={clsx(base, "py-2 pr-11", props["aria-invalid"] && "border-danger")} />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}
        className="absolute right-0 top-0 flex h-full w-11 items-center justify-center rounded-control text-body hover:text-ink">
        {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

export function StrengthMeter({ password }: { password: string }) {
  const { score, label } = passwordStrength(password);
  if (!password) return null;
  const color = score <= 1 ? "bg-danger" : score === 2 ? "bg-warning" : "bg-success";
  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1" aria-hidden>{[1, 2, 3, 4].map((i) => <span key={i} className={clsx("h-1 flex-1 rounded-full", i <= score ? color : "bg-border")} />)}</div>
      <p className="mt-1 text-[12px] text-body">Password strength: {label}</p>
    </div>
  );
}

