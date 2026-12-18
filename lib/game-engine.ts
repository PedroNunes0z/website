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

/** Estilo visual do campo: gramado clássico, quadra de futsal ou cores do criador. */
export type FieldPreset = "classic" | "futsal" | "custom";

export interface FieldTheme {
  preset: FieldPreset;
  colorA: string;
  colorB: string;
}

export const DEFAULT_FIELD_THEME: FieldTheme = { preset: "classic", colorA: "#2f9e44", colorB: "#2a9140" };
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export function normalizeFieldTheme(value: unknown): FieldTheme {
  if (!value || typeof value !== "object") return { ...DEFAULT_FIELD_THEME };
  const raw = value as Record<string, unknown>;
  const preset: FieldPreset = raw.preset === "futsal" || raw.preset === "custom" ? raw.preset : "classic";
  const colorA = typeof raw.colorA === "string" && HEX_COLOR.test(raw.colorA) ? raw.colorA.toLowerCase() : DEFAULT_FIELD_THEME.colorA;
  const colorB = typeof raw.colorB === "string" && HEX_COLOR.test(raw.colorB) ? raw.colorB.toLowerCase() : DEFAULT_FIELD_THEME.colorB;
  return { preset, colorA, colorB };
}

export interface GameInput {
  x: number;
  y: number;
  kickSeq: number;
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
  facingX: number;
  facingY: number;
  aimX: number;
  aimY: number;
  charge: number;
  /** Energia elástica acumulada no contato deste passo (pico de velocidade). */
  elasticBoost: number;
  /** Tempo parado perto da bola lenta: dispara a manobra anti-trava. */
  stall: number;
  /** Janela em que um chute solto um pouco longe ainda pega a bola (s). */
  kickWindow: number;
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
}

export interface GameObject {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin?: number;
  rotation?: number;
  flash?: number;
  /** Compressão da mola de contato (0..1) e direção, para o desenho. */
  deformation?: number;
  deformationAngle?: number;
  elasticEnergy?: number;
  elasticBoost?: number;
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
  /** Tema visual do campo, definido pelo criador da sala. */
  fieldTheme?: FieldTheme;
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

/**
 * Proporções do mapa de referência (1x1 e 2x2): campo ~2,18:1, gol com 20,6%
 * da largura do campo, profundidade de 6,9% e trave pequena.
 */
export function goalHalfFor(fw: number) {
  return fw * 0.103;
}
export function goalDepthFor(fw: number) {
  return fw * 0.069;
}
const SUBSTEPS = 4;
const GOAL_DWELL = 0.8;

/**
 * Física da arena, no modelo do arquivo de referência ("FutBR — Futebol 2D
 * com física de massa"): contato viscoelástico por mola (F = kx - c·vn) que
 * empurra a bola e o jogador com a mesma força, massas distintas, arrasto
 * exponencial, atrito de rolamento e efeito Magnus. É o preset "Controle".
 */
const PHYSICS = {
  playerMaxSpeed: 112,
  playerAccel: 960,
  playerChargeAccel: 600,
  playerDrag: 4.8,
  playerMass: 6.8,
  // Chute fraco no início da barra e forte só com carga alta: a velocidade
  // cresce com o quadrado da carga (ver shotSpeedForPower).
  kickMinSpeed: 55,
  kickMaxSpeed: 760,
  ballMaxSpeed: 1200,
  ballMass: 1.15,
  ballDrag: 1.05,
  rollingFriction: 20,
  ballStiffness: 5200,
  ballMaxDeformation: 0.28,
  contactRestitution: 0.46,
  contactFriction: 0.18,
  wallRestitution: 0.68,
  postRestitution: 0.74,
};
/**
 * Retenção de segurança do chute: soltar no clique/Espaço guarda o toque por
 * 170ms. Se a bola estiver no alcance, ele sai na hora; se o adversário
 * estiver roubando, sai no primeiro instante em que ela reentrar no alcance
 * (mesma ideia do kickBuffer do arquivo de referência). O toque continua
 * disparando só uma vez por chute.
 */
const KICK_BUFFER = 0.17;
export const POST_RADIUS = 4.5;
const FIELD_RESTITUTION = PHYSICS.wallRestitution;
const NET_RESTITUTION = 0.16;
const MAX_BALL_SPEED = PHYSICS.ballMaxSpeed;
const MAX_PLAYER_SPEED = PHYSICS.playerMaxSpeed;

/**
 * Velocidade da bola pelo preenchimento da barra de chute (0..1): com a barra
 * baixa a bola sai bem fraquinha e só perto do topo o chute fica forte.
 */
export function shotSpeedForPower(power: number) {
  const p = clamp(power, 0, 1);
  return PHYSICS.kickMinSpeed + (PHYSICS.kickMaxSpeed - PHYSICS.kickMinSpeed) * p * p;
}

const SKILL_BY_DIFFICULTY: Record<BotDifficulty, number> = { easy: 0.36, normal: 0.68, hard: 0.92 };

// Bandeiras em /public/games/flags/4x3 (SVG). Sorteio distinto por time.
const TEAM_FLAG_POOL = [
  "br", "de", "fr", "ar", "es", "it", "pt", "nl",
  "uy", "co", "mx", "us", "jp", "kr", "sn", "ma",
  "hr", "be", "ch", "se", "gb", "ca", "no", "dk",
];

/**
 * Campo proporcional ao tamanho dos times: quanto menos gente, menor o mapa.
 * Como na referência, 1x1 e 2x2 usam o mesmo mapa, com proporção ~2,18:1
 * (800x367): com os raios atuais de jogador (16) e bola (8), isso dá ~2% e
 * ~1% da largura do campo, iguais à referência.
 */
export function fieldFor(totalPlayers: number): FieldSize {
  if (totalPlayers <= 4) return { w: 800, h: 367 };
  if (totalPlayers <= 6) return { w: 920, h: 422 };
  if (totalPlayers <= 8) return { w: 1040, h: 477 };
  return { ...FULL_FIELD };
}

/** Profundidade máxima da arquibancada atrás de cada lateral. */
export const STAND_MAX_DEPTH = 82;

/** Arquibancada proporcional ao campo (~20% da altura), com mínimo para caber a torcida. */
export function standDepthFor(fh: number) {
  return Math.min(STAND_MAX_DEPTH, Math.max(44, fh * 0.2));
}

/**
 * Zoom padrão da câmera: enquadra o campo inteiro e as arquibancadas das
 * laterais sem cortá-las, mantendo a proporção entre campo e torcida.
 */
export function defaultCameraZoom(fw: number, fh: number) {
  const pad = Math.max(5, 7 * Math.min(fw / FIELD_WIDTH, fh / FIELD_HEIGHT));
  const depth = standDepthFor(fh);
  const halfW = fw / 2 + pad + 4;
  const halfH = fh / 2 + pad + 2 + depth + 4;
  return Math.min(VIEW_WIDTH / 2 / halfW, VIEW_HEIGHT / 2 / halfH);
}

/**
 * Extensão do estádio desenhado (campo + arredores + arquibancadas) em
 * coordenadas de mundo. Define o quanto a câmera pode andar sem mostrar a
 * área vazia além do estádio.
 */
export function stadiumBounds(fw: number, fh: number) {
  const pad = Math.max(5, 7 * Math.min(fw / FIELD_WIDTH, fh / FIELD_HEIGHT));
  const baseZoom = defaultCameraZoom(fw, fh);
  const visHalfW = VIEW_WIDTH / baseZoom / 2;
  const visHalfH = VIEW_HEIGHT / baseZoom / 2;
  const standHalfW = Math.min(VIEW_WIDTH / 2 - 8, visHalfW - 2);
  const topInner = fh / 2 + pad + 2;
  const depth = clamp(
    Math.min(VIEW_HEIGHT / 2 - 8, visHalfH - 2) - topInner,
    0,
    Math.min(STAND_MAX_DEPTH, standDepthFor(fh)),
  );
  return { halfW: standHalfW, halfH: topInner + depth };
}

/**
 * Zoom da câmera de jogo: um pouco mais fechado que o enquadramento total
 * para a câmera conseguir acompanhar o jogador.
 */
export function followCameraZoom(fw: number, fh: number) {
  const fit = Math.min(VIEW_WIDTH / (fw + 44), VIEW_HEIGHT / (fh + 44));
  return fit * 1.35;
}

/** Plano da boca do gol: na borda do campo. */
export function goalMouth(hw: number): number {
  return hw;
}

interface Segment { x1: number; y1: number; x2: number; y2: number }

// Geometria física: a lateral tem abertura real para o gol; a bola rebate na
// rede e nas traves em vez de atravessar a borda.
function walls(hw: number, hh: number): Segment[] {
  const depth = goalDepthFor(hw * 2);
  const goal = goalHalfFor(hw * 2);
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

function collidePost(circle: GameObject, radius: number, x: number, y: number, restitution: number) {
  const dx = circle.x - x;
  const dy = circle.y - y;
  const min = radius + POST_RADIUS;
  const distSq = dx * dx + dy * dy;
  if (distSq >= min * min || distSq === 0) return;
  const distance = Math.sqrt(distSq);
  const nx = dx / distance;
  const ny = dy / distance;
  circle.x = x + nx * min;
  circle.y = y + ny * min;
  const velocity = circle.vx * nx + circle.vy * ny;
  if (velocity < 0) {
    circle.vx -= (1 + restitution) * velocity * nx;
    circle.vy -= (1 + restitution) * velocity * ny;
    circle.vx *= 0.985;
    circle.vy *= 0.985;
    // A trave também troca torque com a bola.
    if (circle.spin) circle.spin = clamp(circle.spin + (nx * circle.vy - ny * circle.vx) * 0.018, -18, 18);
  }
}

function ballInsideNet(ball: GameObject, hw: number) {
  return Math.abs(ball.x) > goalMouth(hw) && Math.abs(ball.y) < goalHalfFor(hw * 2);
}

// Tecido da rede: além do rebote fraco nas paredes da rede, o pano segura a
// bola com arrasto forte e mata o giro. Por isso ela morre no fundo em vez
// de voltar para o campo.
function applyNetDrag(ball: GameObject, hw: number, sub: number) {
  if (!ballInsideNet(ball, hw)) return;
  const drag = 3.2;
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
  const fw = hw * 2;
  const goalHalf = goalHalfFor(fw);
  const goalDepth = goalDepthFor(fw);
  if (ball.y < -hh + BALL_RADIUS) {
    ball.y = -hh + BALL_RADIUS;
    ball.vy = Math.abs(ball.vy) * restitution;
  } else if (ball.y > hh - BALL_RADIUS) {
    ball.y = hh - BALL_RADIUS;
    ball.vy = -Math.abs(ball.vy) * restitution;
  }
  const goalClearance = goalHalf - BALL_RADIUS;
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
    const back = mouth + goalDepth - BALL_RADIUS;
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
  x: 0, y: 0, kickSeq: 0,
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
    facingX, facingY: 0, aimX: position.x + facingX * 180,
    aimY: position.y, charge: 0,
    elasticBoost: 0,
    stall: 0, flash: 0, kickWindow: 0,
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
  };
}

export function createBotGame(bots: BotCounts, field?: FieldSize, fieldTheme?: FieldTheme): GameSnapshot {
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
    fieldTheme: normalizeFieldTheme(fieldTheme),
    players,
    ball: { x: 0, y: 0, vx: 0, vy: 0, rotation: 0 },
    score: { blue: 0, orange: 0 },
    elapsed: 0,
    freeze: 0,
    winner: null,
    revision: 0,
  };
}

export function createOnlineGame(roster: GameRoomPlayer[], field?: FieldSize, fieldTheme?: FieldTheme): GameSnapshot {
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
    fieldTheme: normalizeFieldTheme(fieldTheme),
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
    player.charge = 0;
    player.elasticBoost = 0;
    player.stall = 0;
    player.flash = 0;
    player.intentX = position.x;
    player.intentY = position.y;
    player.strikeIntent = 0;
    player.strikePower = 0;
    player.think = 0;
  });
  state.ball = { x: 0, y: 0, vx: 0, vy: 0, rotation: 0, spin: 0, deformation: 0, deformationAngle: 0 };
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
 * Movimento comum a humanos e bots, no modelo do arquivo de referência:
 * aceleração de entrada + arrasto exponencial. A locomoção tem teto próprio,
 * mas impactos (mola de contato) podem excedê-lo temporariamente.
 *
 * O bot não recebe atalhos de velocidade: mesma aceleração e mesmo teto.
 * A diferença fica na decisão (reação, posicionamento e mira).
 */
function steer(player: GameActor, input: GameInput, dt: number, hw: number, hh: number, ball: GameObject) {
  let ix = input.x;
  let iy = input.y;
  const length = Math.hypot(ix, iy);
  if (length > 1) {
    ix /= length;
    iy /= length;
  }
  const hasInput = length > 0.08;

  if (hasInput) {
    player.facingX = ix / (length || 1);
    player.facingY = iy / (length || 1);
  }

  if (input.charging) {
    player.aimX = input.aimX;
    player.aimY = input.aimY;
    player.charge = clamp(input.power, 0, 1);
  } else {
    player.charge = 0;
  }

  // Carregando o chute, o jogador desacelera um pouco e perde ritmo.
  const charging = input.charging;
  const accel = charging ? PHYSICS.playerChargeAccel : PHYSICS.playerAccel;
  // Conduzindo a bola (perto do corpo), o jogador perde ritmo: teto menor.
  const dribbling = Math.hypot(ball.x - player.x, ball.y - player.y) < PLAYER_RADIUS + BALL_RADIUS + 14;
  const max = PHYSICS.playerMaxSpeed * (charging ? 0.9 : 1) * (dribbling ? 0.82 : 1);

  // A locomoção respeita o teto; o excesso vem só de impactos (mola de
  // contato) e decai pelo arrasto até voltar ao teto.
  player.vx += ix * accel * dt;
  player.vy += iy * accel * dt;
  const drag = Math.exp(-PHYSICS.playerDrag * dt);
  player.vx *= drag;
  player.vy *= drag;
  const speedNow = Math.hypot(player.vx, player.vy);
  // Acima do teto, o arrasto de recuperação é mais forte (voltar a 112 em
  // ~0,4s), sem cortar o empurrão do impacto de forma abrupta.
  if (speedNow > max) {
    const recover = Math.exp(-9 * dt);
    const target = Math.max(max, speedNow * recover);
    const scale = target / speedNow;
    player.vx *= scale;
    player.vy *= scale;
  }
  limitVelocity(player, max + 135);
  player.x += player.vx * dt;
  player.y += player.vy * dt;
  keepPlayerInBounds(player, hw, hh);
  player.cooldown = Math.max(0, player.cooldown - dt);
}

function limitVelocity(entity: GameObject, maxSpeed: number) {
  const speed = Math.hypot(entity.vx, entity.vy);
  if (speed > maxSpeed) {
    const scale = maxSpeed / speed;
    entity.vx *= scale;
    entity.vy *= scale;
  }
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
    const goalHalf = goalHalfFor(state.field.w);
    const goalDepth = goalDepthFor(state.field.w);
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
        const back = mouth + goalDepth - BALL_RADIUS;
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
  // Faixa mais alta que a antiga porque a velocidade agora cresce com o
  // quadrado da carga; o bot mantém chutes médios a fortes.
  return clamp(0.52 + 0.2 * (distance / state.field.w) + 0.22 * variation, 0.52, 0.86);
}

/**
 * Direção de chute: exclusivamente da posição do jogador em relação à bola
 * (zona de contato jogador → bola). Vale para humanos e bots.
 */
function contactDirection(player: Pick<GameActor, "x" | "y">, ball: Pick<GameObject, "x" | "y">) {
  const dx = ball.x - player.x;
  const dy = ball.y - player.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return null;
  return { x: dx / dist, y: dy / dist };
}

/** O bot só finaliza/passa quando o contato atual aponta para o alvo. */
function kickAlignedWith(
  player: Pick<GameActor, "x" | "y">,
  ball: Pick<GameObject, "x" | "y">,
  aimX: number,
  aimY: number,
  minDot = 0.5,
) {
  const dir = contactDirection(player, ball);
  if (!dir) return false;
  const ax = aimX - player.x;
  const ay = aimY - player.y;
  const len = Math.hypot(ax, ay);
  if (len < 0.001) return false;
  return dir.x * (ax / len) + dir.y * (ay / len) >= minDot;
}

function kickReach() {
  // O chute só conta quando a bola encosta de fato no corpo: soma dos raios
  // (jogador + bola) com 2 unidades de folga para o passo da simulação.
  return PLAYER_RADIUS + BALL_RADIUS + 2;
}

function kick(state: GameSnapshot, player: GameActor, input: GameInput) {
  if (player.cooldown > 0 || state.freeze > 0) return;
  const ball = state.ball;
  let dx = ball.x - player.x;
  let dy = ball.y - player.y;
  let dist = Math.hypot(dx, dy);
  const reach = kickReach();
  if (dist > reach) {
    // Corpo no caminho: devolve a bola do adversário antes de tentar de novo.
    const blocker = state.players.find((other) => {
      if (other.id === player.id || other.team === player.team) return false;
      const own = Math.hypot(other.x - player.x, other.y - player.y);
      const toBall = Math.hypot(ball.x - other.x, ball.y - other.y);
      return toBall < reach && toBall < own;
    });
    if (blocker) player.kickWindow = Math.max(player.kickWindow, KICK_BUFFER * 2);
    return;
  }
  if (dist < 0.001) {
    dx = player.facingX || 1;
    dy = player.facingY || 0;
    dist = 1;
  }
  // Humano e bot: direção, velocidade e trajetória saem apenas do vetor
  // jogador → bola (posição de quem chuta, sem mira/cursor).
  const cx = dx / dist;
  const cy = dy / dist;
  const shotSpeed = shotSpeedForPower(input.power);
  const oldBallVx = ball.vx;
  const oldBallVy = ball.vy;
  ball.vx = cx * shotSpeed;
  ball.vy = cy * shotSpeed;
  ball.spin = 0;
  limitVelocity(ball, PHYSICS.ballMaxSpeed);
  // Recuo derivado da variação de momentum realmente aplicada (3ª lei).
  const recoil = 0.32 * PHYSICS.ballMass / PHYSICS.playerMass;
  player.vx -= (ball.vx - oldBallVx) * recoil;
  player.vy -= (ball.vy - oldBallVy) * recoil;
  player.cooldown = 0.12;
  player.kickWindow = 0;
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
  const goalHalf = goalHalfFor(view.state.field.w);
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
  if (kickAlignedWith(player, view.state.ball, aim.x, aim.y)) return aim;
  const center = { x: theirGoalX, y: player.lane * 0.3 };
  return kickAlignedWith(player, view.state.ball, center.x, center.y, 0.35) ? center : null;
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
    if (!kickAlignedWith(player, view.state.ball, aimX, aimY)) continue;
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
  return clamp(0.66 + (option.distance / 620) * 0.2, 0.66, 0.86);
}


function updateHaxballPlan(player: GameActor, view: BotView) {
  const state = view.state;
  const dir = attackDirection(player.team);
  const hw = view.hw;
  const hh = view.hh;
  const ownGoalX = -dir * hw;
  const theirGoalX = dir * hw;
  const goalHalf = goalHalfFor(state.field.w);
  const ball = state.ball;
  const ballSpeed = Math.hypot(ball.vx, ball.vy);
  const incoming = ball.vx * dir < -80;
  const role = playerRole(view, player);
  player.role = role;
  player.strikeIntent = 0;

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
  } else if (role === 0) {
    // Perseguidor: corta a linha de passe e ataca por trás da bola — "atrás"
    // é o vetor bola → gol adversário, então o bot chega do lado de onde se
    // consegue chutar (o chute sai pela zona de contato jogador → bola).
    const intercept = interceptPoint(view, player);
    const behind = 28 + clamp(ballSpeed * 0.02, 0, 18);
    const toGoalX = theirGoalX - ball.x;
    const toGoalY = -ball.y * 0.6;
    const toGoalLen = Math.hypot(toGoalX, toGoalY) || 1;
    targetX = ball.x - (toGoalX / toGoalLen) * behind;
    targetY = ball.y - (toGoalY / toGoalLen) * behind + player.lane * 0.2;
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
  } else if (role === 1) {
    // Apoio: oferece linha de passe à frente, longe do perseguidor.
    const side = player.lane >= 0 ? 1 : -1;
    const push = ball.x * dir > -hw * 0.1 ? 168 : 118;
    const spot = separateFromTeammates(player, view, clamp(ball.x + dir * push, -hw + 36, hw - 36), clamp(ball.y + side * 74 + player.lane * 1.4, -hh + 36, hh - 36));
    targetX = spot.x;
    targetY = spot.y;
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
    player.strikePower = role === 3 ? 0.86 : botShotPower(player, state);
    player.strikeAimX = aim.x;
    player.strikeAimY = aim.y;
    return;
  }

  // Sem ângulo de gol, afasta do próprio gol pelo lado do campo.
  if (ball.x * dir < -hw * 0.1 || role === 3) {
    const clearX = player.x + dir * 420;
    const clearY = (ball.y >= 0 ? 1 : -1) * (hh - 56);
    if (kickAlignedWith(player, ball, clearX, clearY, 0.4)) {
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

/** Traduz o plano em input: potência e direção de navegação (sem mira). */
function botInput(player: GameActor): GameInput {
  const move = driveTo(player, player.intentX, player.intentY, player.role === 0 ? 58 : 66, 5);
  if (player.strikeIntent > 0) {
    move.charging = true;
    move.power = player.strikePower;
  }
  return move;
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
  const goalHalf = goalHalfFor(state.field.w);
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
      tickInputs[player.id] = botInput(player);
    } else {
      tickInputs[player.id] = inputs[player.id] ?? emptyInput;
    }
  }

  simulateStep(state, tickInputs, lastKicks, delta, options, authoritative);
  state.revision += 1;
}


/** Contato viscoelástico bola × jogador: F = kx - c·vn (mola de contato). */
function resolvePlayerBallCollision(player: GameActor, ball: GameObject, dt: number) {
  let dx = ball.x - player.x;
  let dy = ball.y - player.y;
  let dist = Math.hypot(dx, dy);
  const minDist = PLAYER_RADIUS + BALL_RADIUS;
  if (dist >= minDist) return;
  if (dist < 0.0001) {
    dx = player.facingX || 1;
    dy = player.facingY || 0;
    dist = Math.hypot(dx, dy);
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const invP = 1 / PHYSICS.playerMass;
  const invB = 1 / PHYSICS.ballMass;
  const invSum = invP + invB;
  const overlap = minDist - dist;
  // A deformação é uma sobreposição permitida e limitada; só o excesso
  // além dela precisa de correção geométrica.
  const maxCompression = 2 * BALL_RADIUS * PHYSICS.ballMaxDeformation;
  const compression = Math.min(overlap, maxCompression);
  const excess = Math.max(0, overlap - maxCompression);
  if (excess > 0.001) {
    const correction = (excess - 0.001) * 0.9 / invSum;
    player.x -= nx * correction * invP;
    player.y -= ny * correction * invP;
    ball.x += nx * correction * invB;
    ball.y += ny * correction * invB;
  }
  if (dt <= 0) return;

  const vn = (ball.vx - player.vx) * nx + (ball.vy - player.vy) * ny;
  const impact = Math.max(0, -vn);
  const effectiveMass = 1 / invSum;
  const stiffness = PHYSICS.ballStiffness;
  // Amortecimento derivado do coeficiente de restituição de uma mola-massa.
  const restitution = clamp(impact < 18 ? Math.min(0.16, PHYSICS.contactRestitution) : PHYSICS.contactRestitution, 0.06, 0.9);
  const logE = Math.log(restitution);
  const damping = (-2 * logE * Math.sqrt(stiffness * effectiveMass)) / Math.sqrt(Math.PI * Math.PI + logE * logE);
  const normalForce = Math.max(0, stiffness * compression - damping * vn);
  const impulse = normalForce * dt;
  const jx = impulse * nx;
  const jy = impulse * ny;
  // Forças iguais e opostas: a bola empurra o jogador tanto quanto o
  // jogador empurra a bola (a diferença está nas massas).
  player.vx -= jx * invP;
  player.vy -= jy * invP;
  ball.vx += jx * invB;
  ball.vy += jy * invB;

  // Atrito tangencial também produz torque e reação no jogador.
  const tx = -ny;
  const ty = nx;
  const tangentSpeed = (ball.vx - player.vx) * tx + (ball.vy - player.vy) * ty;
  let jt = -tangentSpeed / invSum;
  jt = clamp(jt, -impulse * PHYSICS.contactFriction, impulse * PHYSICS.contactFriction);
  player.vx -= jt * tx * invP;
  player.vy -= jt * ty * invP;
  ball.vx += jt * tx * invB;
  ball.vy += jt * ty * invB;
  ball.spin = clamp((ball.spin ?? 0) - ((2 * jt) / (PHYSICS.ballMass * BALL_RADIUS)) * 0.18, -18, 18);

  const energy = 0.5 * stiffness * compression * compression;
  ball.elasticEnergy = (ball.elasticEnergy ?? 0) + energy;
  const deformationRatio = compression / (2 * BALL_RADIUS);
  if (deformationRatio >= (ball.deformation ?? 0)) {
    ball.deformation = deformationRatio;
    ball.deformationAngle = Math.atan2(ny, nx);
  }
}

/** Corpo a corpo entre jogadores: discos rígidos com massa igual. */
function resolvePlayersCollision(a: GameActor, b: GameActor) {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let dist = Math.hypot(dx, dy);
  const minDist = PLAYER_RADIUS * 2;
  if (dist >= minDist) return;
  if (dist < 0.0001) {
    dx = 1;
    dy = 0;
    dist = 1;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const invA = 1 / PHYSICS.playerMass;
  const invB = 1 / PHYSICS.playerMass;
  const invSum = invA + invB;
  const correction = (Math.max(0, minDist - dist - 0.015) * 0.9) / invSum;
  a.x -= nx * correction * invA;
  a.y -= ny * correction * invA;
  b.x += nx * correction * invB;
  b.y += ny * correction * invB;
  const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (vn < 0) {
    const j = (-(1 + 0.22) * vn) / invSum;
    a.vx -= (j * nx) * invA;
    a.vy -= (j * ny) * invA;
    b.vx += (j * nx) * invB;
    b.vy += (j * ny) * invB;
  }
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
  const goalHalf = goalHalfFor(state.field.w);
  const reach = kickReach();
  const goalThreshold = mouth + BALL_RADIUS;
  const ball = state.ball;

  for (let step = 0; step < SUBSTEPS; step++) {
    const sub = delta / SUBSTEPS;

    for (let i = 0; i < state.players.length; i++) {
      const player = state.players[i];
      const input = inputs[player.id] ?? emptyInput;
      steer(player, input, sub, hw, hh, ball);
      if (player.bot) {
        const nearSq = (ball.x - player.x) * (ball.x - player.x) + (ball.y - player.y) * (ball.y - player.y);
        if (player.strikeIntent > 0 && nearSq < reach * reach) {
          kick(state, player, input);
          player.strikeIntent = 0;
        }
      } else if (input.kickSeq > (lastKicks[player.id] ?? 0)) {
        // Um toque por chute: registra a intenção e deixa a janela tentar.
        lastKicks[player.id] = input.kickSeq;
        player.kickWindow = KICK_BUFFER;
      }
      if (!player.bot && player.kickWindow > 0) {
        // Janela: sai agora se estiver no alcance; senão, no primeiro passo em
        // que a bola voltar ao alcance (roubada, desvio, tabela).
        player.kickWindow = Math.max(0, player.kickWindow - sub);
        kick(state, player, input);
      }
    }

    ball.elasticEnergy = 0;
    ball.deformation = 0;

    // Efeito Magnus pequeno: o efeito vem do contato tangencial e do chute.
    const oldVx = ball.vx;
    const oldVy = ball.vy;
    if (ball.spin) {
      ball.vx += -oldVy * ball.spin * 0.0011 * sub;
      ball.vy += oldVx * ball.spin * 0.0011 * sub;
    }
    // Arrasto do gramado + atrito de rolamento.
    const ballDrag = Math.exp(-PHYSICS.ballDrag * sub);
    ball.vx *= ballDrag;
    ball.vy *= ballDrag;
    const speedBeforeRoll = Math.hypot(ball.vx, ball.vy);
    if (speedBeforeRoll > 0.001) {
      const nextSpeed = Math.max(0, speedBeforeRoll - PHYSICS.rollingFriction * sub);
      const ratio = nextSpeed / speedBeforeRoll;
      ball.vx *= ratio;
      ball.vy *= ratio;
      if (nextSpeed < 1.2) {
        ball.vx = 0;
        ball.vy = 0;
      }
    }
    if (ball.spin) {
      ball.spin *= Math.exp(-1.7 * sub);
      if (Math.abs(ball.spin) < 0.01) ball.spin = 0;
    }
    applyNetDrag(ball, hw, sub);
    limitVelocity(ball, MAX_BALL_SPEED + (ball.elasticBoost ?? 0));
    ball.x += ball.vx * sub;
    ball.y += ball.vy * sub;
    ball.rotation = (ball.rotation ?? 0) + (ball.vx / BALL_RADIUS + (ball.spin ?? 0)) * sub;

    // A força elástica é aplicada uma vez por passo; a segunda iteração só
    // corrige excessos geométricos.
    for (let iteration = 0; iteration < 2; iteration++) {
      for (let i = 0; i < state.players.length; i++) {
        resolvePlayerBallCollision(state.players[i], ball, iteration === 0 ? sub : 0);
      }
      for (let first = 0; first < state.players.length; first++) {
        for (let second = first + 1; second < state.players.length; second++) {
          resolvePlayersCollision(state.players[first], state.players[second]);
        }
      }
      for (const x of [-mouth, mouth]) {
        collidePost(ball, BALL_RADIUS, x, -goalHalf, PHYSICS.postRestitution);
        collidePost(ball, BALL_RADIUS, x, goalHalf, PHYSICS.postRestitution);
      }
      for (let i = 0; i < bounds.length; i++) collideCircleSegment(ball, BALL_RADIUS, bounds[i], fieldRest);
      for (let i = 0; i < nets.length; i++) collideCircleSegment(ball, BALL_RADIUS, nets[i], netRest);
      keepBallInBounds(ball, hw, hh);
      for (let i = 0; i < state.players.length; i++) keepPlayerInBounds(state.players[i], hw, hh);
    }

    // A energia armazenada permite picos, mas não cria velocidade diretamente.
    const elasticSpeed = Math.sqrt((2 * (ball.elasticEnergy ?? 0)) / PHYSICS.ballMass);
    const elasticAllowance = Math.min(170, elasticSpeed * 0.42);
    ball.elasticBoost = Math.max(elasticAllowance, (ball.elasticBoost ?? 0) * Math.exp(-3.6 * sub));
    limitVelocity(ball, MAX_BALL_SPEED + (ball.elasticBoost ?? 0));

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
      // Reset de posições ou teleporte: adota o estado autoritativo inteiro.
      Object.assign(actor, authoritative);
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
