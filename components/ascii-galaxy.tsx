"use client";

import { useEffect, useRef } from "react";

interface Star {
  radius: number;
  baseAngle: number;
  speed: number;
  zOffset: number;
  brightness: number;
  glyph: string;
  band: "core" | "warm" | "mid" | "sky" | "ice" | "dust";
  twinklePhase: number;
}

const CORE_GLYPHS = ["@", "#", "%", "*", "+"];
const ARM_GLYPHS = ["*", "+", "x", ":", ".", "·"];
const DUST_GLYPHS = [".", "·", ":", "`"];

const COLORS: Record<Star["band"], string> = {
  core: "#fff5e6",
  warm: "#ff8d4f",
  mid: "#ffb885",
  sky: "#38bdf8",
  ice: "#a5d8ff",
  dust: "#7f8c9b",
};

function createGalaxyStars(): Star[] {
  const stars: Star[] = [];
  const arms = 3;

  // Núcleo denso da galáxia
  for (let i = 0; i < 120; i++) {
    const u = Math.random();
    const radius = Math.pow(u, 1.8) * 0.24;
    const baseAngle = Math.random() * Math.PI * 2;
    stars.push({
      radius,
      baseAngle,
      speed: 0.24 - radius * 0.35,
      zOffset: (Math.random() - 0.5) * 0.06,
      brightness: 0.72 + Math.random() * 0.28,
      glyph: CORE_GLYPHS[Math.floor(Math.random() * CORE_GLYPHS.length)],
      band: radius < 0.09 ? "core" : Math.random() < 0.75 ? "warm" : "mid",
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }

  // Braços espirais (transição de laranja de forja → azul de têmpera)
  for (let i = 0; i < 520; i++) {
    const arm = i % arms;
    const t = Math.pow(Math.random(), 0.78);
    const radius = 0.1 + t * 0.92;
    const spiralTwist = radius * 4.4;
    const scatter = (Math.random() - 0.5) * (0.34 + t * 0.42);
    const baseAngle = (arm * Math.PI * 2) / arms + spiralTwist + scatter;

    let band: Star["band"];
    if (radius < 0.28) band = Math.random() < 0.65 ? "warm" : "mid";
    else if (radius < 0.52) band = Math.random() < 0.42 ? "mid" : "sky";
    else if (radius < 0.78) band = Math.random() < 0.65 ? "sky" : "ice";
    else band = Math.random() < 0.55 ? "ice" : "dust";

    stars.push({
      radius,
      baseAngle,
      speed: 0.16 / (0.35 + radius),
      zOffset: (Math.random() - 0.5) * (0.08 * (1 - t * 0.4)),
      brightness: 0.38 + (1 - t * 0.45) * 0.62,
      glyph: ARM_GLYPHS[Math.min(ARM_GLYPHS.length - 1, Math.floor(t * 4 + Math.random() * 2.5))],
      band,
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }

  // Poeira estelar de fundo
  for (let i = 0; i < 140; i++) {
    stars.push({
      radius: 0.35 + Math.random() * 1.15,
      baseAngle: Math.random() * Math.PI * 2,
      speed: 0.015 + Math.random() * 0.02,
      zOffset: (Math.random() - 0.5) * 0.6,
      brightness: 0.16 + Math.random() * 0.32,
      glyph: DUST_GLYPHS[Math.floor(Math.random() * DUST_GLYPHS.length)],
      band: Math.random() < 0.35 ? "ice" : "dust",
      twinklePhase: Math.random() * Math.PI * 2,
    });
  }

  return stars;
}

export function AsciiGalaxy({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const stars = createGalaxyStars();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    let width = 0;
    let height = 0;
    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const onMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      pointer.tx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.ty = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    const draw = (now: number) => {
      const time = reduceMotion ? 12 : now * 0.001;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + pointer.x * 14;
      const cy = height * 0.5 + pointer.y * 10;
      const scale = Math.min(width, height) * 0.44;

      // Halo suave no núcleo da galáxia
      const coreGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, scale * 0.85);
      coreGlow.addColorStop(0, "rgba(255, 141, 79, 0.2)");
      coreGlow.addColorStop(0.32, "rgba(56, 189, 248, 0.1)");
      coreGlow.addColorStop(0.7, "rgba(15, 17, 20, 0.03)");
      coreGlow.addColorStop(1, "rgba(14, 13, 12, 0)");
      ctx.fillStyle = coreGlow;
      ctx.fillRect(0, 0, width, height);

      // Inclinação 3D do disco galáctico
      const tilt = 0.58 + pointer.y * 0.06;
      const roll = -0.32 + pointer.x * 0.05;
      const cosRoll = Math.cos(roll);
      const sinRoll = Math.sin(roll);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const fontSize = Math.max(10, Math.min(14, Math.round(scale / 26)));
      ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;

      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        const angle = star.baseAngle - time * star.speed;
        const gx = Math.cos(angle) * star.radius;
        const gy = Math.sin(angle) * star.radius;

        // Projeção inclinada com profundidade sutil
        const px = gx;
        const py = gy * Math.cos(tilt) + star.zOffset;
        const depth = gy * Math.sin(tilt);

        const rx = px * cosRoll - py * sinRoll;
        const ry = px * sinRoll + py * cosRoll;

        const perspective = 1 / (1.35 - depth * 0.35);
        const sx = cx + rx * scale * perspective;
        const sy = cy + ry * scale * perspective;

        if (sx < -20 || sx > width + 20 || sy < -20 || sy > height + 20) continue;

        const twinkle = 0.78 + 0.22 * Math.sin(time * 2.1 + star.twinklePhase);
        const depthFade = Math.max(0.28, Math.min(1, 0.75 + depth * 0.35));
        ctx.globalAlpha = Math.min(1, star.brightness * twinkle * depthFade);
        ctx.fillStyle = COLORS[star.band];
        ctx.fillText(star.glyph, sx, sy);
      }

      ctx.globalAlpha = 1;
      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onMove);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
