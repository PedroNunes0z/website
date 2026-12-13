"use client";

import { useEffect, useState } from "react";

const RAMP = " .:-=+*#%@";
const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const COLS = 36;
const ROWS = 7;

type Cell = {
  char: string;
  tone: "dim" | "orange" | "hot" | "sky" | "ice";
};

function buildFrame(tick: number): Cell[][] {
  const t = tick * 0.14;
  const rows: Cell[][] = [];

  for (let y = 0; y < ROWS; y += 1) {
    const row: Cell[] = [];
    const ny = (y / (ROWS - 1)) * 2 - 1;
    for (let x = 0; x < COLS; x += 1) {
      const nx = x / (COLS - 1);
      // Duas ondas em interferência: forja (laranja) à esquerda e têmpera (azul) à direita.
      const waveA = Math.sin(nx * 6.4 - t) * Math.cos(ny * 2.1 + t * 0.55);
      const waveB = Math.cos(nx * 4.2 + t * 0.85 - ny * 1.6);
      const energy = Math.max(0, Math.min(1, (waveA * 0.55 + waveB * 0.45 + 1) * 0.5));
      const edgeFade = Math.sin(nx * Math.PI) * (1 - Math.abs(ny) * 0.35);
      const value = Math.max(0, Math.min(0.999, energy * (0.35 + edgeFade * 0.65)));

      const char = RAMP[Math.floor(value * RAMP.length)] ?? " ";
      // Fronteira dinâmica que desloca o encontro entre o laranja e o azul.
      const split = 0.5 + Math.sin(t * 0.45 + ny * 1.2) * 0.16;

      let tone: Cell["tone"] = "dim";
      if (value > 0.24) {
        if (nx < split) {
          tone = value > 0.68 ? "hot" : "orange";
        } else {
          tone = value > 0.68 ? "ice" : "sky";
        }
      }
      row.push({ char, tone });
    }
    rows.push(row);
  }
  return rows;
}

function buildBar(tick: number) {
  const width = 22;
  const head = tick % (width + 6);
  let out = "";
  for (let i = 0; i < width; i += 1) {
    const dist = head - i;
    if (dist === 0) out += "█";
    else if (dist > 0 && dist <= 3) out += "▓";
    else if (dist > 3 && dist <= 6) out += "▒";
    else if (dist > 6 && dist <= 8) out += "░";
    else out += "·";
  }
  return out;
}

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
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!visible) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const id = window.setInterval(() => {
      setTick((value) => (value + 1) % 10000);
    }, 55);
    return () => window.clearInterval(id);
  }, [visible]);

  const grid = buildFrame(tick);
  const spinner = SPINNER[tick % SPINNER.length];
  const bar = buildBar(tick);
  const modeClass = overlay
    ? `is-overlay${visible ? " is-visible" : ""}`
    : inline
      ? "is-inline"
      : "is-page";

  return (
    <div
      className={`ascii-loader ${modeClass}`}
      role="status"
      aria-live="polite"
      aria-busy={visible}
      aria-hidden={!visible}
    >
      <div className="ascii-loader-card">
        <div className="ascii-loader-head">
          <span className="ascii-loader-brand">
            PN<span>.</span>
          </span>
          <span className="ascii-loader-tag">
            <i>{spinner}</i> {label}
          </span>
        </div>

        <pre className="ascii-loader-grid" aria-hidden="true">
          {grid.map((row, y) => (
            <div key={y} className="ascii-loader-row">
              {row.map((cell, x) => (
                <span key={x} className={`ascii-c-${cell.tone}`}>
                  {cell.char}
                </span>
              ))}
            </div>
          ))}
        </pre>

        <div className="ascii-loader-bar" aria-hidden="true">
          <span className="ascii-loader-bracket">[</span>
          <span className="ascii-loader-track">{bar}</span>
          <span className="ascii-loader-bracket">]</span>
        </div>
      </div>
    </div>
  );
}
