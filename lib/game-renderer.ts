import type { GameActor, GameSnapshot } from "@/lib/game-engine";
import type { GameTeam } from "@/lib/games";
import {
  BALL_RADIUS, PLAYER_RADIUS, POST_RADIUS, VIEW_HEIGHT, VIEW_WIDTH,
  goalDepthFor, goalHalfFor, normalizeFieldTheme, stadiumBounds, type FieldTheme,
} from "@/lib/game-engine";

/**
 * Renderização do FutBR em SVG vetorial.
 *
 * O campo é um grupo estático reconstruído só quando o tamanho muda; cada
 * frame apenas atualiza `transform`/atributos dos grupos de jogadores e da
 * bola, direto no DOM, sem passar pelo React. Vetor não pixeliza em nenhuma
 * tela nem zoom e não exige backing store nem escala de qualidade.
 * Sem sombras, gradientes ou partículas: só cores chapadas e linhas.
 */

export interface RenderCamera {
  x: number;
  y: number;
  zoom: number;
}

export interface GameRenderOptions {
  localPlayerId?: string | null;
  cam?: RenderCamera;
  now?: number;
}

const NS = "http://www.w3.org/2000/svg";
// Anel branco interno do jogador: a bandeira ocupa o disco de dentro e o
// anel fecha a borda por dentro do raio total.
const RING_W = 2;
const FLAG_R = PLAYER_RADIUS - RING_W;
const TEAM_SOFT: Record<GameTeam, string> = { blue: "#4fe08a", orange: "#fff0a0" };

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function prefersReducedMotion() {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function phaseFor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return (Math.abs(hash) % 628) / 100;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element | null) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  parent?.appendChild(node);
  return node;
}

function setDisplay(node: Element, visible: boolean) {
  node.setAttribute("display", visible ? "inline" : "none");
}

interface PlayerEls {
  g: SVGGElement;
  flash: SVGCircleElement;
  fallback: SVGCircleElement;
  flag: SVGImageElement;
  nameEl: SVGTextElement;
  chargeG: SVGGElement;
  chargeFg: SVGRectElement;
  lastFlash: number;
  team: GameTeam;
  flagKey: string;
  name: string;
  phase: number;
}

interface CornerFlagCell {
  poly: SVGPolygonElement;
  j0: number;
  j1: number;
  k0: number;
  k1: number;
}

interface CornerFlag {
  cells: CornerFlagCell[];
  fx: number;
  topY: number;
  cx: number;
  flagLen: number;
  flagH: number;
  phase: number;
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

interface CrowdFan {
  g: SVGGElement;
  x: number;
  y: number;
  phase: number;
  amp: number;
}

export class GameRenderer {
  private svg: SVGSVGElement | null = null;
  private world: SVGGElement | null = null;
  private fieldG: SVGGElement | null = null;
  private playersG: SVGGElement | null = null;
  private trailPath: SVGPathElement | null = null;
  private ballG: SVGGElement | null = null;
  private ballSquash: SVGGElement | null = null;
  private ballSpin: SVGGElement | null = null;
  private ballFlash: SVGCircleElement | null = null;
  private effectsG: SVGGElement | null = null;
  private effects: { g: SVGGElement; arc: SVGPathElement; dots: { el: SVGCircleElement; vx: number; vy: number }[]; t0: number }[] = [];
  private players = new Map<string, PlayerEls>();
  private trail: TrailPoint[] = [];
  private crowdFans: CrowdFan[] = [];
  private cornerFlags: CornerFlag[] = [];
  private cheerStart = 0;
  private cheerUntil = 0;
  private cheerActive = false;
  private lastScoreTotal = 0;
  private fieldClipRect: SVGRectElement | null = null;
  private lastTime = 0;
  private fieldKey = "";

  mount(svg: SVGSVGElement) {
    if (this.svg === svg) return;
    this.svg = svg;
    svg.replaceChildren();
    svg.setAttribute("viewBox", `${-VIEW_WIDTH / 2} ${-VIEW_HEIGHT / 2} ${VIEW_WIDTH} ${VIEW_HEIGHT}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    const defs = el("defs", {}, svg);
    const pattern = el("pattern", { id: "g-net", width: 9, height: 9, patternUnits: "userSpaceOnUse" }, defs);
    el("path", { d: "M9 0H0V9", fill: "none", stroke: "rgba(255,255,255,0.38)", "stroke-width": 1 }, pattern);
    const flagClip = el("clipPath", { id: "g-flagclip" }, defs);
    // Recorte no disco interno do jogador: a bandeira vai um pouco para
    // baixo do anel branco, sem fresta e sem sobrar espaço vazio.
    el("circle", { cx: 0, cy: 0, r: FLAG_R + 0.5 }, flagClip);
    const ballClip = el("clipPath", { id: "g-ballclip" }, defs);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS }, ballClip);
    // Recorte do gramado/quadra: acompanha as quinas arredondadas do campo.
    const fieldClip = el("clipPath", { id: "g-fieldclip" }, defs);
    this.fieldClipRect = el("rect", { x: 0, y: 0, width: 0, height: 0, rx: 0 }, fieldClip);

    this.world = el("g", {}, svg);
    this.fieldG = el("g", {}, this.world);
    this.trailPath = el("path", {
      fill: "none", stroke: "#ffffff", "stroke-opacity": 0.3, "stroke-width": 3, "stroke-linecap": "round", d: "",
    }, this.world);
    this.playersG = el("g", {}, this.world);

    this.effectsG = el("g", {}, this.world);
    this.ballG = el("g", {}, this.world);
    this.ballSquash = el("g", {}, this.ballG);
    this.ballSpin = el("g", { "clip-path": "url(#g-ballclip)" }, this.ballSquash);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS, fill: "#fffdf9" }, this.ballSpin);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS - 0.5, fill: "none", stroke: "rgba(0,0,0,0.35)", "stroke-width": 1 }, this.ballSpin);
    this.ballFlash = el("circle", { cx: 0, cy: 0, r: BALL_RADIUS, fill: "#ffffff", opacity: 0 }, this.ballG);

    this.fieldKey = "";
    this.players.clear();
    this.trail = [];
    this.cornerFlags = [];
  }

  reset() {
    this.trail = [];
    this.crowdFans = [];
    this.cornerFlags = [];
    this.cheerActive = false;
    this.cheerStart = 0;
    this.cheerUntil = 0;
    this.lastScoreTotal = 0;
    this.lastTime = 0;
    this.fieldKey = "";
    for (const effect of this.effects) effect.g.remove();
    this.effects = [];
    for (const els of this.players.values()) {
      els.g.remove();
    }
    this.players.clear();
  }

  /** Converte um clique/toque da tela para coordenadas de mundo. */
  pointToField(clientX: number, clientY: number) {
    if (!this.world) return { x: 0, y: 0 };
    const matrix = this.world.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return { x: clamp(point.x, -1000, 1000), y: clamp(point.y, -1000, 1000) };
  }

  draw(state: GameSnapshot, options: GameRenderOptions = {}) {
    if (!this.svg || !this.world || !this.fieldG || !this.playersG) return;
    const now = options.now ?? performance.now() / 1000;
    const dt = this.lastTime ? clamp(now - this.lastTime, 0, 0.05) : 1 / 60;
    this.lastTime = now;

    const theme = normalizeFieldTheme(state.fieldTheme);
    const key = `${state.field.w}x${state.field.h}:${theme.preset}:${theme.colorA}:${theme.colorB}`;
    if (key !== this.fieldKey) {
      this.fieldKey = key;
      this.buildField(state.field.w, state.field.h, theme);
    }

    const cam = options.cam ?? { x: 0, y: 0, zoom: 1 };
    this.world.setAttribute("transform", `translate(${(-cam.x * cam.zoom).toFixed(2)} ${(-cam.y * cam.zoom).toFixed(2)}) scale(${cam.zoom})`);

    this.updateTrail(state, dt);
    this.updateCrowd(state, now);
    this.updateCornerFlags(now);
    this.syncPlayers(state, now);
    this.drawBall(state);
    this.updateEffects(now);
  }

  /** Bandeirinhas de canto quadriculadas: as células ondulam como pano ao vento. */
  private updateCornerFlags(now: number) {
    if (this.cornerFlags.length === 0) return;
    const reduced = prefersReducedMotion();
    for (const cf of this.cornerFlags) {
      const t = now * 2.6 + cf.phase;
      const point = (j: number, k: number) => {
        // A onda cresce em direção à ponta (j = 1) para o pano parecer preso à haste.
        const wave = reduced
          ? 0
          : (Math.sin(t - j * 3.2) * 0.18 + Math.sin(t * 0.7 - j * 1.4) * 0.06) * cf.flagH * j;
        const x = cf.fx - cf.cx * cf.flagLen * j;
        const y = cf.topY + cf.flagH * k + wave;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      };
      for (const cell of cf.cells) {
        cell.poly.setAttribute("points", [
          point(cell.j0, cell.k0),
          point(cell.j1, cell.k0),
          point(cell.j1, cell.k1),
          point(cell.j0, cell.k1),
        ].join(" "));
      }
    }
  }

  /** Torcida: pula por ~1,8 s a cada gol, com ritmo e fase próprios por torcedor. */
  private updateCrowd(state: GameSnapshot, now: number) {
    const total = state.score.blue + state.score.orange;
    if (total > this.lastScoreTotal) {
      if (!prefersReducedMotion()) {
        this.cheerStart = now;
        this.cheerUntil = now + 2.4;
        this.cheerActive = true;
      }
    }
    this.lastScoreTotal = total;
    if (!this.cheerActive || this.crowdFans.length === 0) return;
    if (now >= this.cheerUntil) {
      this.cheerActive = false;
      for (const fan of this.crowdFans) {
        fan.g.setAttribute("transform", `translate(${fan.x} ${fan.y})`);
      }
      return;
    }
    const t = now - this.cheerStart;
    // Pulo mais lento e com menos repetições: ~1,1 pulo por segundo.
    const omega = Math.PI * 2 * 1.1;
    for (const fan of this.crowdFans) {
      const hop = Math.abs(Math.sin(t * omega + fan.phase));
      fan.g.setAttribute("transform", `translate(${fan.x} ${(fan.y - hop * fan.amp).toFixed(2)})`);
    }
  }

  private updateTrail(state: GameSnapshot, dt: number) {
    const ball = state.ball;
    if (!this.trailPath) return;
    if (Math.hypot(ball.vx, ball.vy) > 40) {
      this.trail.push({ x: ball.x, y: ball.y, life: 0.22 });
      if (this.trail.length > 18) this.trail.shift();
    }
    this.trail = this.trail.filter((point) => (point.life -= dt) > 0);
    this.trailPath.setAttribute(
      "d",
      this.trail.length > 1 ? this.trail.map((point, i) => `${i ? "L" : "M"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ") : "",
    );
  }

  private buildField(fw: number, fh: number, theme: FieldTheme) {
    const group = this.fieldG;
    if (!group) return;
    group.replaceChildren();
    const hw = fw / 2;
    const hh = fh / 2;
    const sx = fw / 1200;
    const sy = fh / 560;
    const s = Math.min(sx, sy);
    const futsal = theme.preset === "futsal";

    // Paleta por tema: gramado clássico, gramado customizado ou quadra de futsal.
    const stripeA = theme.preset === "custom" ? theme.colorA : futsal ? "#c98a4b" : "#2f9e44";
    const stripeB = theme.preset === "custom" ? theme.colorB : futsal ? "#bd7d40" : "#2a9140";
    const lineColor = futsal ? "#f8f4ea" : "#ffffff";
    const outer = futsal ? "#0a1016" : "#07130c";
    const apron = futsal ? "#1a2430" : "#12351f";
    const standBase = futsal ? "#101821" : "#101b15";
    const rowA = futsal ? "#1f2d3c" : "#22352a";
    const rowB = futsal ? "#192533" : "#1b2b22";
    const rail = futsal ? "#3c5166" : "#3a5144";
    const crowd = futsal
      ? ["#c9d6e3", "#ffd400", "#4fe08a", "#f2f5f7", "#ff8d4f", "#ff6b6b"]
      : ["#ffd400", "#4fe08a", "#f2f5f7", "#a5d8ff", "#ff8d4f", "#ff6b6b"];
    const skin = ["#f1c9a5", "#dba77b", "#b97d54", "#8f5c3a", "#f7dcc0"];
    this.crowdFans = [];
    this.cheerActive = false;

    el("rect", { x: -VIEW_WIDTH / 2, y: -VIEW_HEIGHT / 2, width: VIEW_WIDTH, height: VIEW_HEIGHT, fill: outer }, group);

    // Arquibancadas só atrás das linhas laterais (topo e base). As cabeceiras
    // ficam limpas: nada de arquibancada encostada nos gols.
    const apronPad = Math.max(5, 7 * s);
    // Arquibancadas cabem na área visível do enquadramento total (mesma conta
    // que limita a câmera em stadiumBounds).
    const bounds = stadiumBounds(fw, fh);
    const standHalfW = bounds.halfW;
    const topInner = -(hh + apronPad + 2);
    const tbDepth = Math.max(0, bounds.halfH + topInner);
    const topOuter = topInner - tbDepth;
    const seedBase = Math.round(fw * 0.31 + fh * 0.17) + (futsal ? 101 : 7);

    const rand = (n: number) => {
      const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const standEdge = futsal ? "#2c3d50" : "#2b3f33";
    const aisleFill = futsal ? "#16212d" : "#15231b";
    const drawStand = (x: number, y: number, w: number, h: number, fieldBelow: boolean, seed: number) => {
      if (w <= 0 || h <= 0) return;
      const cx = x + w / 2;
      const stand = el("g", {}, group);
      // Perspectiva em trapézio: a borda voltada para o campo é mais estreita
      // e a arquibancada alarga conforme se afasta do gramado.
      const outerHalf = w / 2;
      const innerHalf = outerHalf * 0.84;
      // f = 0 na borda voltada para o campo; f = 1 na borda de trás.
      const halfAt = (f: number) => innerHalf + (outerHalf - innerHalf) * f;
      const yAt = (f: number) => (fieldBelow ? y + h - f * h : y + f * h);
      const xAt = (u: number, f: number) => cx + u * halfAt(f);
      const pts = (pairs: [number, number][]) => pairs
        .map(([u, f]) => `${xAt(u, f).toFixed(1)},${yAt(f).toFixed(1)}`)
        .join(" ");
      const strip = (uA: number, uB: number, fA: number, fB: number, attrs: Record<string, string | number>) => el("polygon", {
        points: pts([[uA, fA], [uB, fA], [uB, fB], [uA, fB]]), ...attrs,
      }, stand);

      // Corpo da arquibancada em trapézio.
      el("polygon", { points: pts([[-1, 0], [1, 0], [1, 1], [-1, 1]]), fill: standBase }, stand);

      const levels = h >= 28 ? 3 : 2;
      const step = h / levels;
      const fanScale = clamp((step - 4) / 9.8, 0.5, 1);
      const wallH = Math.min(4, Math.max(2.5, h * 0.08));
      const wallFrac = Math.min(0.22, wallH / h);

      // Degraus: cada fileira é um patamar trapezoidal com o nariz marcado na
      // borda voltada para o campo.
      for (let level = 0; level < levels; level++) {
        const fA = level / levels;
        const fB = (level + 1) / levels;
        strip(-1, 1, fA, fB, { fill: level % 2 === 0 ? rowA : rowB });
        const fNose = fA + (fB - fA) * 0.08;
        el("line", {
          x1: xAt(-1, fNose), y1: yAt(fNose), x2: xAt(1, fNose), y2: yAt(fNose),
          stroke: rail, "stroke-width": 1, "stroke-opacity": 0.55,
        }, stand);
      }

      // Escadas de acesso dividem a arquibancada em setores e também alargam
      // com a perspectiva.
      const aisleCount = w > 260 ? Math.max(2, Math.round(w / 170)) : w > 110 ? 2 : 1;
      const aisleU: number[] = [];
      for (let k = 1; k <= aisleCount; k++) aisleU.push(-1 + (2 * k) / (aisleCount + 1));
      const aisleHalfU = Math.min(0.07, 4.2 / innerHalf);
      for (const u of aisleU) {
        strip(u - aisleHalfU, u + aisleHalfU, 0, 1, { fill: aisleFill });
        for (const edge of [-aisleHalfU, aisleHalfU]) {
          el("line", {
            x1: xAt(u + edge, 0), y1: yAt(0), x2: xAt(u + edge, 1), y2: yAt(1),
            stroke: rail, "stroke-width": 0.8, "stroke-opacity": 0.35,
          }, stand);
        }
      }

      // Torcida: colunas fixas em coordenadas da arquibancada (u = -1..1),
      // alinhadas em raios que convergem para o centro e afastam conforme a
      // perspectiva. Cada torcedor tem corpo e cabeça, com cores, altura e
      // posição variadas. Os grupos ficam guardados para pular no gol.
      const gap = 10.5;
      const colCount = Math.floor((outerHalf * 2 - 12) / gap);
      // Na arquibancada de cima o corpo cresce para trás (para o topo do
      // estádio); por isso a fileira ancora mais perto do campo, para o
      // torcedor caber dentro do degrau e da arquibancada.
      const fanBias = fieldBelow ? 0.26 : 0.86;
      for (let level = 0; level < levels; level++) {
        const f = (level + fanBias) / levels;
        const halfHere = halfAt(f);
        for (let i = 0; i < colCount; i++) {
          const h1 = rand(seed + level * 97.13 + i * 3.71);
          if (h1 > 0.94) continue;
          const h2 = rand(seed + 41.7 + level * 13.3 + i * 5.17);
          const h3 = rand(seed + 19.3 + level * 57.1 + i * 7.77);
          const h4 = rand(seed + 63.9 + level * 29.7 + i * 2.39);
          const h5 = rand(seed + 83.1 + level * 43.9 + i * 4.63);
          // Coluna alinhada: a mesma posição u em todas as fileiras.
          const u = ((i - (colCount - 1) / 2) * gap) / outerHalf;
          const fx = cx + u * halfHere + (h3 - 0.5) * 1.6;
          // Nada de torcedor em cima da escada de acesso.
          if (aisleU.some((au) => Math.abs(u - au) * halfHere < 6.5)) continue;
          const fy = yAt(f) - h4 * 0.4;
          const bodyW = (4.4 + h3 * 0.9) * fanScale;
          const bodyH = (4.8 + h5 * 1.1) * fanScale;
          const bodyColor = crowd[Math.floor(h2 * crowd.length) % crowd.length];
          const headColor = skin[Math.floor(h5 * skin.length) % skin.length];
          const fan = el("g", { transform: `translate(${fx.toFixed(1)} ${fy.toFixed(1)})` }, stand);
          const body = el("rect", {
            x: (-bodyW / 2).toFixed(2), y: (-bodyH).toFixed(2),
            width: bodyW.toFixed(2), height: bodyH.toFixed(2), rx: (bodyW / 2).toFixed(2),
            fill: bodyColor,
          }, fan);
          const headR = (1.85 + h3 * 0.35) * fanScale;
          const head = el("circle", { cx: 0, cy: (-bodyH - headR + 0.5 * fanScale).toFixed(2), r: headR.toFixed(2), fill: headColor }, fan);
          // Arquibancada de baixo (fieldBelow = false, campo acima): cabeça
          // primeiro e corpo depois, para o corpo cobrir a parte de baixo da
          // cabeça, conforme a perspectiva de quem olha o campo. Arquibancada
          // de cima (fieldBelow = true): corpo primeiro e cabeça depois, com a
          // cabeça à frente (torcida de frente para o gramado).
          if (fieldBelow) {
            fan.appendChild(body);
            fan.appendChild(head);
          } else {
            fan.insertBefore(head, body);
          }
          this.crowdFans.push({
            g: fan,
            x: Number(fx.toFixed(1)),
            y: Number(fy.toFixed(1)),
            phase: h4 * Math.PI * 2,
            amp: 2.6 + h5 * 2,
          });
        }
      }

      // Mureta frontal em trapézio entre a torcida e o campo, com corrimão.
      strip(-1, 1, 0, wallFrac, { fill: standEdge });
      const fRail = wallFrac * 0.5;
      el("line", {
        x1: xAt(-1, fRail), y1: yAt(fRail), x2: xAt(1, fRail), y2: yAt(fRail),
        stroke: rail, "stroke-width": 1.2, "stroke-opacity": 0.9,
      }, stand);
      el("polygon", {
        points: pts([[-1, 0], [1, 0], [1, 1], [-1, 1]]),
        fill: "none", stroke: rail, "stroke-width": 1.5, "stroke-opacity": 0.8, "stroke-linejoin": "round",
      }, stand);
    };
    drawStand(-standHalfW, topOuter, standHalfW * 2, tbDepth, true, seedBase + 1);
    drawStand(-standHalfW, -topOuter - tbDepth, standHalfW * 2, tbDepth, false, seedBase + 2);

    // Quinas arredondadas: o mesmo raio recorta o piso e desenha a linha
    // de fundo, então grama e trave encaixam sem canto solto.
    const cornerR = (futsal ? 16 : 34) * Math.max(0.55, s);
    if (this.fieldClipRect) {
      this.fieldClipRect.setAttribute("x", String(-hw));
      this.fieldClipRect.setAttribute("y", String(-hh));
      this.fieldClipRect.setAttribute("width", String(fw));
      this.fieldClipRect.setAttribute("height", String(fh));
      this.fieldClipRect.setAttribute("rx", String(cornerR));
    }

    // Pista/apron em volta do campo, acompanhando o raio das quinas.
    el("rect", {
      x: -hw - apronPad, y: -hh - apronPad, width: fw + apronPad * 2, height: fh + apronPad * 2,
      rx: cornerR + apronPad, fill: apron,
    }, group);

    // Piso do campo recortado no contorno arredondado.
    const surface = el("g", { "clip-path": "url(#g-fieldclip)" }, group);
    const stripes = futsal ? 10 : 8;
    const stripeW = fw / stripes;
    for (let i = 0; i < stripes; i++) {
      el("rect", {
        x: -hw + i * stripeW, y: -hh, width: stripeW + 0.8, height: fh,
        fill: i % 2 === 0 ? stripeA : stripeB,
      }, surface);
    }
    if (futsal) {
      // Junta das tábuas da quadra.
      for (let i = 1; i < stripes; i++) {
        const x = -hw + i * stripeW;
        el("line", { x1: x, y1: -hh, x2: x, y2: hh, stroke: "rgba(0,0,0,0.16)", "stroke-width": 1 }, surface);
      }
    }

    const lines = el("g", { fill: "none", stroke: lineColor, "stroke-opacity": 0.95, "stroke-linecap": "round" }, group);
    // Traço proporcional à largura (~0,65% do campo, como na referência).
    const mainW = Math.max(3, 8 * s);
    const boxW = Math.max(2.5, 6.5 * s);
    el("rect", { x: -hw, y: -hh, width: fw, height: fh, rx: cornerR, "stroke-width": mainW }, lines);
    el("line", { x1: 0, y1: -hh, x2: 0, y2: hh, "stroke-width": mainW }, lines);
    // Círculo central ~10% da largura do campo, como na referência.
    el("circle", { cx: 0, cy: 0, r: fw * 0.1015, "stroke-width": mainW }, lines);
    el("circle", { cx: 0, cy: 0, r: 5, fill: lineColor, stroke: "none" }, lines);

    const bigDepth = 140 * sx;
    const bigHalf = 160 * sy;
    const smallDepth = 55 * sx;
    const smallHalf = 95 * sy;
    for (const side of [-1, 1] as const) {
      const gx = side * hw;
      const bigX = side < 0 ? gx : gx - bigDepth;
      const smallX = side < 0 ? gx : gx - smallDepth;
      el("rect", { x: bigX, y: -bigHalf, width: bigDepth, height: bigHalf * 2, "stroke-width": boxW }, lines);
      el("rect", { x: smallX, y: -smallHalf, width: smallDepth, height: smallHalf * 2, "stroke-width": boxW }, lines);
      const spotX = side * (hw - 105 * sx);
      el("circle", { cx: spotX, cy: 0, r: 4.5, fill: lineColor, stroke: "none" }, lines);
      const arcHalf = Math.acos(35 / 52);
      const arcR = 52 * sx;
      const a0 = side < 0 ? -arcHalf : Math.PI - arcHalf;
      const a1 = side < 0 ? arcHalf : Math.PI + arcHalf;
      el("path", {
        d: `M${(spotX + Math.cos(a0) * arcR).toFixed(1)} ${(Math.sin(a0) * arcR).toFixed(1)}A${arcR} ${arcR} 0 0 1 ${(spotX + Math.cos(a1) * arcR).toFixed(1)} ${(Math.sin(a1) * arcR).toFixed(1)}`,
        "stroke-width": boxW,
      }, lines);
    }

    // Arco de canto em cada quina, centrado no vértice e maior que o
    // arredondamento para aparecer por dentro da quina; no gramado,
    // bandeirinha fincada no canto.
    const arcR = Math.max(cornerR * 1.9, 50 * s);
    for (const cx of [-1, 1] as const) {
      for (const cy of [-1, 1] as const) {
        const cornerX = cx * hw;
        const cornerY = cy * hh;
        const p1x = cornerX - cx * arcR;
        const p2y = cornerY - cy * arcR;
        const sweep = cx * cy > 0 ? 1 : 0;
        el("path", {
          d: `M${p1x.toFixed(1)} ${cornerY.toFixed(1)}A${arcR.toFixed(1)} ${arcR.toFixed(1)} 0 0 ${sweep} ${cornerX.toFixed(1)} ${p2y.toFixed(1)}`,
          "stroke-width": boxW,
        }, lines);
        if (!futsal) {
          // Bandeirinha fincada na própria quina arredondada: haste para cima
          // e flâmula apontando para dentro do campo.
          const inset = cornerR * (1 - Math.SQRT1_2);
          const fx = cornerX - cx * inset;
          const fy = cornerY - cy * inset;
          // Proporção de bandeirinha de canto: haste esguia com cerca de
          // 2,5% da largura do campo e flâmula ~0,6 da haste.
          const poleH = Math.max(16, 32 * s);
          const topY = fy - poleH;
          const flagLen = Math.max(11, 20 * s);
          const flagH = Math.max(8, 13 * s);
          const poleW = Math.max(1.6, 2.2 * s);
          el("circle", { cx: fx, cy: fy, r: Math.max(1.8, 2.4 * s), fill: "#f4f1e8" }, group);
          el("line", {
            x1: fx, y1: fy, x2: fx, y2: topY,
            stroke: "#f4f1e8", "stroke-width": poleW, "stroke-linecap": "round",
          }, group);
          // Bandeira quadriculada laranja e amarelo: 4x3 células que ondulam juntas.
          const cols = 4;
          const rows = 3;
          const cells: CornerFlagCell[] = [];
          for (let col = 0; col < cols; col++) {
            for (let row = 0; row < rows; row++) {
              const poly = el("polygon", {
                fill: (col + row) % 2 === 0 ? "#ff8d4f" : "#ffd400",
                stroke: "rgba(0,0,0,0.12)",
                "stroke-width": 0.4,
              }, group);
              cells.push({
                poly,
                j0: col / cols,
                j1: (col + 1) / cols,
                k0: row / rows,
                k1: (row + 1) / rows,
              });
            }
          }
          this.cornerFlags.push({
            cells, fx, topY, cx, flagLen, flagH,
            phase: (cx > 0 ? 0.6 : 0) + (cy > 0 ? 1.1 : 0),
          });
        }
      }
    }

    // Gol: rede atrás da linha, contorno fino e duas traves, proporcionais ao campo.
    const goalHalf = goalHalfFor(fw);
    const goalDepth = goalDepthFor(fw);
    for (const side of [-1, 1] as const) {
      const mouthX = side * hw;
      const x0 = Math.min(mouthX, mouthX + side * goalDepth);
      el("rect", { x: x0, y: -goalHalf, width: goalDepth, height: goalHalf * 2, fill: futsal ? "rgba(6, 10, 16, 0.5)" : "rgba(6, 20, 12, 0.45)" }, group);
      el("rect", { x: x0, y: -goalHalf, width: goalDepth, height: goalHalf * 2, fill: "url(#g-net)", opacity: 0.6 }, group);
      el("rect", { x: x0, y: -goalHalf, width: goalDepth, height: goalHalf * 2, fill: "none", stroke: lineColor, "stroke-width": 2.5 }, group);
      for (const y of [-goalHalf, goalHalf]) {
        el("circle", { cx: mouthX, cy: y, r: POST_RADIUS, fill: lineColor }, group);
      }
    }
  }

  private createPlayer(player: GameActor, flagKey: string): PlayerEls {
    const g = el("g", {}, this.playersG);
    // Bandeira e fundo ficam dentro do mesmo recorte circular do jogador. A
    // imagem passa um pouco do raio interno para não deixar fresta de
    // antialiasing; o anel branco é desenhado por cima, por dentro do disco.
    const disk = el("g", { "clip-path": "url(#g-flagclip)" }, g);
    const fallback = el("circle", {
      cx: 0, cy: 0, r: FLAG_R, fill: TEAM_SOFT[player.team],
    }, disk);
    // Bandeiras em /games/flags/4x3 têm proporção 4:3: cobre o círculo
    // inteiro estendendo a largura na mesma proporção, com o recorte
    // centralizado (xMidYMid slice) para nenhuma bandeira distorcer.
    const flagH = (FLAG_R + 1.5) * 2;
    const flagW = flagH * (4 / 3);
    const flag = el("image", {
      x: -flagW / 2, y: -flagH / 2, width: flagW, height: flagH,
      preserveAspectRatio: "xMidYMid slice",
      href: `/games/flags/4x3/${flagKey}.svg`,
    }, disk);
    el("circle", {
      cx: 0, cy: 0, r: PLAYER_RADIUS - RING_W / 2, fill: "none", stroke: "#ffffff", "stroke-width": RING_W,
    }, g);
    const flash = el("circle", { cx: 0, cy: 0, r: PLAYER_RADIUS + 1, fill: "#ffffff", opacity: 0 }, g);
    const nameEl = el("text", {
      y: -PLAYER_RADIUS - 14, "text-anchor": "middle", "font-size": 10, "font-weight": 600,
      "font-family": '"JetBrains Mono", monospace', fill: "#ffffff",
    }, g);
    nameEl.textContent = player.name.slice(0, 12);
    const chargeG = el("g", { transform: `translate(0 ${-PLAYER_RADIUS - 6})`, display: "none" }, g);
    el("rect", { x: -18, y: -2, width: 36, height: 4, fill: "rgba(255,255,255,0.25)" }, chargeG);
    const chargeFg = el("rect", { x: -18, y: -2, width: 0, height: 4, fill: "#ffffff" }, chargeG);
    return {
      g, flash, fallback, flag, nameEl, chargeG, chargeFg,
      team: player.team, flagKey, name: player.name, lastFlash: 0,
      phase: phaseFor(player.id),
    };
  }

  private syncPlayers(state: GameSnapshot, now: number) {
    const seen = new Set<string>();
    for (const player of state.players) {
      seen.add(player.id);
      const flagKey = state.flags[player.team];
      let els = this.players.get(player.id);
      if (!els) {
        els = this.createPlayer(player, flagKey);
        this.players.set(player.id, els);
      }
      if (els.team !== player.team) {
        els.team = player.team;
        els.fallback.setAttribute("fill", TEAM_SOFT[player.team]);
      }
      if (els.flagKey !== flagKey) {
        els.flagKey = flagKey;
        els.flag.setAttribute("href", `/games/flags/4x3/${flagKey}.svg`);
      }
      if (els.name !== player.name) {
        els.name = player.name;
        els.nameEl.textContent = player.name.slice(0, 12);
      }

      els.g.setAttribute("transform", `translate(${player.x.toFixed(1)} ${player.y.toFixed(1)})`);

      // Bandeira do jogador: leve balanço de pano ao vento, dentro do recorte
      // circular do disco (a imagem tem folga para não abrir fresta na borda).
      if (prefersReducedMotion()) {
        els.flag.setAttribute("transform", "");
      } else {
        const t = now * 2.2 + els.phase;
        const sway = Math.sin(t) * 3.2 + Math.sin(t * 1.7 + 1.1) * 1.1;
        const stretch = 1 + Math.sin(t * 0.9 + 0.5) * 0.025;
        els.flag.setAttribute("transform", `skewX(${sway.toFixed(2)}) scale(${stretch.toFixed(4)} 1)`);
      }

      els.flash.setAttribute("opacity", player.flash > 0 ? String(Math.min(0.7, (player.flash / 0.18) * 0.7)) : "0");
      if (player.flash > 0.3 && els.lastFlash <= 0.3) this.spawnBurst(player, now);
      els.lastFlash = player.flash;

      const charging = player.charge > 0.01;
      setDisplay(els.chargeG, charging);
      if (charging) {
        els.chargeFg.setAttribute("width", String(36 * Math.min(1, player.charge)));
        els.chargeFg.setAttribute("fill", player.charge >= 0.99 ? "#ff453a" : player.charge >= 0.5 ? "#ffd400" : "#ffffff");
      }

    }
    for (const [id, els] of this.players) {
      if (seen.has(id)) continue;
      els.g.remove();
      this.players.delete(id);
    }
  }

  /** Arco + partículas do chute máximo: nasce, expande e some em ~0,55s. */
  private spawnBurst(player: GameActor, now: number) {
    if (!this.effectsG || this.effects.length >= 6) return;
    const angle = Math.atan2(player.facingY || 0, player.facingX || 1) * (180 / Math.PI);
    const g = el("g", { transform: `translate(${player.x.toFixed(1)} ${player.y.toFixed(1)}) rotate(${angle.toFixed(1)})` }, this.effectsG);
    const arc = el("path", { fill: "none", stroke: "#ffffff", "stroke-width": 5, "stroke-linecap": "round" }, g);
    const dots: { el: SVGCircleElement; vx: number; vy: number }[] = [];
    for (let i = 0; i < 10; i++) {
      const a = ((i / 9) * 140 - 70) * (Math.PI / 180);
      const speed = 130 + (i % 3) * 45;
      const dot = el("circle", { r: 2.5, fill: "#ffd400", cx: 0, cy: 0 }, g);
      dots.push({ el: dot, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
    }
    this.effects.push({ g, arc, dots, t0: now });
  }

  private updateEffects(now: number) {
    const life = 0.55;
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i];
      const age = now - effect.t0;
      if (age > life) {
        effect.g.remove();
        this.effects.splice(i, 1);
        continue;
      }
      const p = age / life;
      const r = 30 + 26 * p;
      const a0 = (-65 * Math.PI) / 180;
      const a1 = (65 * Math.PI) / 180;
      effect.arc.setAttribute(
        "d",
        `M${(Math.cos(a0) * r).toFixed(1)} ${(Math.sin(a0) * r).toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${(Math.cos(a1) * r).toFixed(1)} ${(Math.sin(a1) * r).toFixed(1)}`,
      );
      effect.g.setAttribute("opacity", String(1 - p * 0.9));
      for (const dot of effect.dots) {
        dot.el.setAttribute("transform", `translate(${(dot.vx * age).toFixed(1)} ${(dot.vy * age).toFixed(1)})`);
      }
    }
  }

  private drawBall(state: GameSnapshot) {
    if (!this.ballG || !this.ballSquash || !this.ballSpin || !this.ballFlash) return;
    const ball = state.ball;
    this.ballG.setAttribute("transform", `translate(${ball.x.toFixed(1)} ${ball.y.toFixed(1)})`);
    this.ballSpin.setAttribute("transform", `rotate(${((ball.rotation ?? 0) * 180 / Math.PI).toFixed(1)})`);
    // Distorção elástica da mola de contato: a bola comprime na direção do
    // impacto e estica na tangente (mesmo modelo do motor).
    const deform = Math.min(ball.deformation ?? 0, 0.34);
    this.ballSquash.setAttribute("transform", deform > 0.005
      ? `rotate(${((ball.deformationAngle ?? 0) * 180 / Math.PI).toFixed(1)}) scale(${(1 - deform).toFixed(3)} ${(1 + deform * 0.48).toFixed(3)})`
      : "");
    const flash = ball.flash ?? 0;
    this.ballFlash.setAttribute("opacity", flash > 0 ? String(Math.min(0.7, (flash / 0.18) * 0.7)) : "0");
  }
}
