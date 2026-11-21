import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

export type ButtonVariant = "primary" | "gold" | "secondary" | "ok" | "danger";
export type ButtonSize = "md" | "sm";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "border-brand bg-brand text-on-brand hover:bg-brand-hover",
  gold: "border-gold bg-gold text-heading hover:bg-gold/90",
  secondary: "border-field-border bg-card text-heading hover:bg-table-head",
  ok: "border-ok-border bg-ok-bg text-ok hover:brightness-[0.97]",
  danger: "border-danger-border bg-card text-danger hover:bg-danger-bg",
};

const SIZE: Record<ButtonSize, string> = {
  md: "min-h-control px-[18px] text-base gap-2 rounded-control",
  sm: "min-h-control-sm px-3 text-sm gap-1.5 rounded-small",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", className = "") {
  return `inline-flex items-center justify-center whitespace-nowrap border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-60 ${VARIANT[variant]} ${SIZE[size]} ${className}`;
}

type Common = { variant?: ButtonVariant; size?: ButtonSize; icon?: ReactNode };

/**
 * Buttons from the design (D-10). `pending` shows "جاري…" and blocks a second click,
 * so a form is never saved twice.
 */
export function Button({
  variant,
  size,
  icon,
  pending = false,
  pendingLabel = "جاري…",
  disabled,
  className,
  children,
  type = "button",
  ...props
}: Common & ComponentProps<"button"> & { pending?: boolean; pendingLabel?: string }) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={buttonClass(variant, size, className)}
      {...props}
    >
      {pending ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : icon}
      {pending ? pendingLabel : children}
    </button>
  );
}

/** Same look as Button, for navigation. */
export function ButtonLink({
  variant,
  size,
  icon,
  className,
  children,
  ...props
}: Common & ComponentProps<typeof Link>) {
  return (
    <Link className={buttonClass(variant, size, className)} {...props}>
      {icon}
      {children}
    </Link>
  );
}
