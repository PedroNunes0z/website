"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const HIDDEN_PREFIXES = ["/admin", "/futbr", "/games/"];

export function AsciiBackToTop() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  const hiddenByRoute = Boolean(pathname && HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix)));

  useEffect(() => {
    if (hiddenByRoute) return;

    const onScroll = () => {
      setVisible(window.scrollY > 360);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [hiddenByRoute]);

  if (hiddenByRoute) return null;

  const scrollToTop = () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
  };

  return (
    <button
      type="button"
      className={visible ? "ascii-top-btn is-visible" : "ascii-top-btn"}
      onClick={scrollToTop}
      aria-label="Voltar ao topo"
      title="Voltar ao topo"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
    >
      <pre className="ascii-top-art" aria-hidden="true">
        <span className="ascii-top-tip">  ^  </span>
        {"\n"}
        <span className="ascii-top-wing"> /|\ </span>
        {"\n"}
        <span className="ascii-top-stem">  |  </span>
      </pre>
      <span className="ascii-top-label">[TOPO]</span>
    </button>
  );
}
