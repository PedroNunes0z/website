import type { GameActor, GameSnapshot } from "@/lib/game-engine";
import type { GameTeam } from "@/lib/games";
import { BALL_RADIUS, GOAL_DEPTH, GOAL_HALF, PLAYER_RADIUS, VIEW_HEIGHT, VIEW_WIDTH } from "@/lib/game-engine";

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
const FLAG_R = PLAYER_RADIUS;
const TEAM_COLOR: Record<GameTeam, string> = { blue: "#009c3b", orange: "#ffd400" };
const TEAM_SOFT: Record<GameTeam, string> = { blue: "#4fe08a", orange: "#fff0a0" };

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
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
  dash: SVGLineElement;
  flash: SVGCircleElement;
  body: SVGCircleElement;
  fallback: SVGCircleElement;
  flag: SVGImageElement;
  nameEl: SVGTextElement;
  chargeG: SVGGElement;
  chargeFg: SVGRectElement;
  lastFlash: number;
  team: GameTeam;
  flagKey: string;
  name: string;
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

export class GameRenderer {
  private svg: SVGSVGElement | null = null;
  private world: SVGGElement | null = null;
  private fieldG: SVGGElement | null = null;
  private dashG: SVGGElement | null = null;
  private playersG: SVGGElement | null = null;
  private trailPath: SVGPathElement | null = null;
  private ballG: SVGGElement | null = null;
  private ballSpin: SVGGElement | null = null;
  private ballFlash: SVGCircleElement | null = null;
  private effectsG: SVGGElement | null = null;
  private effects: { g: SVGGElement; arc: SVGPathElement; dots: { el: SVGCircleElement; vx: number; vy: number }[]; t0: number }[] = [];
  private players = new Map<string, PlayerEls>();
  private trail: TrailPoint[] = [];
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
    el("circle", { cx: 0, cy: 0, r: FLAG_R }, flagClip);
    const ballClip = el("clipPath", { id: "g-ballclip" }, defs);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS }, ballClip);

    this.world = el("g", {}, svg);
    this.fieldG = el("g", {}, this.world);
    this.trailPath = el("path", {
      fill: "none", stroke: "#ffffff", "stroke-opacity": 0.3, "stroke-width": 3, "stroke-linecap": "round", d: "",
    }, this.world);
    this.dashG = el("g", {}, this.world);
    this.playersG = el("g", {}, this.world);

    this.effectsG = el("g", {}, this.world);
    this.ballG = el("g", {}, this.world);
    this.ballSpin = el("g", { "clip-path": "url(#g-ballclip)" }, this.ballG);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS, fill: "#fffdf9" }, this.ballSpin);
    el("circle", { cx: 0, cy: 0, r: BALL_RADIUS - 0.5, fill: "none", stroke: "rgba(0,0,0,0.35)", "stroke-width": 1 }, this.ballSpin);
    this.ballFlash = el("circle", { cx: 0, cy: 0, r: BALL_RADIUS, fill: "#ffffff", opacity: 0 }, this.ballG);

    this.fieldKey = "";
    this.players.clear();
    this.trail = [];
  }

  reset() {
    this.trail = [];
    this.lastTime = 0;
    this.fieldKey = "";
    for (const effect of this.effects) effect.g.remove();
    this.effects = [];
    for (const els of this.players.values()) {
      els.g.remove();
      els.dash.remove();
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
    if (!this.svg || !this.world || !this.fieldG || !this.playersG || !this.dashG) return;
    const now = options.now ?? performance.now() / 1000;
    const dt = this.lastTime ? clamp(now - this.lastTime, 0, 0.05) : 1 / 60;
    this.lastTime = now;

    const key = `${state.field.w}x${state.field.h}`;
    if (key !== this.fieldKey) {
      this.fieldKey = key;
      this.buildField(state.field.w, state.field.h);
    }

    const cam = options.cam ?? { x: 0, y: 0, zoom: 1 };
    this.world.setAttribute("transform", `translate(${(-cam.x * cam.zoom).toFixed(2)} ${(-cam.y * cam.zoom).toFixed(2)}) scale(${cam.zoom})`);

    this.updateTrail(state, dt);
    this.syncPlayers(state, now);
    this.drawBall(state);
    this.updateEffects(now);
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

  private buildField(fw: number, fh: number) {
    const group = this.fieldG;
    if (!group) return;
    group.replaceChildren();
    const hw = fw / 2;
    const hh = fh / 2;
    const sx = fw / 1200;
    const sy = fh / 560;
    const s = Math.min(sx, sy);

    el("rect", { x: -VIEW_WIDTH / 2, y: -VIEW_HEIGHT / 2, width: VIEW_WIDTH, height: VIEW_HEIGHT, fill: "#07130c" }, group);

    // Gramado plano em faixas alternadas.
    const stripes = 8;
    const stripeW = fw / stripes;
    for (let i = 0; i < stripes; i++) {
      el("rect", { x: -hw + i * stripeW, y: -hh, width: stripeW + 0.6, height: fh, fill: i % 2 === 0 ? "#2f9e44" : "#2a9140" }, group);
    }

    // Corte chanfrado nos cantos: triângulos do fundo sobre a grama.
    const cut = 26 * s;
    for (const cx of [-1, 1] as const) {
      for (const cy of [-1, 1] as const) {
        el("polygon", {
          points: `${cx * hw},${cy * hh} ${cx * (hw - cut)},${cy * hh} ${cx * hw},${cy * (hh - cut)}`,
          fill: "#07130c",
        }, group);
      }
    }

    const lines = el("g", { fill: "none", stroke: "#ffffff", "stroke-opacity": 0.95 }, group);
    const mainW = Math.max(3, 4 * s);
    const boxW = Math.max(3, 3.5 * s);
    el("line", { x1: -hw + cut, y1: -hh, x2: hw - cut, y2: -hh, "stroke-width": mainW }, lines);
    el("line", { x1: -hw + cut, y1: hh, x2: hw - cut, y2: hh, "stroke-width": mainW }, lines);
    for (const side of [-1, 1] as const) {
      const gx = side * hw;
      el("line", { x1: gx, y1: -hh + cut, x2: gx, y2: -GOAL_HALF, "stroke-width": mainW }, lines);
      el("line", { x1: gx, y1: GOAL_HALF, x2: gx, y2: hh - cut, "stroke-width": mainW }, lines);
      el("line", { x1: gx, y1: -hh + cut, x2: gx - side * cut, y2: -hh, "stroke-width": mainW }, lines);
      el("line", { x1: gx, y1: hh - cut, x2: gx - side * cut, y2: hh, "stroke-width": mainW }, lines);
      el("line", {
        x1: gx, y1: -GOAL_HALF, x2: gx, y2: GOAL_HALF,
        "stroke-width": mainW, "stroke-dasharray": "0.1 11", "stroke-linecap": "round",
      }, lines);
    }
    el("line", { x1: 0, y1: -hh, x2: 0, y2: hh, "stroke-width": mainW }, lines);
    el("circle", { cx: 0, cy: 0, r: 75 * s, "stroke-width": mainW }, lines);
    el("circle", { cx: 0, cy: 0, r: 5, fill: "#ffffff", stroke: "none" }, lines);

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
      el("circle", { cx: spotX, cy: 0, r: 4.5, fill: "#ffffff", stroke: "none" }, lines);
      const arcHalf = Math.acos(35 / 52);
      const arcR = 52 * sx;
      const a0 = side < 0 ? -arcHalf : Math.PI - arcHalf;
      const a1 = side < 0 ? arcHalf : Math.PI + arcHalf;
      el("path", {
        d: `M${(spotX + Math.cos(a0) * arcR).toFixed(1)} ${(Math.sin(a0) * arcR).toFixed(1)}A${arcR} ${arcR} 0 0 1 ${(spotX + Math.cos(a1) * arcR).toFixed(1)} ${(Math.sin(a1) * arcR).toFixed(1)}`,
        "stroke-width": boxW,
      }, lines);
    }

    // Gol em vista de planta: caixa de rede atrás da linha com moldura
    // dupla, diagonais de canto da rede e traves circulares na boca.
    for (const side of [-1, 1] as const) {
      const mouthX = side * hw;
      const backX = mouthX + side * GOAL_DEPTH;
      const x0 = Math.min(mouthX, backX);
      const inset = 8;
      // Rede: fundo escuro + grade fina em toda a caixa.
      el("rect", { x: x0, y: -GOAL_HALF, width: GOAL_DEPTH, height: GOAL_HALF * 2, fill: "rgba(6, 20, 12, 0.55)" }, group);
      el("rect", { x: x0, y: -GOAL_HALF, width: GOAL_DEPTH, height: GOAL_HALF * 2, fill: "url(#g-net)", opacity: 0.85 }, group);
      // Moldura externa na lateral e no fundo (boca aberta, sem travessão).
      el("path", {
        d: `M${mouthX} ${-GOAL_HALF} L${backX} ${-GOAL_HALF} L${backX} ${GOAL_HALF} L${mouthX} ${GOAL_HALF}`,
        fill: "none", stroke: "#ffffff", "stroke-width": 2.5,
      }, group);
      // Moldura interna fina: dá a impressão de profundidade da rede.
      const ix = backX - side * inset;
      el("path", {
        d: `M${mouthX + side * inset} ${-GOAL_HALF + inset} L${ix} ${-GOAL_HALF + inset} L${ix} ${GOAL_HALF - inset} L${mouthX + side * inset} ${GOAL_HALF - inset}`,
        fill: "none", stroke: "rgba(255,255,255,0.45)", "stroke-width": 1.5,
      }, group);
      // Diagonais dos cantos (a rede afunila da boca para o fundo).
      for (const y of [-GOAL_HALF, GOAL_HALF]) {
        const innerY = y > 0 ? GOAL_HALF - inset : -GOAL_HALF + inset;
        el("line", {
          x1: mouthX, y1: y, x2: ix, y2: innerY,
          stroke: "rgba(255,255,255,0.45)", "stroke-width": 1.5,
        }, group);
      }
      // Traves: discos brancos nos cantos da boca.
      for (const y of [-GOAL_HALF, GOAL_HALF]) {
        el("circle", { cx: mouthX, cy: y, r: 6.5, fill: "#ffffff", stroke: "rgba(0,0,0,0.3)", "stroke-width": 1.5 }, group);
      }
    }
  }

  private createPlayer(player: GameActor, flagKey: string): PlayerEls {
    const g = el("g", {}, this.playersG);
    const dash = el("line", { stroke: TEAM_SOFT[player.team], "stroke-width": PLAYER_RADIUS * 0.8, "stroke-linecap": "round", display: "none" }, this.dashG);
    const body = el("circle", { cx: 0, cy: 0, r: PLAYER_RADIUS, fill: TEAM_COLOR[player.team] }, g);
    const fallback = el("circle", { cx: 0, cy: 0, r: FLAG_R, fill: TEAM_SOFT[player.team] }, g);
    const flag = el("image", {
      x: -FLAG_R, y: -FLAG_R, width: FLAG_R * 2, height: FLAG_R * 2,
      preserveAspectRatio: "xMidYMid slice", "clip-path": "url(#g-flagclip)",
      href: `/games/flags/4x3/${flagKey}.svg`,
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
      g, dash, flash, body, fallback, flag, nameEl, chargeG, chargeFg,
      team: player.team, flagKey, name: player.name, lastFlash: 0,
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
        els.body.setAttribute("fill", TEAM_COLOR[player.team]);
        els.fallback.setAttribute("fill", TEAM_SOFT[player.team]);
        els.dash.setAttribute("stroke", TEAM_SOFT[player.team]);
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

      els.flash.setAttribute("opacity", player.flash > 0 ? String(Math.min(0.7, (player.flash / 0.18) * 0.7)) : "0");
      if (player.flash > 0.3 && els.lastFlash <= 0.3) this.spawnBurst(player, now);
      els.lastFlash = player.flash;

      const charging = player.charge > 0.01;
      setDisplay(els.chargeG, charging);
      if (charging) {
        els.chargeFg.setAttribute("width", String(36 * Math.min(1, player.charge)));
        els.chargeFg.setAttribute("fill", player.charge >= 0.99 ? "#ff453a" : player.charge >= 0.5 ? "#ffd400" : "#ffffff");
      }

      const speed = Math.hypot(player.vx, player.vy);
      const dashing = player.dashRemaining > 0 && speed > 40;
      setDisplay(els.dash, dashing);
      if (dashing) {
        els.dash.setAttribute("x1", String(player.x - player.vx * 0.045));
        els.dash.setAttribute("y1", String(player.y - player.vy * 0.045));
        els.dash.setAttribute("x2", String(player.x));
        els.dash.setAttribute("y2", String(player.y));
      }
    }
    for (const [id, els] of this.players) {
      if (seen.has(id)) continue;
      els.g.remove();
      els.dash.remove();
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
    if (!this.ballG || !this.ballSpin || !this.ballFlash) return;
    const ball = state.ball;
    this.ballG.setAttribute("transform", `translate(${ball.x.toFixed(1)} ${ball.y.toFixed(1)})`);
    this.ballSpin.setAttribute("transform", `rotate(${((ball.rotation ?? 0) * 180 / Math.PI).toFixed(1)})`);
    const flash = ball.flash ?? 0;
    this.ballFlash.setAttribute("opacity", flash > 0 ? String(Math.min(0.7, (flash / 0.18) * 0.7)) : "0");
  }
}
