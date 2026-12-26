"use client";

import { LoaderCircle } from "lucide-react";

export function AsciiLoader({
  label = "Carregando",
  overlay = false,
  inline = false,
  visible = true,
}: {
  label?: string;
  overlay?: boolean;
  inline?: boolean;
  visible?: boolean;
}) {
  if (!visible) return null;

  const modeClass = overlay
    ? "is-overlay"
    : inline
      ? "is-inline"
      : "is-page";

  return (
    <div className={`route-loader ${modeClass}`} role="status" aria-live="polite" aria-busy="true">
      <div className="route-loader-inner">
        <LoaderCircle className="route-loader-spinner" size={20} strokeWidth={1.5} aria-hidden="true" />
        <span className="route-loader-label">{label}</span>
      </div>
    </div>
  );
}
