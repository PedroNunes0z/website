"use client";

import { useEffect, useRef } from "react";

type StarBand = "core" | "ember" | "gold" | "sky" | "cobalt" | "ice" | "dust";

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
  gold: "#ffbe73",
  sky: "#38bdf8",
  cobalt: "#60a5fa",
  ice: "#dbeafe",
  dust: "#8899ad",
};

// PRNG determinístico para a galáxia nascer sempre equilibrada e simétrica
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

  // 1) Anéis internos do núcleo + ponte espiral contínua (sem flicker)
  const coreRings = [
    { radius: 0.085, count: 10, glyphs: ["*", "+", "·"], band: "core" as StarBand, size: 1.04 },
    { radius: 0.145, count: 18, glyphs: ["*", "+", "·"], band: "ember" as StarBand, size: 0.98 },
    { radius: 0.205, count: 24, glyphs: ["+", "*", ":"], band: "gold" as StarBand, size: 0.95 },
  ];

  for (const ring of coreRings) {
    for (let i = 0; i < ring.count; i++) {
      const jitterR = (rand() - 0.5) * 0.018;
      const baseAngle = (i / ring.count) * Math.PI * 2 + (rand() - 0.5) * 0.1;
      stars.push({
        radius: ring.radius + jitterR,
        baseAngle,
        speed: 0.115, // velocidade angular rígida elimina sobreposição/flicker
        zOffset: (rand() - 0.5) * 0.014,
        brightness: 0.8 + rand() * 0.18,
        glyph: ring.glyphs[i % ring.glyphs.length],
        band: ring.band,
        sizeScale: ring.size,
        twinkleAmp: 0,
        twinkleSpeed: 0,
        twinklePhase: 0,
      });
    }
  }

  // 2) Braços espirais coesos (2 principais bem definidos + 2 filamentos secundários)
  const armGlyphsInner = ["*", "+", "x", ":"];
  const armGlyphsMid = ["*", "+", ":", "·"];
  const armGlyphsOuter = [":", "·", ".", "`"];

  for (let i = 0; i < 640; i++) {
    const isPrimary = i < 470;
    const arm = i % PRIMARY_ARMS;
    const t = Math.pow(rand(), isPrimary ? 0.74 : 0.92);
    const radius = 0.15 + t * 0.85;
    // Curva logarítmica suave que conecta o núcleo aos braços sem degrau
    const spiralTwist = Math.pow(radius, 0.92) * 4.9;
    const gauss = (rand() + rand() + rand()) / 3 - 0.5;
    const spreadBase = isPrimary ? 0.18 : 0.36;
    const scatter = gauss * (spreadBase + t * 0.44) * 1.95;
    const armAngleOffset = isPrimary
      ? (arm * Math.PI * 2) / PRIMARY_ARMS
      : (arm * Math.PI * 2) / PRIMARY_ARMS + Math.PI * 0.5;
    const baseAngle = armAngleOffset + spiralTwist + scatter;

    // Transição coesa: núcleo quente (laranja de forja) → meio dourado → braços ciano/azul-gelo
    let band: StarBand;
    if (radius < 0.32) {
      band = rand() < 0.68 ? "ember" : "gold";
    } else if (radius < 0.5) {
      const r = rand();
      band = r < 0.38 ? "gold" : r < 0.82 ? "sky" : "ember";
    } else if (radius < 0.78) {
      const r = rand();
      band = r < 0.62 ? "sky" : r < 0.88 ? "cobalt" : "ice";
    } else {
      const r = rand();
      band = r < 0.46 ? "cobalt" : r < 0.78 ? "ice" : "dust";
    }

    const glyphPool = t < 0.3 ? armGlyphsInner : t < 0.68 ? armGlyphsMid : armGlyphsOuter;
    const isHighlight = isPrimary && rand() < 0.065 && t > 0.18 && t < 0.88;
    // Atenuação suave perto da borda para evitar corte brusco
    const edgeFade = radius > 0.85 ? Math.max(0.25, 1 - (radius - 0.85) / 0.22) : 1;

    stars.push({
      radius,
      baseAngle,
      speed: 0.115 / (0.52 + radius * 0.58),
      zOffset: (rand() - 0.5) * (0.048 * (1 - t * 0.35)),
      brightness: (isHighlight ? 0.96 : 0.46 + (1 - t * 0.4) * 0.5) * edgeFade,
      glyph: isHighlight ? "*" : glyphPool[Math.floor(rand() * glyphPool.length)],
      band: isHighlight && t > 0.34 ? "ice" : band,
      sizeScale: isHighlight ? 1.15 : 0.88 + rand() * 0.2,
      twinkleAmp: isHighlight ? 0.14 : 0.06,
      twinkleSpeed: 0.75 + rand() * 0.8,
      twinklePhase: rand() * Math.PI * 2,
    });
  }

  // 3) Poeira estelar discreta de profundidade
  const dustGlyphs = [".", "·", ":"];
  for (let i = 0; i < 110; i++) {
    stars.push({
      radius: 0.48 + rand() * 0.92,
      baseAngle: rand() * Math.PI * 2,
      speed: 0.012 + rand() * 0.016,
      zOffset: (rand() - 0.5) * 0.45,
      brightness: 0.16 + rand() * 0.24,
      glyph: dustGlyphs[Math.floor(rand() * dustGlyphs.length)],
      band: rand() < 0.42 ? "ice" : "dust",
      sizeScale: 0.8,
      twinkleAmp: 0.05,
      twinkleSpeed: 0.6 + rand() * 0.5,
      twinklePhase: rand() * Math.PI * 2,
    });
  }

  // 4) Nós de nebulosa alinhados exatamente ao eixo dos 2 braços principais
  for (let arm = 0; arm < PRIMARY_ARMS; arm++) {
    const steps = 7;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.4) / steps;
      const radius = 0.18 + t * 0.64;
      const baseAngle = (arm * Math.PI * 2) / PRIMARY_ARMS + Math.pow(radius, 0.92) * 4.9;
      const color = t < 0.35 ? "255, 132, 64" : t < 0.75 ? "56, 189, 248" : "96, 165, 250";
      knots.push({
        radius,
        baseAngle,
        speed: 0.115 / (0.52 + radius * 0.58),
        size: 0.22 + t * 0.13,
        color,
        alpha: t < 0.38 ? 0.16 : 0.12,
      });
    }
  }

  return { stars, knots };
}

export function AsciiGalaxy({
  className = "",
  scrollInteractive = false,
}: {
  className?: string;
  scrollInteractive?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { stars, knots } = createGalaxyData();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const scroll = { current: 0, target: 0 };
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

    const onScroll = () => {
      if (!scrollInteractive || reduceMotion) return;
      const range = Math.max(420, window.innerHeight * 0.95);
      scroll.target = Math.max(0, Math.min(1.4, window.scrollY / range));
    };
    if (scrollInteractive) {
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }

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
      scroll.current += (scroll.target - scroll.current) * 0.075;

      const s = scrollInteractive && !reduceMotion ? scroll.current : 0;

      ctx.clearRect(0, 0, width, height);

      // Parallax vertical suave + leve expansão conforme o usuário rola a página
      const cx = width * 0.5 + pointer.x * 10;
      const cy = height * 0.5 + pointer.y * 8 - s * 26;
      const scale = Math.min(width, height) * 0.52 * (1 + s * 0.14);

      // Inclinação 3D e giro reagem tanto ao ponteiro quanto ao scroll
      const tilt = 0.58 + pointer.y * 0.05 + s * 0.42;
      const roll = -0.3 + pointer.x * 0.045 + s * 0.26;
      const cosTilt = Math.cos(tilt);
      const sinTilt = Math.sin(tilt);
      const cosRoll = Math.cos(roll);
      const sinRoll = Math.sin(roll);

      // 1) Halo cósmico de fundo + nós de nebulosa dos braços
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      const outerHalo = ctx.createRadialGradient(cx, cy, scale * 0.05, cx, cy, scale * 1.08);
      outerHalo.addColorStop(0, "rgba(255, 138, 68, 0.26)");
      outerHalo.addColorStop(0.32, "rgba(56, 189, 248, 0.15)");
      outerHalo.addColorStop(0.68, "rgba(96, 165, 250, 0.06)");
      outerHalo.addColorStop(1, "rgba(14, 13, 12, 0)");
      ctx.fillStyle = outerHalo;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < knots.length; i++) {
        const knot = knots[i];
        const scrollSpin = s * (0.85 + 0.4 / (0.45 + knot.radius));
        const angle = knot.baseAngle - time * knot.speed - scrollSpin;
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

      // Núcleo incandescente estável (zero flicker)
      const coreRadiant = ctx.createRadialGradient(cx, cy, 0, cx, cy, scale * 0.28);
      coreRadiant.addColorStop(0, "rgba(255, 250, 240, 0.88)");
      coreRadiant.addColorStop(0.2, "rgba(255, 190, 115, 0.54)");
      coreRadiant.addColorStop(0.5, "rgba(255, 123, 46, 0.22)");
      coreRadiant.addColorStop(1, "rgba(255, 123, 46, 0)");
      ctx.fillStyle = coreRadiant;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 0.28, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      // 2) Projeção 3D + ordenação back-to-front
      const baseFont = Math.max(10, Math.min(14.5, scale / 22));
      for (let i = 0; i < stars.length; i++) {
        const star = stars[i];
        const p = projected[i];
        p.index = i;

        const scrollSpin = s * (0.85 + 0.4 / (0.45 + star.radius));
        const angle = star.baseAngle - time * star.speed - scrollSpin;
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

      // 3) Renderização nítida dos glifos ASCII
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
        ctx.fillText(star.glyph, Math.round(p.sx * 2) * 0.5, Math.round(p.sy * 2) * 0.5);
      }

      // Estrela central cristalina e fixa
      ctx.globalAlpha = 0.96;
      ctx.fillStyle = "#fffaf0";
      ctx.font = `700 ${Math.round(baseFont * 1.15)}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      ctx.fillText("*", cx, cy);

      ctx.globalAlpha = 1;
      if (!reduceMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onMove);
      if (scrollInteractive) {
        window.removeEventListener("scroll", onScroll);
      }
      observer.disconnect();
    };
  }, [scrollInteractive]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
