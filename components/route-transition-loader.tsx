"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AsciiLoader } from "@/components/ascii-loader";

const MIN_VISIBLE_MS = 260;
const SAFETY_TIMEOUT_MS = 6000;

export function RouteTransitionLoader() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const prevPathRef = useRef(pathname);

  useEffect(() => {
    const clearTimers = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
    };

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Ignora navegação na mesma página (ex.: âncoras #skills, #sobre).
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      clearTimers();
      shownAtRef.current = performance.now();
      setVisible(true);
      safetyTimerRef.current = window.setTimeout(() => {
        setVisible(false);
      }, SAFETY_TIMEOUT_MS);
    };

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clearTimers();
    };
  }, []);

  useEffect(() => {
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;

    const elapsed = performance.now() - shownAtRef.current;
    const remaining = Math.max(0, MIN_VISIBLE_MS - elapsed);

    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      hideTimerRef.current = null;
    }, remaining);
  }, [pathname]);

  if (!visible) return null;
  return <AsciiLoader overlay visible={visible} label="Carregando tela" />;
}
