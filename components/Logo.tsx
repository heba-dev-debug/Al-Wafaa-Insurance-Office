import Link from "next/link";

// Brand mark from brand/logo-mark.svg (D-10).
export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="12" fill="var(--color-ink)" />
      <g
        fill="none"
        stroke="var(--color-gold)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M24 10 14 14v7.5c0 6.2 4.2 11 10 12.7 5.8-1.7 10-6.5 10-12.7V14z" />
        <path d="m19.6 22 3 3 5.8-5.8" />
      </g>
    </svg>
  );
}

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-small">
      <LogoMark />
      <span className="flex flex-col leading-tight">
        <span className="text-md font-bold text-ink">الوفاء للتأمين</span>
      </span>
    </Link>
  );
}
