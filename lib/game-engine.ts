import type { GameId, GameRoomPlayer, GameTeam } from "@/lib/games";

/**
 * Motor determinístico dos jogos de arena.
 *
 * O módulo concentra regras, física, fluxo de partida e a nova inteligência
 * dos bots. Ele não desenha nada: a renderização vive em `game-renderer.ts`.
 * Host e convidados rodam exatamente este passo a 60 Hz; o convidado converge
 * para o snapshot autoritativo sem trocar de estado a cada pacote.
 */

export type BotDifficulty = "easy" | "normal" | "hard";

export interface GameInput {
  x: number;
  y: number;
  kickSeq: number;
  dashSeq: number;
  aimX: number;
  aimY: number;
  power: number;
  spin: boolean;
  charging: boolean;
}

export interface GameActor {
  id: string;
  name: string;
  team: GameTeam;
  bot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  cooldown: number;
  knockX: number;
  knockY: number;
  facingX: number;
  facingY: number;
  aimX: number;
  aimY: number;
  charge: number;
  curve: boolean;
  dashCooldown: number;
  dashRemaining: number;
  dashX: number;
  dashY: number;
  lastDashSeq: number;
  /** Tempo parado perto da bola lenta: dispara a manobra anti-trava. */
  stall: number;
  /** Clarão pós-chute (s): clareia o personagem e a bola. */
  flash: number;
  /** Tempo até a próxima decisão da IA (s). */
  think: number;
  /** Destino atual de navegação definido pela IA. */
  intentX: number;
  intentY: number;
  /** 0 = nenhum, 1 = chute, 2 = passe, 3 = afastar. */
  strikeIntent: number;
  strikePower: number;
  strikeAimX: number;
  strikeAimY: number;
  /** 0..1: reação, precisão e ousadia dos bots. */
  skill: number;
  /** 0 = perseguidor, 1 = apoio, 2 = cobertura, 3 = goleiro. */
  role: number;
  /** Faixa lateral fixa por bot para evitar todos na mesma linha. */
  lane: number;
  /** A IA quer dar um dash neste plano. */
  dashWish: boolean;
}

export interface GameObject {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin?: number;
  rotation?: number;
  flash?: number;
}

export interface GameSnapshot {
  game: GameId;
  field: FieldSize;
  players: GameActor[];
  ball: GameObject;
  score: Record<GameTeam, number>;
  elapsed: number;
  freeze: number;
  winner: GameTeam | null;
  revision: number;
  /** Cruzamento aguardando confirmação: só vira gol se a bola ficar dentro. */
  goalPending: { team: GameTeam; time: number } | null;
  /** Chave da bandeira (SVG em /games/flags/4x3) sorteada por time. */
  flags: Record<GameTeam, string>;
}

export interface BotCounts {
  blue: number;
  orange: number;
  difficulty?: BotDifficulty;
}

export interface FieldSize {
  w: number;
  h: number;
}

export const VIEW_WIDTH = 1400;
export const VIEW_HEIGHT = 760;
export const FIELD_WIDTH = 1200;
export const FIELD_HEIGHT = 560;
export const FULL_FIELD: FieldSize = { w: FIELD_WIDTH, h: FIELD_HEIGHT };
export const BALL_RADIUS = 8;
export const PLAYER_RADIUS = 16;
export const TARGET_SCORE = 5;

export const GOAL_DEPTH = 70;
export const GOAL_HALF = 85;
const FIELD_RESTITUTION = 0.72;
const NET_RESTITUTION = 0.16;
const MAX_BALL_SPEED = 700;
const MAX_PLAYER_SPEED = 95;
const SUBSTEPS = 4;
const GOAL_DWELL = 0.8;

const SKILL_BY_DIFFICULTY: Record<BotDifficulty, number> = { easy: 0.36, normal: 0.68, hard: 0.92 };

// Bandeiras em /public/games/flags/4x3 (SVG). Sorteio distinto por time.
const TEAM_FLAG_POOL = [
  "br", "de", "fr", "ar", "es", "it", "pt", "nl",
  "uy", "co", "mx", "us", "jp", "kr", "sn", "ma",
  "hr", "be", "ch", "se", "gb", "ca", "no", "dk",
];

/** Campo proporcional ao tamanho dos times: quanto menos gente, menor o mapa. */
export function fieldFor(totalPlayers: number): FieldSize {
  if (totalPlayers <= 2) return { w: 560, h: 320 };
  if (totalPlayers <= 4) return { w: 640, h: 360 };
  if (totalPlayers <= 6) return { w: 800, h: 450 };
  if (totalPlayers <= 8) return { w: 920, h: 520 };
  return { ...FULL_FIELD };
}

/** Plano da boca do gol: na borda do campo. */
export function goalMouth(hw: number): number {
  return hw;
}

interface Segment { x1: number; y1: number; x2: number; y2: number }

// Geometria física: a lateral tem abertura real para o gol; a bola rebate na
// rede e nas traves em vez de atravessar a borda.
function walls(hw: number, hh: number): Segment[] {
  const depth = GOAL_DEPTH;
  const goal = GOAL_HALF;
  const mouth = goalMouth(hw);
  return [
    { x1: -mouth - depth, y1: -hh, x2: mouth + depth, y2: -hh },
    { x1: -mouth - depth, y1: hh, x2: mouth + depth, y2: hh },
    { x1: -mouth, y1: -hh, x2: -mouth, y2: -goal },
    { x1: -mouth, y1: goal, x2: -mouth, y2: hh },
    { x1: mouth, y1: -hh, x2: mouth, y2: -goal },
    { x1: mouth, y1: goal, x2: mouth, y2: hh },
    { x1: -mouth - depth, y1: -goal, x2: -mouth - depth, y2: goal },
    { x1: -mouth - depth, y1: -goal, x2: -mouth, y2: -goal },
    { x1: -mouth - depth, y1: goal, x2: -mouth, y2: goal },
    { x1: mouth + depth, y1: -goal, x2: mouth + depth, y2: goal },
    { x1: mouth + depth, y1: -goal, x2: mouth, y2: -goal },
    { x1: mouth + depth, y1: goal, x2: mouth, y2: goal },
  ];
}

interface WallSet { bounds: Segment[]; nets: Segment[] }
const wallsCache = new Map<string, WallSet>();

function wallsFor(hw: number, hh: number): WallSet {
  const key = `${hw}x${hh}`;
  const cached = wallsCache.get(key);
  if (cached) return cached;
  const all = walls(hw, hh);
  const set = { bounds: all.slice(0, 6), nets: all.slice(6) };
  if (wallsCache.size >= 8) wallsCache.clear();
  wallsCache.set(key, set);
  return set;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function collideCircleSegment(circle: GameObject, radius: number, segment: Segment, restitution: number) {
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return;
  const relX = circle.x - segment.x1;
  const relY = circle.y - segment.y1;
  let t = (relX * dx + relY * dy) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const px = segment.x1 + dx * t;
  const py = segment.y1 + dy * t;
  const nx = circle.x - px;
  const ny = circle.y - py;
  const distSq = nx * nx + ny * ny;
  if (distSq >= radius * radius || distSq === 0) return;
  const distance = Math.sqrt(distSq);
  const inv = 1 / distance;
  const ux = nx * inv;
  const uy = ny * inv;
  circle.x = px + ux * radius;
  circle.y = py + uy * radius;
  const velocity = circle.vx * ux + circle.vy * uy;
  if (velocity < 0) {
    circle.vx -= (1 + restitution) * velocity * ux;
    circle.vy -= (1 + restitution) * velocity * uy;
  }
}

function collidePost(circle: GameObject, radius: number, x: number, y: number) {
  const dx = circle.x - x;
  const dy = circle.y - y;
  const min = radius + 7;
  const distSq = dx * dx + dy * dy;
  if (distSq >= min * min || distSq === 0) return;
  const distance = Math.sqrt(distSq);
  const nx = dx / distance;
  const ny = dy / distance;
  circle.x = x + nx * min;
  circle.y = y + ny * min;
  const velocity = circle.vx * nx + circle.vy * ny;
  if (velocity < 0) {
    circle.vx -= 1.85 * velocity * nx;
    circle.vy -= 1.85 * velocity * ny;
  }
}

function ballInsideNet(ball: GameObject, hw: number) {
  return Math.abs(ball.x) > goalMouth(hw) && Math.abs(ball.y) < GOAL_HALF;
}

// Tecido da rede: além do rebote fraco nas paredes da rede, o pano segura a
// bola com arrasto forte e mata o giro. Por isso ela morre no fundo em vez
// de voltar para o campo.
function applyNetDrag(ball: GameObject, hw: number, sub: number) {
  if (!ballInsideNet(ball, hw)) return;
  const drag = 5.5;
  const keep = Math.max(0, 1 - drag * sub);
  ball.vx *= keep;
  ball.vy *= keep;
  if (ball.spin) {
    ball.spin *= Math.max(0, 1 - 6 * sub);
    if (Math.abs(ball.spin) < 0.05) ball.spin = 0;
  }
}

function keepBallInBounds(ball: GameObject, hw: number, hh: number) {
  const restitution = FIELD_RESTITUTION;
  const netRestitution = NET_RESTITUTION;
  const mouth = goalMouth(hw);
  if (ball.y < -hh + BALL_RADIUS) {
    ball.y = -hh + BALL_RADIUS;
    ball.vy = Math.abs(ball.vy) * restitution;
  } else if (ball.y > hh - BALL_RADIUS) {
    ball.y = hh - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy) * restitution;
  }
  const goalClearance = GOAL_HALF - BALL_RADIUS;
  if (Math.abs(ball.y) >= goalClearance) {
    if (ball.x < -mouth + BALL_RADIUS) {
      ball.x = -mouth + BALL_RADIUS;
      ball.vx = Math.abs(ball.vx) * restitution;
    } else if (ball.x > mouth - BALL_RADIUS) {
      ball.x = mouth - BALL_RADIUS;
      ball.vx = -Math.abs(ball.vx) * restitution;
    }
  } else {
    // Fundo da rede. Quem não é o host só congela quando o snapshot do host
    // traz o gelo do gol (até ~80 ms depois), então sem este limite a bola
    // atravessaria o gol e sairia de campo nesse intervalo.
    const back = mouth + GOAL_DEPTH - BALL_RADIUS;
    if (ball.x > back) {
      ball.x = back;
      ball.vx = -Math.abs(ball.vx) * netRestitution;
      ball.vy *= 0.55;
      if (ball.spin) ball.spin *= 0.4;
    } else if (ball.x < -back) {
      ball.x = -back;
      ball.vx = Math.abs(ball.vx) * netRestitution;
      ball.vy *= 0.55;
      if (ball.spin) ball.spin *= 0.4;
    }
  }
}

function hashId(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

export const emptyInput: GameInput = {
  x: 0, y: 0, kickSeq: 0, dashSeq: 0,
  aimX: 0, aimY: 0, power: 0, spin: false, charging: false,
};

/** Sorteia uma bandeira distinta por time para a partida. */
export function pickTeamFlags(): Record<GameTeam, string> {
  const a = Math.floor(Math.random() * TEAM_FLAG_POOL.length);
  const b = (a + 1 + Math.floor(Math.random() * (TEAM_FLAG_POOL.length - 1))) % TEAM_FLAG_POOL.length;
  return { blue: TEAM_FLAG_POOL[a], orange: TEAM_FLAG_POOL[b] };
}


function attackDirection(team: GameTeam): number {
  return team === "blue" ? 1 : -1;
}

function positionFor(team: GameTeam, index: number, fw: number, fh: number) {
  const direction = team === "blue" ? -1 : 1;
  const sx = fw / FIELD_WIDTH;
  const sy = fh / FIELD_HEIGHT;
  const offsets = [-120, 120, 0, -220, 220];
  return { x: direction * (200 + (index % 2) * 95) * sx, y: offsets[index % offsets.length] * sy };
}

function actor(
  id: string,
  name: string,
  team: GameTeam,
  index: number,
  bot: boolean,
  fw: number,
  fh: number,
  skill = 0,
): GameActor {
  const position = positionFor(team, index, fw, fh);
  const hash = hashId(id);
  const facingX = team === "blue" ? 1 : -1;
  return {
    id, name, team, bot, ...position, vx: 0, vy: 0, cooldown: 0,
    knockX: 0, knockY: 0,
    facingX, facingY: 0, aimX: position.x + facingX * 180,
    aimY: position.y, charge: 0, curve: false,
    dashCooldown: 0, dashRemaining: 0, dashX: 0, dashY: 0, lastDashSeq: 0,
    stall: 0, flash: 0,
    think: 0,
    intentX: position.x,
    intentY: position.y,
    strikeIntent: 0,
    strikePower: 0,
    strikeAimX: position.x + facingX * 200,
    strikeAimY: position.y,
        skill,
    role: 0,
    lane: ((hash % 5) - 2) * 12,
    dashWish: false,
  };
}

export function createBotGame(bots: BotCounts, field?: FieldSize): GameSnapshot {
  const skill = SKILL_BY_DIFFICULTY[bots.difficulty ?? "normal"];
  const players = [actor("local", "VOCÊ", "blue", 0, false, FIELD_WIDTH, FIELD_HEIGHT)];
  for (let index = 0; index < clamp(bots.blue, 0, 4); index++) {
    players.push(actor(`bot-blue-${index}`, `BOT ${index + 1}`, "blue", index + 1, true, FIELD_WIDTH, FIELD_HEIGHT, skill));
  }
  for (let index = 0; index < clamp(bots.orange, 0, 5); index++) {
    players.push(actor(`bot-orange-${index}`, `BOT ${index + 1}`, "orange", index, true, FIELD_WIDTH, FIELD_HEIGHT, skill));
  }
  const sized = field ?? fieldFor(players.length);
  replacePositions(players, sized);
  return {
    game: "haxball",
    field: sized,
    goalPending: null,
    flags: pickTeamFlags(),
    players,
    ball: { x: 0, y: 0, vx: 0, vy: 0, rotation: 0 },
    score: { blue: 0, orange: 0 },
    elapsed: 0,
    freeze: 0,
    winner: null,
    revision: 0,
  };
}

export function createOnlineGame(roster: GameRoomPlayer[], field?: FieldSize): GameSnapshot {
  const sized = field ?? fieldFor(Math.max(roster.length, 1));
  const indexes: Record<GameTeam, number> = { blue: 0, orange: 0 };
  const players = roster.map((player) => actor(
    player.id,
    player.name,
    player.team,
    indexes[player.team]++,
    false,
    sized.w,
    sized.h,
  ));
  return {
    game: "haxball",
    field: sized,
    goalPending: null,
    flags: pickTeamFlags(),
    players,
    ball: { x: 0, y: 0, vx: 0, vy: 0, rotation: 0 },
    score: { blue: 0, orange: 0 },
    elapsed: 0,
    freeze: 0,
    winner: null,
    revision: 0,
  };
}

function replacePositions(players: GameActor[], field: FieldSize) {
  const indexes: Record<GameTeam, number> = { blue: 0, orange: 0 };
  for (const player of players) {
    const position = positionFor(player.team, indexes[player.team]++, field.w, field.h);
    player.x = position.x;
    player.y = position.y;
  }
}

export function updateOnlineRoster(state: GameSnapshot, roster: GameRoomPlayer[]) {
  const known = new Map(state.players.map((player) => [player.id, player]));
  const indexes: Record<GameTeam, number> = { blue: 0, orange: 0 };
  state.players = roster.map((player) => {
    const index = indexes[player.team]++;
    const existing = known.get(player.id);
    return existing && existing.team === player.team
      ? { ...existing, name: player.name }
      : actor(player.id, player.name, player.team, index, false, state.field.w, state.field.h);
  });
}

/** Volta todo mundo à formação de saída: bola no centro, times zerados. */
export function resetPositions(state: GameSnapshot) {
  state.goalPending = null;
  const indexes: Record<GameTeam, number> = { blue: 0, orange: 0 };
  state.players.forEach((player) => {
    const position = positionFor(player.team, indexes[player.team]++, state.field.w, state.field.h);
    player.x = position.x;
    player.y = position.y;
    player.vx = 0;
    player.vy = 0;
    player.cooldown = 0;
    player.knockX = 0;
    player.knockY = 0;
    player.charge = 0;
    player.dashCooldown = 0;
    player.dashRemaining = 0;
    player.stall = 0;
    player.flash = 0;
    player.intentX = position.x;
    player.intentY = position.y;
    player.strikeIntent = 0;
    player.strikePower = 0;
    player.dashWish = false;
    player.think = 0;
  });
  state.ball = { x: 0, y: 0, vx: 0, vy: 0, rotation: 0 };
}

function scoreGoal(state: GameSnapshot, team: GameTeam) {
  state.score[team] += 1;
  state.freeze = 1.5;
  if (state.score[team] >= TARGET_SCORE) state.winner = team;
}

function keepPlayerInBounds(player: GameActor, hw: number, hh: number) {
  const radius = PLAYER_RADIUS;
  const margin = 46;
  player.y = clamp(player.y, -hh - margin + radius, hh + margin - radius);
  player.x = clamp(player.x, -hw - margin + radius, hw + margin - radius);
  const nets = wallsFor(hw, hh).nets;
  for (let i = 0; i < nets.length; i++) collideCircleSegment(player, radius, nets[i], 0.25);
}

/**
 * Movimento comum a humanos e bots.
 *
 * O bot não recebe atalhos de velocidade: mesma aceleração e mesmo teto.
 * A diferença fica na decisão (reação, posicionamento e mira).
 */
function steer(player: GameActor, input: GameInput, dt: number, hw: number, hh: number, ball: GameObject) {
  const ix = input.x;
  const iy = input.y;
  const hasInput = ix !== 0 || iy !== 0;
  const length = hasInput ? Math.sqrt(ix * ix + iy * iy) : 1;
  player.dashCooldown = Math.max(0, player.dashCooldown - dt);

  if (hasInput) {
    player.facingX = ix / length;
    player.facingY = iy / length;
  }

  if (input.charging) {
    player.aimX = input.aimX;
    player.aimY = input.aimY;
    player.charge = clamp(input.power, 0, 1);
    player.curve = input.spin;
  } else {
    player.charge = 0;
    player.curve = false;
  }

  // Dash usa a direção do movimento; parado, segue a direção do corpo.
  if (input.dashSeq > player.lastDashSeq) {
    player.lastDashSeq = input.dashSeq;
    let dx = ix;
    let dy = iy;
    let runLength = hasInput ? length : 0;
    if (!hasInput) {
      dx = player.facingX;
      dy = player.facingY;
      runLength = Math.sqrt(player.facingX * player.facingX + player.facingY * player.facingY);
    }
    if (player.dashCooldown === 0 && runLength > 0.1) {
      player.dashCooldown = 1.2;
      player.dashRemaining = 0.13;
      player.dashX = dx / runLength;
      player.dashY = dy / runLength;
    }
  }

  const dashing = player.dashRemaining > 0;
  // Conduzindo a bola (perto do corpo), o jogador perde ritmo: teto menor.
  const dribbling = Math.hypot(ball.x - player.x, ball.y - player.y) < PLAYER_RADIUS + BALL_RADIUS + 14;
  const max = dashing ? 300 : dribbling ? MAX_PLAYER_SPEED * 0.78 : MAX_PLAYER_SPEED;

  if (dashing) {
    player.vx = player.dashX * max;
    player.vy = player.dashY * max;
    player.dashRemaining = Math.max(0, player.dashRemaining - dt);
  } else {
    const reversing = ix * player.vx + iy * player.vy < -1;
    const acceleration = reversing ? 1200 : 900;
    player.vx += (ix / length) * acceleration * dt;
    player.vy += (iy / length) * acceleration * dt;
    if (!hasInput) {
      const drag = Math.max(0, 1 - 12 * dt);
      player.vx *= drag;
      player.vy *= drag;
    }
  }
  const speedSq = player.vx * player.vx + player.vy * player.vy;
  if (speedSq > max * max) {
    const scale = max / Math.sqrt(speedSq);
    player.vx *= scale;
    player.vy *= scale;
  }
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  // Knockback da bola: desloca o jogador e decai sem furar o teto de velocidade.
  player.x += player.knockX * dt;
  player.y += player.knockY * dt;
  const knockDecay = Math.exp(-5 * dt);
  player.knockX *= knockDecay;
  player.knockY *= knockDecay;
  keepPlayerInBounds(player, hw, hh);
  player.cooldown = Math.max(0, player.cooldown - dt);
}



// ---------------------------------------------------------------------------
// Inteligência dos bots
// ---------------------------------------------------------------------------

interface ForecastSample {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/**
 * Prévia da bola por até 1,6 s, sem colisões com jogadores.
 *
 * A previsão é montada uma vez por tick e compartilhada por todos os bots:
 * é o que permite interceptar a trajetória em vez de correr atrás do objeto.
 * O passo imita arrasto, paredes, rede e tabelas do passo real.
 */
class BallForecast {
  readonly samples: ForecastSample[] = [];

  constructor(state: GameSnapshot) {
    const hw = state.field.w / 2;
    const hh = state.field.h / 2;
    const mouth = goalMouth(hw);
    const friction = 0.6;
    const fieldRest = FIELD_RESTITUTION;
    const netRest = NET_RESTITUTION;
    const goalHalf = GOAL_HALF;
    const ball = { ...state.ball };
    const step = 1 / 60;
    const frames = 96;
    this.samples.push({ t: 0, x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy });
    for (let frame = 1; frame <= frames; frame++) {
      const keep = Math.max(0, 1 - friction * step);
      ball.vx *= keep;
      ball.vy *= keep;
      ball.x += ball.vx * step;
      ball.y += ball.vy * step;
      if (ball.y < -hh + BALL_RADIUS) {
        ball.y = -hh + BALL_RADIUS;
        ball.vy = Math.abs(ball.vy) * fieldRest;
      } else if (ball.y > hh - BALL_RADIUS) {
        ball.y = hh - BALL_RADIUS;
        ball.vy = -Math.abs(ball.vy) * fieldRest;
      }
      if (Math.abs(ball.y) < goalHalf - BALL_RADIUS) {
        const back = mouth + GOAL_DEPTH - BALL_RADIUS;
        if (ball.x > back) {
          ball.x = back;
          ball.vx = -Math.abs(ball.vx) * netRest;
          ball.vy *= 0.55;
        } else if (ball.x < -back) {
          ball.x = -back;
          ball.vx = Math.abs(ball.vx) * netRest;
          ball.vy *= 0.55;
        } else if (Math.abs(ball.x) > mouth && !ballInsideNet(ball, hw)) {
          ball.x = Math.sign(ball.x) * mouth;
          ball.vx = -ball.vx * fieldRest;
        }
      } else if (ball.x < -mouth + BALL_RADIUS) {
        ball.x = -mouth + BALL_RADIUS;
        ball.vx = Math.abs(ball.vx) * fieldRest;
      } else if (ball.x > mouth - BALL_RADIUS) {
        ball.x = mouth - BALL_RADIUS;
        ball.vx = -Math.abs(ball.vx) * fieldRest;
      }
      if (frame % 2 === 0) {
        this.samples.push({ t: frame * step, x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy });
      }
    }
  }

  at(time: number): ForecastSample {
    const samples = this.samples;
    if (time <= 0) return samples[0];
    const last = samples[samples.length - 1];
    if (time >= last.t) return last;
    let lo = 0;
    let hi = samples.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid].t <= time) lo = mid;
      else hi = mid;
    }
    const a = samples[lo];
    const b = samples[hi];
    const span = b.t - a.t || 1;
    const k = (time - a.t) / span;
    return {
      t: time,
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      vx: a.vx + (b.vx - a.vx) * k,
      vy: a.vy + (b.vy - a.vy) * k,
    };
  }
}

interface TeamPlan {
  keeperId: string | null;
  chaserId: string | null;
  roles: Map<string, number>;
}

interface BotView {
  state: GameSnapshot;
  hw: number;
  hh: number;
  mouth: number;
  forecast: BallForecast;
  plans: Partial<Record<GameTeam, TeamPlan>>;
}

function buildBotView(state: GameSnapshot): BotView {
  return {
    state,
    hw: state.field.w / 2,
    hh: state.field.h / 2,
    mouth: goalMouth(state.field.w / 2),
    forecast: new BallForecast(state),
    plans: {},
  };
}

function distanceToBall(player: GameActor, state: GameSnapshot) {
  const dx = state.ball.x - player.x;
  const dy = state.ball.y - player.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function teamPlan(view: BotView, team: GameTeam): TeamPlan {
  const cached = view.plans[team];
  if (cached) return cached;
  const members = view.state.players.filter((player) => player.team === team);
  const roles = new Map<string, number>();
  const keeper = members.length >= 3 ? members[members.length - 1] : null;
  if (keeper) roles.set(keeper.id, 3);
  const field = members.filter((player) => player.id !== keeper?.id);
  // Prioriza o humano: se ele está perto da bola, os bots abrem espaço.
  let chaser: GameActor | null = null;
  let best = Infinity;
  for (const player of field) {
    const distance = distanceToBall(player, view.state);
    const bias = player.bot ? 0 : -55;
    if (distance + bias < best) {
      best = distance + bias;
      chaser = player;
    }
  }
  const chaserId = chaser && chaser.bot ? chaser.id : null;
  if (chaserId) roles.set(chaserId, 0);
  const rest = field.filter((player) => player.id !== chaserId);
  if (rest[0]) roles.set(rest[0].id, 1);
  for (let i = 1; i < rest.length; i++) roles.set(rest[i].id, 2);
  const plan = { keeperId: keeper?.id ?? null, chaserId, roles };
  view.plans[team] = plan;
  return plan;
}

function playerRole(view: BotView, player: GameActor): number {
  const plan = teamPlan(view, player.team);
  if (plan.keeperId === player.id) return 3;
  if (plan.chaserId === player.id) return 0;
  return plan.roles.get(player.id) ?? 2;
}

function interceptPoint(view: BotView, player: GameActor) {
  const speed = MAX_PLAYER_SPEED;
  const samples = view.forecast.samples;
  for (let i = 2; i < samples.length; i++) {
    const sample = samples[i];
    const distance = Math.hypot(sample.x - player.x, sample.y - player.y);
    // Um pouco de folga: o perseguidor corta a linha, não corre atrás.
    if (distance / speed <= sample.t + 0.16) return sample;
  }
  return samples[samples.length - 1];
}

function aimNoise(player: GameActor, state: GameSnapshot, salt = 0) {
  return Math.sin(state.elapsed * 2.9 + (hashId(player.id) % 97) * 0.13 + salt);
}

function withAimError(player: GameActor, state: GameSnapshot, x: number, y: number) {
  const spread = (1 - clamp(player.skill || 0.68, 0, 1)) * 52;
  return {
    x: x + aimNoise(player, state, 1) * spread * 0.25,
    y: y + aimNoise(player, state, 2) * spread,
  };
}

// Controle proporcional com frenagem pela velocidade atual: mira o alvo sem
// oscilar em cima dele.
function driveTo(player: GameActor, tx: number, ty: number, gain = 62, dead = 5): GameInput {
  const dx = tx - player.x - player.vx * 0.085;
  const dy = ty - player.y - player.vy * 0.085;
  return {
    ...emptyInput,
    x: Math.abs(dx) < dead ? 0 : clamp(dx / gain, -1, 1),
    y: Math.abs(dy) < dead ? 0 : clamp(dy / gain, -1, 1),
  };
}

function separateFromTeammates(player: GameActor, view: BotView, x: number, y: number) {
  let tx = x;
  let ty = y;
  for (const mate of view.state.players) {
    if (mate.id === player.id || mate.team !== player.team) continue;
    const dx = tx - mate.x;
    const dy = ty - mate.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0.01 && distance < 78) {
      tx = mate.x + (dx / distance) * 78;
      ty = mate.y + (dy / distance) * 78;
    }
  }
  return { x: tx, y: ty };
}

/** Força de chute estável e variada: nunca a potência máxima no automático. */
export function botShotPower(player: GameActor, state: GameSnapshot) {
  const hw = state.field.w / 2;
  const distance = Math.abs((player.team === "blue" ? hw : -hw) - state.ball.x);
  const variation = (Math.sin(state.elapsed * 3.7 + player.y * 0.02 + (hashId(player.id) % 31)) + 1) / 2;
  return clamp(0.3 + 0.22 * (distance / state.field.w) + 0.22 * variation, 0.3, 0.74);
}

/**
 * Direção permitida do chute: só encostado na bola, e o cursor é limitado
 * a um cone de 45° em volta da zona de contato (jogador → bola).
 */
export function resolveKickDirection(
  player: Pick<GameActor, "x" | "y">,
  ball: Pick<GameObject, "x" | "y">,
  aimX: number,
  aimY: number,
) {
  const toBallX = ball.x - player.x;
  const toBallY = ball.y - player.y;
  const ballDistanceSq = toBallX * toBallX + toBallY * toBallY;
  const dx = aimX - player.x;
  const dy = aimY - player.y;
  const aimDistanceSq = dx * dx + dy * dy;
  if (ballDistanceSq < 1 || aimDistanceSq < 1) return null;
  const ballAngle = Math.atan2(toBallY, toBallX);
  const aimAngle = Math.atan2(dy, dx);
  const difference = Math.atan2(Math.sin(aimAngle - ballAngle), Math.cos(aimAngle - ballAngle));
  if (Math.abs(difference) >= Math.PI / 2) return null;
  const angle = ballAngle + clamp(difference, -Math.PI / 4, Math.PI / 4);
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function kickReach() {
  // Contato físico (com 2px de tolerância para o passo de simulação):
  // sem encostar na bola, não há chute.
  return PLAYER_RADIUS + BALL_RADIUS + 2;
}

function kick(state: GameSnapshot, player: GameActor, input: GameInput) {
  if (player.cooldown > 0 || state.freeze > 0) return;
  const ball = state.ball;
  const dx = ball.x - player.x;
  const dy = ball.y - player.y;
  const reach = kickReach();
  if (dx * dx + dy * dy > reach * reach) return;
  const direction = resolveKickDirection(player, ball, input.aimX, input.aimY);
  if (!direction) return;
  // Ponto de contato: toque de frente (alinhado ao corpo) sai cheio;
  // toque de lado sai mais fraco — a zona de contato manda na força.
  const contactLen = Math.hypot(dx, dy) || 1;
  const align = (dx / contactLen) * player.facingX + (dy / contactLen) * player.facingY;
  const contactQuality = 0.55 + 0.45 * Math.max(0, align);
  const speed = 360 * (0.35 + 0.65 * clamp(input.power, 0, 1)) * contactQuality;
  ball.vx = direction.x * speed + player.vx * 0.35;
  ball.vy = direction.y * speed + player.vy * 0.35;
  ball.spin = 0;
  player.cooldown = 0.45;
  // Chute na força máxima acende um clarão forte (dispara arco/partículas).
  player.flash = input.power >= 0.99 ? 0.5 : 0.18;
  ball.flash = 0.18;
}



function timeToOwnGoal(view: BotView, team: GameTeam) {
  const dir = attackDirection(team);
  const goalX = -dir * view.mouth;
  for (const sample of view.forecast.samples) {
    if (dir > 0 ? sample.x <= goalX + BALL_RADIUS : sample.x >= goalX - BALL_RADIUS) return sample.t;
  }
  return Infinity;
}

/** Canto do gol adversário mais longe do goleiro/defensores. */
function shotAim(player: GameActor, view: BotView, dir: number, theirGoalX: number) {
  const goalHalf = GOAL_HALF;
  let top = 0;
  let bottom = 0;
  for (const foe of view.state.players) {
    if (foe.team === player.team) continue;
    if (Math.abs(foe.x - theirGoalX) > 300) continue;
    if (foe.y >= 0) top += 1;
    else bottom += 1;
  }
  const side = top >= bottom ? -1 : 1;
  const aim = withAimError(player, view.state, theirGoalX + dir * 8, side * (goalHalf - 15));
  if (resolveKickDirection(player, view.state.ball, aim.x, aim.y)) return aim;
  const center = { x: theirGoalX, y: player.lane * 0.3 };
  return resolveKickDirection(player, view.state.ball, center.x, center.y) ? center : null;
}

interface PassOption { mate: GameActor; aimX: number; aimY: number; distance: number }

/** Melhor passe à frente, com corredor livre e sem adversário colado. */
function findPassOption(player: GameActor, view: BotView, dir: number): PassOption | null {
  let best: PassOption | null = null;
  let bestScore = -Infinity;
  for (const mate of view.state.players) {
    if (mate.team !== player.team || mate.id === player.id) continue;
    const ahead = (mate.x - player.x) * dir;
    const distance = Math.hypot(mate.x - player.x, mate.y - player.y);
    if (ahead < 70 || distance < 90 || distance > 520) continue;
    const aimX = mate.x + mate.vx * 0.18;
    const aimY = mate.y + mate.vy * 0.18;
    if (!resolveKickDirection(player, view.state.ball, aimX, aimY)) continue;
    // Corredor: nenhum adversário em cima da linha de passe.
    const lineX = aimX - player.x;
    const lineY = aimY - player.y;
    const lineLenSq = lineX * lineX + lineY * lineY || 1;
    let blocked = false;
    for (const foe of view.state.players) {
      if (foe.team === player.team) continue;
      const t = clamp(((foe.x - player.x) * lineX + (foe.y - player.y) * lineY) / lineLenSq, 0, 1);
      const px = player.x + lineX * t;
      const py = player.y + lineY * t;
      if (Math.hypot(foe.x - px, foe.y - py) < 48) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const score = ahead * 0.012 - distance * 0.004;
    if (score > bestScore) {
      bestScore = score;
      best = { mate, aimX, aimY, distance };
    }
  }
  return best;
}

function powerForPass(option: PassOption) {
  return clamp(0.38 + (option.distance / 620) * 0.35, 0.38, 0.72);
}


function updateHaxballPlan(player: GameActor, view: BotView) {
  const state = view.state;
  const dir = attackDirection(player.team);
  const hw = view.hw;
  const hh = view.hh;
  const ownGoalX = -dir * hw;
  const theirGoalX = dir * hw;
  const goalHalf = GOAL_HALF;
  const ball = state.ball;
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  const incoming = ball.vx * dir < -80;
  const role = playerRole(view, player);
  player.role = role;
  player.strikeIntent = 0;
  player.dashWish = false;

  let targetX = player.x;
  let targetY = player.y;

  if (role === 3) {
    // Goleiro: vive na linha, espelha a bola e antecipa o chute.
    const lineX = ownGoalX + dir * 32;
    const goalTime = timeToOwnGoal(view, player.team);
    const shotComing = incoming && ballSpeed > 110 && goalTime < 0.9;
    const predicted = shotComing ? view.forecast.at(clamp(goalTime, 0.08, 0.65)) : null;
    targetX = lineX;
    targetY = clamp((predicted ? predicted.y : ball.y * 0.42) + player.lane * 0.28, -goalHalf + 16, goalHalf - 16);
    if (ballSpeed > 320 && Math.abs(ball.y) < goalHalf + 40) {
      player.dashWish = Math.abs(targetY - player.y) > 120 && player.skill > 0.5;
    }
  } else if (role === 0) {
    // Perseguidor: corta a linha de passe e ataca por trás da bola.
    const intercept = interceptPoint(view, player);
    const behind = 28 + clamp(ballSpeed * 0.02, 0, 18);
    targetX = ball.x - dir * behind;
    targetY = ball.y + player.lane * 0.4;
    if (incoming && ballSpeed > 130) {
      targetX = intercept.x - dir * 12;
      targetY = intercept.y;
    }
    if (ballSpeed > 60) {
      targetX = clamp(targetX, -hw - 24, hw + 24);
      targetY = clamp(targetY, -hh - 24, hh + 24);
    }
    if (player.stall > 1.1) {
      const angle = state.elapsed * 3.1 + (hashId(player.id) % 11);
      targetX = ball.x + Math.cos(angle) * 32;
      targetY = ball.y + Math.sin(angle) * 32;
    }
    const need = Math.hypot(targetX - player.x, targetY - player.y);
    player.dashWish = need > 150 && player.skill > 0.42 && ballSpeed < 420;
  } else if (role === 1) {
    // Apoio: oferece linha de passe à frente, longe do perseguidor.
    const side = player.lane >= 0 ? 1 : -1;
    const push = ball.x * dir > -hw * 0.1 ? 168 : 118;
    const spot = separateFromTeammates(player, view, clamp(ball.x + dir * push, -hw + 36, hw - 36), clamp(ball.y + side * 74 + player.lane * 1.4, -hh + 36, hh - 36));
    targetX = spot.x;
    targetY = spot.y;
    const need = Math.hypot(targetX - player.x, targetY - player.y);
    player.dashWish = need > 220 && player.skill > 0.72;
  } else {
    // Cobertura: marca o adversário mais perigoso do lado do próprio gol.
    let mark: GameActor | null = null;
    let markDistance = Infinity;
    for (const foe of state.players) {
      if (foe.team === player.team) continue;
      const onOwnSide = foe.x * dir < hw * 0.15;
      const distance = Math.hypot(foe.x - ball.x, foe.y - ball.y);
      if (onOwnSide && distance < markDistance) {
        markDistance = distance;
        mark = foe;
      }
    }
    if (mark) {
      const gx = ownGoalX - mark.x;
      const gy = -mark.y;
      const gl = Math.hypot(gx, gy) || 1;
      targetX = mark.x + (gx / gl) * 58;
      targetY = mark.y + (gy / gl) * 58;
    } else {
      targetX = ownGoalX + dir * clamp(Math.abs(ball.x - ownGoalX) * 0.5, 90, hw - 60);
      targetY = ball.y * 0.55 + player.lane * 2;
    }
    const spot = separateFromTeammates(player, view, targetX, targetY);
    targetX = clamp(spot.x, -hw + 28, hw - 28);
    targetY = clamp(spot.y, -hh + 28, hh - 28);
  }

  player.intentX = targetX;
  player.intentY = targetY;

  // Só o perseguidor e o goleiro finalizam; apoio e cobertura mantêm posição.
  if (role !== 0 && role !== 3) return;
  const distance = Math.hypot(ball.x - player.x, ball.y - player.y);
  if (distance > kickReach() + 34) return;

  // Passe curto sob pressão: procura um companheiro à frente com corredor.
  let nearestFoe = Infinity;
  for (const foe of state.players) {
    if (foe.team === player.team) continue;
    nearestFoe = Math.min(nearestFoe, Math.hypot(foe.x - player.x, foe.y - player.y));
  }
  const mate = findPassOption(player, view, dir);
  if (mate && nearestFoe < 92 && role === 0) {
    player.strikeIntent = 2;
    player.strikePower = powerForPass(mate);
    player.strikeAimX = mate.aimX;
    player.strikeAimY = mate.aimY;
    return;
  }

  const aim = shotAim(player, view, dir, theirGoalX);
  if (aim) {
    player.strikeIntent = 1;
    player.strikePower = role === 3 ? 0.74 : botShotPower(player, state);
    player.strikeAimX = aim.x;
    player.strikeAimY = aim.y;
    return;
  }

  // Sem ângulo de gol, afasta do próprio gol pelo lado do campo.
  if (ball.x * dir < -hw * 0.1 || role === 3) {
    const clearX = player.x + dir * 420;
    const clearY = (ball.y >= 0 ? 1 : -1) * (hh - 56);
    if (resolveKickDirection(player, ball, clearX, clearY)) {
      player.strikeIntent = 3;
      player.strikePower = 0.72;
      player.strikeAimX = clearX;
      player.strikeAimY = clearY;
    }
  }
}

function reactionTime(player: GameActor) {
  const skill = clamp(player.skill || 0.68, 0, 1);
  const base = 0.19 - 0.13 * skill;
  return clamp(base + (1 - skill) * 0.06 + (player.role === 3 ? 0.02 : 0), 0.055, 0.28);
}

function updateBotPlan(player: GameActor, view: BotView) {
  updateHaxballPlan(player, view);
  player.think = reactionTime(player);
}

/** Traduz o plano em input: mira, potência, dash e direção de navegação. */
function botInput(player: GameActor, view: BotView): GameInput {
  const move = driveTo(player, player.intentX, player.intentY, player.role === 0 ? 58 : 66, 5);
  if (player.dashWish && player.dashCooldown === 0) {
    move.dashSeq = player.lastDashSeq + 1;
    player.dashWish = false;
  }
  if (player.strikeIntent > 0) {
    move.charging = true;
    move.power = player.strikePower;
    move.aimX = player.strikeAimX;
    move.aimY = player.strikeAimY;
  } else {
    move.aimX = view.state.ball.x;
    move.aimY = view.state.ball.y;
  }
  return move;
}

function collideCircles(
  a: GameObject,
  b: GameObject,
  radiusA: number,
  radiusB: number,
  massA: number,
  massB: number,
  restitution: number,
  ballBoostAmount = 0,
  shove = 0,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minimum = radiusA + radiusB;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minimum * minimum) return;
  const distance = Math.sqrt(distSq);
  const nx = distance > 0.001 ? dx / distance : 1;
  const ny = distance > 0.001 ? dy / distance : 0;
  const overlap = minimum - distance;
  const total = massA + massB;
  const shareA = massB / total;
  const shareB = massA / total;
  a.x -= nx * overlap * shareA;
  a.y -= ny * overlap * shareA;
  b.x += nx * overlap * shareB;
  b.y += ny * overlap * shareB;
  const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (relative >= 0) return;
  const impulse = -(1 + restitution) * relative / (1 / massA + 1 / massB);
  a.vx -= impulse / massA * nx;
  a.vy -= impulse / massA * ny;
  b.vx += impulse / massB * nx;
  b.vy += impulse / massB * ny;
  if (ballBoostAmount) {
    b.vx += a.vx * ballBoostAmount;
    b.vy += a.vy * ballBoostAmount;
  }
  // Empurrão de corpo: bola rápida empurra o jogador para trás na normal.
  if (shove) {
    const approach = -relative;
    if (approach > 0) {
      a.vx -= nx * approach * shove;
      a.vy -= ny * approach * shove;
    }
  }
}

export interface StepOptions {
  /**
   * `false` para o cliente convidado: placar, gelo e vencedor são escritos
   * apenas pelo host, então a simulação local assiste ao gol pelo snapshot em
   * vez de marcá-lo sozinha (evita gol fantasma quando as duas simulações
   * divergem na linha de gol).
   */
  authoritative?: boolean;
  /**
   * Gol adiado para o replay: o motor avisa via `onGoal` quando a bola cruza
   * a linha inteira, mas não marca nem gela. Quem chama aplica o placar com
   * `applyGoal()` depois do replay.
   */
  deferGoal?: boolean;
  onGoal?: (team: GameTeam) => void;
  /** Avisa no instante em que a bola cruza a linha (antes da espera). */
  onCross?: (team: GameTeam) => void;
}

/** Aplica um gol adiado (`deferGoal`): placar + gelo que termina no reset. */
export function applyGoal(state: GameSnapshot, team: GameTeam) {
  if (state.winner || state.freeze > 0) return;
  scoreGoal(state, team);
}



export function stepGame(
  state: GameSnapshot,
  inputs: Record<string, GameInput>,
  lastKicks: Record<string, number>,
  dt: number,
  options: StepOptions = {},
) {
  const authoritative = options.authoritative !== false;
  if (state.winner) return;
  const delta = clamp(dt, 0, 0.05);
  if (state.freeze > 0) {
    state.freeze -= delta;
    if (state.freeze <= 0) resetPositions(state);
    return;
  }
  state.elapsed += delta;
  for (const actor of state.players) actor.flash = Math.max(0, actor.flash - delta);
  if (typeof state.ball.flash === "number") state.ball.flash = Math.max(0, state.ball.flash - delta);

  const hw = state.field.w / 2;
  const mouth = goalMouth(hw);
  const goalHalf = GOAL_HALF;
  const goalThreshold = mouth + BALL_RADIUS;
  const goalOpen = Math.abs(state.ball.y) < goalHalf - BALL_RADIUS;

  // Gol com espera: a bola precisa ficar inteira além da boca pela espera.
  // Se sair de volta antes disso, segue o jogo sem placar e sem parar.
  if (state.goalPending) {
    const pending = state.goalPending;
    const beyond = pending.team === "orange" ? state.ball.x < -goalThreshold : state.ball.x > goalThreshold;
    if (!beyond || !goalOpen) {
      state.goalPending = null;
    } else {
      pending.time += delta;
      if (pending.time >= GOAL_DWELL) {
        state.goalPending = null;
        if (authoritative) {
          if (options.deferGoal) options.onGoal?.(pending.team);
          else scoreGoal(state, pending.team);
        }
      }
    }
  }

  // A prévia da bola é compartilhada por todos os bots no mesmo tick.
  const view = state.players.some((player) => player.bot) ? buildBotView(state) : null;
  const tickInputs: Record<string, GameInput> = {};
  for (let i = 0; i < state.players.length; i++) {
    const player = state.players[i];
    if (player.bot && view) {
      // Anti-trava: bola lenta + bot parado por perto acumula stall e a IA
      // passa a orbitar a bola até achar ângulo de chute ou empurrão.
      const bdx = state.ball.x - player.x;
      const bdy = state.ball.y - player.y;
      const ballSpeed = Math.sqrt(state.ball.vx * state.ball.vx + state.ball.vy * state.ball.vy);
      const botSpeed = Math.sqrt(player.vx * player.vx + player.vy * player.vy);
      const near = 130;
      if (ballSpeed < 30 && botSpeed < 25 && bdx * bdx + bdy * bdy < near * near) player.stall += delta;
      else player.stall = 0;
      player.think -= delta;
      if (player.think <= 0) updateBotPlan(player, view);
      tickInputs[player.id] = botInput(player, view);
    } else {
      tickInputs[player.id] = inputs[player.id] ?? emptyInput;
    }
  }

  simulateStep(state, tickInputs, lastKicks, delta, options, authoritative);
  state.revision += 1;
}


function simulateStep(
  state: GameSnapshot,
  inputs: Record<string, GameInput>,
  lastKicks: Record<string, number>,
  delta: number,
  options: StepOptions,
  authoritative: boolean,
) {
  const hw = state.field.w / 2;
  const hh = state.field.h / 2;
  const mouth = goalMouth(hw);
  const { bounds, nets } = wallsFor(hw, hh);
  const fieldRest = FIELD_RESTITUTION;
  const netRest = NET_RESTITUTION;
  const goalHalf = GOAL_HALF;
  const friction = 0.6;
  const stopSq = 64;
  const max = MAX_BALL_SPEED;
  const playerRadius = PLAYER_RADIUS;
  const playerMass = 3;
  const reach = kickReach();
  const goalThreshold = mouth + BALL_RADIUS;

  for (let step = 0; step < SUBSTEPS; step++) {
    const sub = delta / SUBSTEPS;

    for (let i = 0; i < state.players.length; i++) {
      const player = state.players[i];
      const input = inputs[player.id] ?? emptyInput;
      steer(player, input, sub, hw, hh, state.ball);
      if (player.bot) {
        const nearSq = (state.ball.x - player.x) * (state.ball.x - player.x) + (state.ball.y - player.y) * (state.ball.y - player.y);
        if (player.strikeIntent > 0 && nearSq < reach * reach) {
          kick(state, player, input);
          player.strikeIntent = 0;
        }
      } else if (input.kickSeq > (lastKicks[player.id] ?? 0)) {
        lastKicks[player.id] = input.kickSeq;
        kick(state, player, input);
      }
    }

    const ball = state.ball;
    const dragKeep = Math.max(0, 1 - friction * sub);
    ball.vx *= dragKeep;
    ball.vy *= dragKeep;
    if (ball.spin) {
      const speedSq = ball.vx * ball.vx + ball.vy * ball.vy;
      if (speedSq > 400) {
        const speed = Math.sqrt(speedSq);
        const curve = (ball.spin * 42 * sub) / speed;
        ball.vx += -ball.vy * curve;
        ball.vy += ball.vx * curve;
      }
      ball.spin *= Math.max(0, 1 - 1.1 * sub);
      if (Math.abs(ball.spin) < 0.05) ball.spin = 0;
    }
    applyNetDrag(ball, hw, sub);
    if (ball.vx * ball.vx + ball.vy * ball.vy < stopSq) {
      ball.vx = 0;
      ball.vy = 0;
    }
    ball.x += ball.vx * sub;
    ball.y += ball.vy * sub;
    ball.rotation = (ball.rotation ?? 0) + ((ball.vx * 0.25 + ball.vy * 0.2) / BALL_RADIUS + (ball.spin ?? 0) * 1.5) * sub;

    // Contorno com rebote vivo, rede com rebote morto (tecido).
    for (let i = 0; i < bounds.length; i++) collideCircleSegment(ball, BALL_RADIUS, bounds[i], fieldRest);
    for (let i = 0; i < nets.length; i++) collideCircleSegment(ball, BALL_RADIUS, nets[i], netRest);
    keepBallInBounds(ball, hw, hh);

    for (const x of [-mouth, mouth]) {
      collidePost(ball, BALL_RADIUS, x, -goalHalf);
      collidePost(ball, BALL_RADIUS, x, goalHalf);
    }

    // Corpo a corpo entre jogadores.
    for (let first = 0; first < state.players.length; first++) {
      for (let second = first + 1; second < state.players.length; second++) {
        collideCircles(state.players[first], state.players[second], playerRadius, playerRadius, playerMass, playerMass, 0.4);
      }
    }

    for (let i = 0; i < state.players.length; i++) {
      const player = state.players[i];
      // Toque proporcional à chegada: encostar devagar quase não desloca a
      // bola; chegar rápido transfere de verdade.
      const cdx = ball.x - player.x;
      const cdy = ball.y - player.y;
      const cdist = Math.sqrt(cdx * cdx + cdy * cdy);
      const cnx = cdist > 0.001 ? cdx / cdist : 1;
      const cny = cdist > 0.001 ? cdy / cdist : 0;
      const approach = -((ball.vx - player.vx) * cnx + (ball.vy - player.vy) * cny);
      const touch = clamp((approach - 60) / 400, 0, 1);
      collideCircles(player, ball, playerRadius, BALL_RADIUS, playerMass, 1,
        0.35 + 0.27 * touch, 0.22 * touch, 0.3 * touch);
      if (cdist < playerRadius + BALL_RADIUS) {
        // Fricção tangencial: a bola acompanha o jogador em vez de deslizar
        // de lado no contato (o jogador também é arrastado de volta).
        const tx = -cny;
        const ty = cnx;
        const relT = (ball.vx - player.vx) * tx + (ball.vy - player.vy) * ty;
        const grip = 0.5;
        ball.vx -= tx * relT * grip;
        ball.vy -= ty * relT * grip;
        player.vx += tx * relT * grip * 0.3;
        player.vy += ty * relT * grip * 0.3;
        // Knockback: a bola empurra o jogador contra a chegada, com teto
        // para não acumular sem limite em contatos repetidos.
        if (approach > 0) {
          player.knockX -= cnx * approach * 0.22;
          player.knockY -= cny * approach * 0.22;
          const knockSpeed = Math.hypot(player.knockX, player.knockY);
          if (knockSpeed > 380) {
            player.knockX *= 380 / knockSpeed;
            player.knockY *= 380 / knockSpeed;
          }
        }
      }
      keepPlayerInBounds(player, hw, hh);
    }

    for (let i = 0; i < bounds.length; i++) collideCircleSegment(ball, BALL_RADIUS, bounds[i], fieldRest);
    for (let i = 0; i < nets.length; i++) collideCircleSegment(ball, BALL_RADIUS, nets[i], netRest);
    keepBallInBounds(ball, hw, hh);

    const ballSpeedSq = ball.vx * ball.vx + ball.vy * ball.vy;
    if (ballSpeedSq > max * max) {
      const scale = max / Math.sqrt(ballSpeedSq);
      ball.vx *= scale;
      ball.vy *= scale;
    }

    // Cruzamento integral avisa e abre a espera; o placar sai depois, no
    // topo do passo, se a bola continuar dentro. Sem parar o jogo na hora.
    const crossedLeft = ball.x < -goalThreshold && Math.abs(ball.y) < goalHalf - BALL_RADIUS;
    const crossedRight = ball.x > goalThreshold && Math.abs(ball.y) < goalHalf - BALL_RADIUS;
    const crossed = crossedLeft ? "orange" as const : crossedRight ? "blue" as const : null;
    if (crossed) {
      if (authoritative && !state.goalPending) {
        state.goalPending = { team: crossed, time: 0 };
        options.onCross?.(crossed);
      }
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// Reconciliação online
// ---------------------------------------------------------------------------

const CORRECTION_TAU = 0.15;
const LOCAL_CORRECTION_TAU = 0.35;
const LOCAL_DEADZONE = 16;
const SNAP_DISTANCE = 80;

/**
 * Reconcilia a simulação local de um convidado com o snapshot autoritativo.
 *
 * O convidado roda a mesma física a 60 fps, mas com `dt` próprio e inputs
 * remotos que chegam em intervalos de rede. Em vez de trocar o estado inteiro
 * a cada snapshot (o que faria o jogo "pular" na taxa de rede), posições e
 * velocidades convergem exponencialmente. Divergências grandes (gol, reset)
 * aplicam snap instantâneo; o pawn local usa uma correção mais leve para não
 * sentir "elástico" no controle.
 */
export function reconcileAuthoritativeState(
  local: GameSnapshot,
  target: GameSnapshot | null,
  localPlayerId: string | null,
  dt: number,
) {
  if (!target || local === target || !(dt > 0)) return;

  // Reiniciar a partida faz o relógio do host voltar a zero; nesse caso o alvo
  // manda, senão a partida nunca mais voltaria a contar do começo.
  const restarted = target.elapsed + 1 < local.elapsed;
  local.score.blue = target.score.blue;
  local.score.orange = target.score.orange;
  if (target.flags) local.flags = { ...target.flags };
  local.winner = target.winner;
  local.freeze = restarted ? target.freeze : Math.max(local.freeze, target.freeze);
  local.elapsed = restarted ? target.elapsed : Math.max(local.elapsed, target.elapsed);

  // Elenco: quem saiu some, quem entrou copia o estado autoritativo.
  const known = new Map(local.players.map((player) => [player.id, player]));
  local.players = local.players.filter((player) => target.players.some((entry) => entry.id === player.id));
  for (const entry of target.players) {
    const existing = known.get(entry.id);
    if (existing) {
      existing.team = entry.team;
      existing.name = entry.name;
    } else {
      local.players.push({ ...entry });
    }
  }

  const gain = 1 - Math.exp(-dt / CORRECTION_TAU);
  const localGain = 1 - Math.exp(-dt / LOCAL_CORRECTION_TAU);
  for (const actor of local.players) {
    const authoritative = target.players.find((entry) => entry.id === actor.id);
    if (!authoritative) continue;
    const dx = authoritative.x - actor.x;
    const dy = authoritative.y - actor.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > SNAP_DISTANCE) {
      // Reset de posições ou teleporte: adota tudo, menos `lastDashSeq`, que só
      // pode avançar (voltar para trás reativaria um dash já consumido).
      const lastDashSeq = Math.max(actor.lastDashSeq, authoritative.lastDashSeq);
      Object.assign(actor, authoritative, { lastDashSeq });
      continue;
    }
    const isLocal = actor.id === localPlayerId;
    if (isLocal && distance < LOCAL_DEADZONE) continue;
    const weight = isLocal ? localGain : gain;
    actor.x += dx * weight;
    actor.y += dy * weight;
    actor.vx += (authoritative.vx - actor.vx) * weight;
    actor.vy += (authoritative.vy - actor.vy) * weight;
  }

  const ball = local.ball;
  const authoritativeBall = target.ball;
  // Compensação de latência da bola: o snapshot publicado pelo host chega com
  // o atraso da rede e a simulação local está alguns milissegundos à frente
  // (local.elapsed - target.elapsed indica a latência). Extrapolar a bola pela
  // própria velocidade nesse intervalo faz o convidado ver a bola no presente.
  const ballDelay = target.freeze > 0 ? 0 : clamp(local.elapsed - target.elapsed, 0, 0.25);
  const targetBallSpeed = Math.hypot(authoritativeBall.vx, authoritativeBall.vy);
  const ballLead = targetBallSpeed > 30 ? ballDelay : 0;
  const authoritativeBallX = authoritativeBall.x + authoritativeBall.vx * ballLead;
  const authoritativeBallY = authoritativeBall.y + authoritativeBall.vy * ballLead;
  const ballX = authoritativeBallX - ball.x;
  const ballY = authoritativeBallY - ball.y;
  const ballDistance = Math.hypot(ballX, ballY);
  if (ballDistance > SNAP_DISTANCE) {
    ball.x = authoritativeBallX;
    ball.y = authoritativeBallY;
    ball.vx = authoritativeBall.vx;
    ball.vy = authoritativeBall.vy;
    ball.spin = authoritativeBall.spin;
  } else {
    ball.x += ballX * gain;
    ball.y += ballY * gain;
    ball.vx += (authoritativeBall.vx - ball.vx) * gain;
    ball.vy += (authoritativeBall.vy - ball.vy) * gain;
  }
}
