import type { GameActor, GameSnapshot } from "@/lib/game-engine";
import type { GameTeam } from "@/lib/games";
import {
  BALL_RADIUS, GOAL_DEPTH, GOAL_HALF, PLAYER_RADIUS, VIEW_HEIGHT, VIEW_WIDTH,
  normalizeFieldTheme, type FieldTheme,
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
const FLAG_R = PLAYER_RADIUS;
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
    // Recorte no disco do jogador: a bandeira cobre até a borda, sem
    // sobrar espaço vazio em volta do "corpo".
    el("circle", { cx: 0, cy: 0, r: PLAYER_RADIUS }, flagClip);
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
  }

  reset() {
    this.trail = [];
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
      ? ["#c9d6e3", "#ffd400", "#4fe08a", "#f2f5f7"]
      : ["#ffd400", "#4fe08a", "#f2f5f7", "#a5d8ff"];

    el("rect", { x: -VIEW_WIDTH / 2, y: -VIEW_HEIGHT / 2, width: VIEW_WIDTH, height: VIEW_HEIGHT, fill: outer }, group);

    // Arquibancadas: arquibancada reta atrás de cada linha de fundo e duas
    // laterais em cada lado, abertas na faixa dos gols.
    const edgeX = VIEW_WIDTH / 2 - 14;
    const edgeY = VIEW_HEIGHT / 2 - 14;
    const sideInnerX = hw + 12;
    const sideDepth = clamp(edgeX - sideInnerX, 0, 76);
    const outerSideX = sideInnerX + sideDepth;
    const topInner = -(hh + 22);
    const tbDepth = clamp(edgeY - Math.abs(topInner), 0, 62);
    const topOuter = topInner - tbDepth;
    const goalGap = GOAL_HALF + 14;
    const seedBase = Math.round(fw * 0.31 + fh * 0.17) + (futsal ? 101 : 7);

    const rand = (n: number) => {
      const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const drawStand = (x: number, y: number, w: number, h: number, vertical: boolean, seed: number) => {
      if (w <= 0 || h <= 0) return;
      const stand = el("g", {}, group);
      el("rect", { x, y, width: w, height: h, rx: 6, fill: standBase }, stand);
      const levels = 3;
      const step = (vertical ? w : h) / levels;
      for (let level = 0; level < levels; level++) {
        if (vertical) {
          el("rect", {
            x: x + level * step + 1, y: y + 2, width: Math.max(0, step - 2), height: Math.max(0, h - 4),
            fill: level % 2 === 0 ? rowA : rowB,
          }, stand);
        } else {
          el("rect", {
            x: x + 2, y: y + level * step + 1, width: Math.max(0, w - 4), height: Math.max(0, step - 2),
            fill: level % 2 === 0 ? rowA : rowB,
          }, stand);
        }
      }
      const gap = 15;
      if (vertical) {
        const count = Math.floor((h - 14) / gap);
        const startY = y + (h - count * gap) / 2 + gap / 2;
        for (let level = 0; level < levels; level++) {
          const cx = x + level * step + step / 2;
          for (let i = 0; i < count; i++) {
            const h1 = rand(seed + level * 97.13 + i * 3.71);
            if (h1 > 0.62) continue;
            const h2 = rand(seed + 41.7 + level * 13.3 + i * 5.17);
            el("circle", {
              cx: cx.toFixed(1), cy: (startY + i * gap).toFixed(1), r: 2.4,
              fill: crowd[Math.floor(h2 * crowd.length) % crowd.length], opacity: 0.78,
            }, stand);
          }
        }
      } else {
        const count = Math.floor((w - 14) / gap);
        const startX = x + (w - count * gap) / 2 + gap / 2;
        for (let level = 0; level < levels; level++) {
          const cy = y + level * step + step / 2;
          for (let i = 0; i < count; i++) {
            // Corredores a cada ~18 lugares deixam a arquibancada respirar.
            if (i % 18 === 0) continue;
            const h1 = rand(seed + level * 97.13 + i * 3.71);
            if (h1 > 0.62) continue;
            const h2 = rand(seed + 41.7 + level * 13.3 + i * 5.17);
            el("circle", {
              cx: (startX + i * gap).toFixed(1), cy: cy.toFixed(1), r: 2.4,
              fill: crowd[Math.floor(h2 * crowd.length) % crowd.length], opacity: 0.78,
            }, stand);
          }
        }
      }
      el("rect", {
        x, y, width: w, height: h, rx: 6, fill: "none", stroke: rail, "stroke-width": 1.5, "stroke-opacity": 0.75,
      }, stand);
    };
    drawStand(-outerSideX, topOuter, outerSideX * 2, tbDepth, false, seedBase + 1);
    drawStand(-outerSideX, -topOuter - tbDepth, outerSideX * 2, tbDepth, false, seedBase + 2);
    for (const side of [-1, 1] as const) {
      const x = side < 0 ? -outerSideX : sideInnerX;
      const topH = Math.abs(topInner + 6 + goalGap);
      if (topH > 0) {
        drawStand(x, topInner + 6, sideDepth, topH, true, seedBase + (side < 0 ? 3 : 4));
        drawStand(x, goalGap, sideDepth, topH, true, seedBase + (side < 0 ? 5 : 6));
      }
    }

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
    const apronPad = Math.max(5, 7 * s);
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
    const mainW = Math.max(3, 4 * s);
    const boxW = Math.max(3, 3.5 * s);
    el("rect", { x: -hw, y: -hh, width: fw, height: fh, rx: cornerR, "stroke-width": mainW }, lines);
    el("line", { x1: 0, y1: -hh, x2: 0, y2: hh, "stroke-width": mainW }, lines);
    el("circle", { cx: 0, cy: 0, r: 75 * s, "stroke-width": mainW }, lines);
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
          const fx = cornerX - cx * 4 * s;
          const fy = cornerY - cy * 4 * s;
          const topY = fy - 17 * s;
          el("line", { x1: fx, y1: fy, x2: fx, y2: topY, stroke: "#f4f1e8", "stroke-width": Math.max(1.5, 2 * s), "stroke-linecap": "round" }, group);
          el("polygon", {
            points: `${fx.toFixed(1)},${topY.toFixed(1)} ${(fx - cx * 11 * s).toFixed(1)},${(topY + 4.5 * s).toFixed(1)} ${fx.toFixed(1)},${(topY + 9 * s).toFixed(1)}`,
            fill: "#ffd400",
          }, group);
        }
      }
    }

    // Gol: rede atrás da linha, contorno fino e duas traves.
    for (const side of [-1, 1] as const) {
      const mouthX = side * hw;
      const x0 = Math.min(mouthX, mouthX + side * GOAL_DEPTH);
      el("rect", { x: x0, y: -GOAL_HALF, width: GOAL_DEPTH, height: GOAL_HALF * 2, fill: futsal ? "rgba(6, 10, 16, 0.5)" : "rgba(6, 20, 12, 0.45)" }, group);
      el("rect", { x: x0, y: -GOAL_HALF, width: GOAL_DEPTH, height: GOAL_HALF * 2, fill: "url(#g-net)", opacity: 0.6 }, group);
      el("rect", { x: x0, y: -GOAL_HALF, width: GOAL_DEPTH, height: GOAL_HALF * 2, fill: "none", stroke: lineColor, "stroke-width": 2.5 }, group);
      for (const y of [-GOAL_HALF, GOAL_HALF]) {
        el("circle", { cx: mouthX, cy: y, r: 5, fill: lineColor }, group);
      }
    }
  }

  private createPlayer(player: GameActor, flagKey: string): PlayerEls {
    const g = el("g", {}, this.playersG);
    // Bandeira e fundo ficam dentro do mesmo recorte circular do jogador, sem
    // contorno em volta. A imagem passa um pouco do raio para não deixar
    // fresta de antialiasing na borda do disco.
    const disk = el("g", { "clip-path": "url(#g-flagclip)" }, g);
    const fallback = el("circle", {
      cx: 0, cy: 0, r: FLAG_R, fill: TEAM_SOFT[player.team],
    }, disk);
    // Bandeiras em /games/flags/4x3 têm proporção 4:3: cobre o círculo
    // inteiro estendendo a largura na mesma proporção.
    const bleed = 1;
    const flagH = (FLAG_R + bleed) * 2;
    const flagW = flagH * (4 / 3);
    const flag = el("image", {
      x: -flagW / 2, y: -flagH / 2, width: flagW, height: flagH,
      preserveAspectRatio: "xMidYMid slice",
      href: `/games/flags/4x3/${flagKey}.svg`,
    }, disk);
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
