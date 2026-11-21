// The office's mark (21/11/2026): a steering wheel whose hub is a shield. You drive, we protect.
// White strokes on a gold tile; the same drawing is app/icon.svg (the browser tab).
export function BrandMark({ size = 44, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="var(--color-gold)" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#ffffff" strokeWidth="3.4" />
      <path d="M14 31h11M39 31h11M32 38v13" stroke="#ffffff" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M32 24.5c2.2 1.6 4.6 2.4 7 2.4v4.6c0 4.2-2.8 6.8-7 8.4-4.2-1.6-7-4.2-7-8.4v-4.6c2.4 0 4.8-.8 7-2.4Z" fill="#ffffff" />
    </svg>
  );
}
