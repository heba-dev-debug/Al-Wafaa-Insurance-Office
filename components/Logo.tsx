import Link from "next/link";

import { BrandMark } from "@/components/BrandMark";

// The office's mark (21/11/2026): the steering wheel and shield, as in components/BrandMark.
export function LogoMark({ className = "size-9" }: { className?: string }) {
  return (
    <span className={`inline-flex ${className}`}>
      <BrandMark size={36} className="size-full" />
    </span>
  );
}

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5 rounded-small">
      <LogoMark />
      <span className="flex flex-col leading-tight">
        <span className="text-md font-bold text-heading">الوفاء للتأمين</span>
      </span>
    </Link>
  );
}
