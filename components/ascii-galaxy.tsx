"use client";

import { useEffect, useRef } from "react";

type StarBand = "core" | "ember" | "gold" | "sky" | "cobalt" | "violet" | "ice" | "dust";

interface Star {
  radius: number;
  baseAngle: number;
  speed: number;
  zOffset: number;
  brightness: number;
  glyph: string;
  band: StarBand;
  sizeScale: number;
  twinkleAmp: number;
  twinkleSpeed: number;
  twinklePhase: number;
  isCore: boolean;
}

interface NebulaKnot {
  radius: number;
  baseAngle: number;
  speed: number;
  size: number;
  color: string;
  alpha: number;
}

const COLORS: Record<StarBand, string> = {
  core: "#fffaf0",
  ember: "#ff7b2e",
  gold: "#ffbe6b",
  sky: "#38bdf8",
  cobalt: "#60a5fa",
  violet: "#a78bfa",
  ice: "#e0f2fe",
  dust: "#94a3b8",
};

// PRNG determinístico para a galáxia nascer sempre equilibrada e sem buracos
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGalaxyData() {
  const rand = mulberry32(42197);
  const stars: Star[] = [];
  const knots: NebulaKnot[] = [];

  const PRIMARY_ARMS = 2;
  const TOTAL_ARMS = 4;

  // 1) Anéis internos do núcleo: bem espaçados, velocidade angular uniforme
  //    e sem twinkle rápido, eliminando completamente os flicks no centro.
  const coreRings = [
    { radius: 0.085, count: 10, glyphs: ["✦", "*", "+"], band: "core" as StarBand, size: 1.05 },
    { radius: 0.145, count: 18, glyphs: ["*", "+", "·", "°"], band: "ember" as StarBand, size: 1.0 },
    { radius: 0.21, count: 26, glyphs: ["+", "*", ":", "·"], band: "gold" as StarBand, size: 0.96 },
  ];

  for (const ring of coreRings) {
    for (let i = 0; i < ring.count; i++) {
      const jitterR = (rand() - 0.5) * 0.022;
      const baseAngle = (i / ring.count) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      stars.push({
        radius: ring.radius + jitterR,
        baseAngle,
        speed: 0.12, // rotação rígida no núcleo evita colisões/strobe entre glifos
        zOffset: (rand() - 0.5) * 0.018,
        brightness: 0.78 + rand() * 0.2,
        glyph: ring.glyphs[i % ring.glyphs.length],
        band: ring.band,
        sizeScale: ring.size,
        twinkleAmp: 0, // núcleo 100% estável, sem piscar
        twinkleSpeed: 0,
        twinklePhase: 0,
        isCore: true,
      });
    }
  }

  // 2) Braços espirais vibrantes (2 principais densos + 2 secundários sutis)
  const armGlyphsInner = ["*", "+", "x", "✦", ":"];
  const armGlyphsMid = ["*", "+", ":", "·", "."];
  const armGlyphsOuter = [":", "·", ".", "`", "+"];

  for (let i = 0; i < 620; i++) {
    const isPrimary = i < 420;
    const arm = isPrimary ? i % PRIMARY_ARMS : (i % (TOTAL_ARMS - PRIMARY_ARMS)) + PRIMARY_ARMS;
    const t = Math.pow(rand(), isPrimary ? 0.76 : 0.9);
    const radius = 0.19 + t * 0.85;
    const spiralTwist = radius * 4.7;
    const spreadBase = isPrimary ? 0.26 : 0.42;
    // Distribuição gaussiana aproximada para concentrar brilho no eixo do braço
    const gauss = (rand() + rand() + rand()) / 3 - 0.5;
    const scatter = gauss * (spreadBase + t * 0.55) * 2.1;
    const armAngleOffset = isPrimary
      ? (arm * Math.PI * 2) / PRIMARY_ARMS
      : ((arm - PRIMARY_ARMS) * Math.PI * 2) / PRIMARY_ARMS + Math.PI * 0.5;
    const baseAngle = armAngleOffset + spiralTwist + scatter;

    let band: StarBand;
    if (radius < 0.33) {
      band = rand() < 0.62 ? "ember" : "gold";
    } else if (radius < 0.54) {
      const r = rand();
      band = r < 0.35 ? "gold" : r < 0.78 ? "sky" : "ember";
    } else if (radius < 0.78) {
      const r = rand();
      band = r < 0.52 ? "sky" : r < 0.8 ? "cobalt" : r < 0.93 ? "violet" : "ice";
    } else {
      const r = rand();
      band = r < 0.38 ? "cobalt" : r < 0.66 ? "violet" : r < 0.86 ? "ice" : "dust";
    }

    const glyphPool = t < 0.32 ? armGlyphsInner : t < 0.68 ? armGlyphsMid : armGlyphsOuter;
    const isHighlight = rand() < 0.08 && t > 0.15;

    stars.push({
      radius,
      baseAngle,
      speed: 0.115 / (0.48 + radius * 0.65),
      zOffset: (rand() - 0.5) * (0.065 * (1 - t * 0.35)),
      brightness: isHighlight ? 0.96 : 0.42 + (1 - t * 0.42) * 0.54,
      glyph: isHighlight ? "✦" : glyphPool[Math.floor(rand() * glyphPool.length)],
      band: isHighlight && t > 0.35 ? "ice" : band,
      sizeScale: isHighlight ? 1.18 : 0.88 + rand() * 0.24,
      twinkleAmp: isHighlight ? 0.16 : 0.08,
      twinkleSpeed: 0.8 + rand() * 0.9,
      twinklePhase: rand() * Math.PI * 2,
      isCore: false,
    });
  }

  // 3) Poeira estelar de fundo (profundidade espacial)
  const dustGlyphs = [".", "·", ":", "`"];
  for (let i = 0; i < 150; i++) {
    const r = rand();
    stars.push({
      radius: 0.42 + rand() * 1.12,
      baseAngle: rand() * Math.PI * 2,
      speed: 0.012 + rand() * 0.018,
      zOffset: (rand() - 0.5) * 0.58,
      brightness: 0.18 + rand() * 0.32,
      glyph: dustGlyphs[Math.floor(rand() * dustGlyphs.length)],
      band: r < 0.35 ? "ice" : r < 0.55 ? "violet" : "dust",
      sizeScale: 0.82,
      twinkleAmp: 0.06,
      twinkleSpeed: 0.6 + rand() * 0.6,
      twinklePhase: rand() * Math.PI * 2,
      isCore: false,
    });
  }

  // 4) Nós de nebulosa suaves que giram junto com os braços espirais
  for (let arm = 0; arm < PRIMARY_ARMS; arm++) {
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.5) / steps;
      const radius = 0.22 + t * 0.62;
      const baseAngle = (arm * Math.PI * 2) / PRIMARY_ARMS + radius * 4.7;
      const color =
        t < 0.34
          ? "255, 132, 64"
          : t < 0.68
            ? "56, 189, 248"
            : "139, 92, 246";
      knots.push({
        radius,
        baseAngle,
        speed: 0.115 / (0.48 + radius * 0.65),
        size: 0.24 + t * 0.14,
        color,
        alpha: t < 0.4 ? 0.15 : 0.12,
      });
    }
  }

  return { stars, knots };
}

export function AsciiGalaxy({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { stars, knots } = createGalaxyData();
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
      const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      pointer.tx = Math.max(-1, Math.min(1, nx));
      pointer.ty = Math.max(-1, Math.min(1, ny));
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    // Buffers reutilizáveis para ordenação back-to-front sem alocar memória por frame
    const projected = stars.map(() => ({
      sx: 0,
      sy: 0,
      depth: 0,
      alpha: 0,
      size: 12,
      index: 0,
      visible: false,
    }));

    const draw = (now: number) => {
      const time = reduceMotion ? 14 : now * 0.001;
      pointer.x += (pointer.tx - pointer.x) * 0.035;
      pointer.y += (pointer.ty - pointer.y) * 0.035;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + pointer.x * 10;
      const cy = height * 0.5 + pointer.y * 8;
      const scale = Math.min(width, height) * 0.45;

      const tilt = 0.6 + pointer.y * 0.055;
      const roll = -0.3 + pointer.x * 0.045;
      const cosTilt = Math.cos(tilt);
      const sinTilt = Math.sin(tilt);
      const cosRoll = Math.cos(roll);
      const sinRoll = Math.sin(roll);

      // 1) Halo cósmico de fundo + nós de nebulosa nos braços (glow suave, zero flicker)
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      const outerHalo = ctx.createRadialGradient(cx, cy, scale * 0.06, cx, cy, scale * 1.15);
      outerHalo.addColorStop(0, "rgba(255, 145, 77, 0.24)");
      outerHalo.addColorStop(0.28, "rgba(56, 189, 248, 0.14)");
      outerHalo.addColorStop(0.62, "rgba(139, 92, 246, 0.07)");
      outerHalo.addColorStop(1, "rgba(14, 13, 12, 0)");
      ctx.fillStyle = outerHalo;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < knots.length; i++) {
        const knot = knots[i];
        const angle = knot.baseAngle - time * knot.speed;
        const gx = Math.cos(angle) * knot.radius;
        const gy = Math.sin(angle) * knot.radius;
        const px = gx;
        const py = gy * cosTilt;
        const depth = gy * sinTilt;
        const rx = px * cosRoll - py * sinRoll;
        const ry = px * sinRoll + py * cosRoll;
        const perspective = 1 / (1.35 - depth * 0.35);
        const kx = cx + rx * scale * perspective;
        const ky = cy + ry * scale * perspective;
        const kr = knot.size * scale * perspective;

        const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
        grad.addColorStop(0, `rgba(${knot.color}, ${knot.alpha})`);
        grad.addColorStop(1, `rgba(${knot.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(kx, ky, kr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Núcleo incandescente estável (sem glifos brigando no centro exato)
      const coreRadiant = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 0.28);
      coreRadiant.addColorStop(0, "rgba(255, 250, 240, 0.85)");
      coreRadiant.addColorStop(0.18, "rgba(255, 190, 107, 0.52)");
      coreRadiant.addColorStop(0.48, "rgba(255, 123, 46, 0.22)");
      coreRadiant.addColorStop(1, "rgba(255, 123, 46, 0)");
      ctx.fillStyle = coreRadiant;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 0.28, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // 2) Projeção 3D e ordenação por profundidade (back-to-front)
      const baseFont = Math.max(10, Math.min(14.5, scale / 22));
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        const p = projected[i];
        p.index = i;

        const angle = star.baseAngle - time * star.speed;
        const gx = Math.cos(angle) * star.radius;
        const gy = Math.sin(angle) * star.radius;

        const px = gx;
        const py = gy * cosTilt + star.zOffset;
        const depth = gy * sinTilt;

        const rx = px * cosRoll - py * sinRoll;
        const ry = px * sinRoll + py * cosRoll;

        const perspective = 1 / (1.35 - depth * 0.35);
        const sx = cx + rx * scale * perspective;
        const sy = cy + ry * scale * perspective;

        if (sx < -24 || sx > width + 24 || sy < -24 || sy > height + 24) {
          p.visible = false;
          continue;
        }

        const twinkle =
          star.twinkleAmp > 0
            ? 1 - star.twinkleAmp * 0.5 + star.twinkleAmp * 0.5 * Math.sin(time * star.twinkleSpeed + star.twinklePhase)
            : 1;
        const depthFade = Math.max(0.32, Math.min(1, 0.78 + depth * 0.32));

        p.sx = sx;
        p.sy = sy;
        p.depth = depth;
        p.alpha = Math.min(1, star.brightness * twinkle * depthFade);
        p.size = Math.round(baseFont * star.sizeScale * (0.88 + perspective * 0.14));
        p.visible = true;
      }

      projected.sort((a, b) => a.depth - b.depth);

      // 3) Renderização nítida dos caracteres ASCII
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      let lastFontSize = -1;

      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        if (!p.visible) continue;
        const star = stars[p.index];

        if (p.size !== lastFontSize) {
          ctx.font = `600 ${p.size}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
          lastFontSize = p.size;
        }

        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = COLORS[star.band];
        // Coordenadas arredondadas em 0.5px suavizam subpixel jitter nos glifos
        ctx.fillText(star.glyph, Math.round(p.sx * 2) * 0.5, Math.round(p.sy * 2) * 0.5);
      }

      // Ponto estelar central cristalino e fixo
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = "#fffaf0";
      ctx.font = `700 ${Math.round(baseFont * 1.15)}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.fillText("✦", cx, cy);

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
