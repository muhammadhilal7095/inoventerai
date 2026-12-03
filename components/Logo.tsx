/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

export const BRAND_NAME = "Inoventra AI";

/** Inoventra "iD" symbol (transparent PNG, works on light and dark backgrounds). */
export function LogoMark({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <img
      src="/brand/inoventra-symbol.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className={cn("shrink-0 object-contain select-none", className)}
      style={{ width: size, height: size }}
    />
  );
}

/** INOVENTRA wordmark: black on light theme, white on dark theme. */
export function Wordmark({ className, height = 14 }: { className?: string; height?: number }) {
  const width = Math.round((height * 1234) / 100);
  return (
    <span className={cn("inline-flex", className)} role="img" aria-label="Inoventra">
      <img src="/brand/inoventra-wordmark.png" alt="" width={width} height={height} className="dark:hidden" style={{ height, width: "auto" }} />
      <img src="/brand/inoventra-wordmark-white.png" alt="" width={width} height={height} className="hidden dark:block" style={{ height, width: "auto" }} />
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-tight text-fg">{BRAND_NAME}</span>
    </div>
  );
}
