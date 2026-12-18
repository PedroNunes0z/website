"use client";

import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Hash,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCcw,
  Settings,
  Swords,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyGoal,
  createBotGame,
  createOnlineGame,
  DEFAULT_FIELD_THEME,
  followCameraZoom,
  goalHalfFor,
  goalMouth,
  normalizeFieldTheme,
  pickTeamFlags,
  reconcileAuthoritativeState,
  resetPositions,
  stadiumBounds,
  stepGame,
  TARGET_SCORE,
  updateOnlineRoster,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  type BotCounts,
  type BotDifficulty,
  type FieldPreset,
  type FieldTheme,
  type GameActor,
  type GameInput,
  type GameObject,
  type GameSnapshot,
} from "@/lib/game-engine";
import type { GameId, GameRoom, GameTeam } from "@/lib/games";
import { gameAudio } from "@/lib/game-audio";
import { GameRenderer } from "@/lib/game-renderer";
import { SpacetimeRoomTransport } from "@/lib/spacetime-room";
import { TouchControls, type TouchState } from "@/components/touch-controls";
import { CountdownOverlay, useCountdown } from "@/components/countdown-overlay";

const transportText = (wsLive: boolean) => (wsLive ? "Tempo real (WS)" : "HTTP (fallback)");

/** Nomes de exibição: verde contra amarela no FutBR. */
const teamName = (team: GameTeam) => (team === "blue" ? "verde" : "amarela");
const teamNameCap = (team: GameTeam) => (team === "blue" ? "Verde" : "Amarela");
const difficultyLabel: Record<BotDifficulty, string> = {
  easy: "Fácil",
  normal: "Normal",
  hard: "Difícil",
};

type RoomResponse = {
  room: GameRoom;
  playerId?: string;
  ownerToken?: string;
  player?: { id: string; team: GameTeam };
};

type ApiErrorBody = { error?: string; code?: string; reason?: string };

async function readResponse<T>(response: Response, context: string): Promise<T> {
  let parsed: unknown = null;
  const text = await response.text().catch(() => "");
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    const body = (parsed && typeof parsed === "object" ? parsed : {}) as ApiErrorBody;
    const message = body.error ?? (text.slice(0, 120) || `Erro HTTP ${response.status}`);
    console.error(
      `[FutBR:HTTP] ${context} falhou (status=${response.status}, code=${body.code ?? "NONE"}): ${message}`,
      body.reason ? { reason: body.reason } : undefined,
    );
    throw new Error(message);
  }
  return (parsed ?? {}) as T;
}

const fieldPresetOptions: Array<{ id: FieldPreset; label: string }> = [
  { id: "classic", label: "Gramado" },
  { id: "futsal", label: "Futsal" },
  { id: "custom", label: "Personalizado" },
];

function FieldThemePreview({ value }: { value: FieldTheme }) {
  const colors = fieldThemeColors(value);
  return (
    <span className="futbr-field-theme-preview" aria-hidden="true">
      {[0, 1, 2, 3].map((index) => (
        <i key={index} style={{ background: colors[index % 2] }} />
      ))}
    </span>
  );
}

/** Seletor do campo: gramado clássico, quadra de futsal ou gramado com duas cores. */
function FieldThemePicker({
  value,
  onChange,
  label = "Campo",
}: {
  value: FieldTheme;
  onChange: (theme: FieldTheme) => void;
  label?: string;
}) {
  const theme = normalizeFieldTheme(value);
  return (
    <div className="futbr-field-theme">
      <span className="futbr-field-theme-label">{label}</span>
      <div className="futbr-segmented futbr-field-theme-presets" role="group" aria-label="Estilo do campo">
        {fieldPresetOptions.map((option) => (
          <button
            key={option.id}
            type="button"
            className={theme.preset === option.id ? "active" : ""}
            onClick={() => onChange(normalizeFieldTheme({ ...theme, preset: option.id }))}
          >
            {option.label}
          </button>
        ))}
      </div>
      {theme.preset === "custom" && (
        <div className="futbr-field-theme-colors">
          <label>
            <span>Gramado 1</span>
            <input
              type="color"
              value={theme.colorA}
              onChange={(event) => onChange(normalizeFieldTheme({ ...theme, preset: "custom", colorA: event.target.value }))}
            />
          </label>
          <label>
            <span>Gramado 2</span>
            <input
              type="color"
              value={theme.colorB}
              onChange={(event) => onChange(normalizeFieldTheme({ ...theme, preset: "custom", colorB: event.target.value }))}
            />
          </label>
          <FieldThemePreview value={theme} />
        </div>
      )}
    </div>
  );
}

function fieldThemeLabel(value: FieldTheme) {
  const theme = normalizeFieldTheme(value);
  if (theme.preset === "futsal") return "Quadra de futsal";
  if (theme.preset === "custom") return "Gramado personalizado";
  return "Gramado clássico";
}

function fieldThemeColors(value: FieldTheme) {
  const theme = normalizeFieldTheme(value);
  if (theme.preset === "futsal") return ["#c98a4b", "#bd7d40"] as const;
  if (theme.preset === "custom") return [theme.colorA, theme.colorB] as const;
  return ["#2f9e44", "#2a9140"] as const;
}

function GameCanvas({
  game,
  mode,
  bots,
  room,
  playerId,
  ownerToken,
  training,
  fieldTheme,
  onRoomUpdate,
  onExit,
}: {
  game: GameId;
  mode: "bot" | "online";
  training?: boolean;
  bots: BotCounts;
  room: GameRoom | null;
  playerId: string | null;
  ownerToken: string | null;
  fieldTheme: FieldTheme;
  onRoomUpdate: (room: GameRoom | null) => void;
  onExit: () => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const rendererRef = useRef<GameRenderer | null>(null);
  const stateRef = useRef<GameSnapshot>(createBotGame(bots, undefined, fieldTheme));
  const roomRef = useRef(room);
  const inputRef = useRef<GameInput>({ x: 0, y: 0, kickSeq: 0, aimX: 0, aimY: 0, power: 0, spin: false, charging: false });
  const zoomRef = useRef(1);
  const camRef = useRef({ x: 0, y: 0 });

  // Scroll aproxima/afasta a câmera; a tecla O reseta o zoom.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.09 : 0.92;
      zoomRef.current = Math.max(0.5, Math.min(2.4, zoomRef.current * factor));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, []);

  const chargingRef = useRef(false);
  const chargeStartedAtRef = useRef(0);
  const remoteInputsRef = useRef<Record<string, GameInput>>({});
  const lastKicksRef = useRef<Record<string, number>>({});
  const targetRef = useRef<GameSnapshot | null>(null);
  const targetRevisionRef = useRef(-1);
  const hasAuthoritativeRef = useRef(false);
  const spacetimeRef = useRef<SpacetimeRoomTransport | null>(null);
  const wsSnapTickRef = useRef(0);
  const keysRef = useRef<Set<string>>(new Set());
  const touchRef = useRef<TouchState>({ x: 0, y: 0, active: false });
  const lastGoalCountRef = useRef(0);
  const hudScoreRef = useRef({ blue: 0, orange: 0 });
  const goalUntilRef = useRef(0);
  // Replay do gol: play → board (placar 1,8s) → replay → play.
  const phaseRef = useRef<"play" | "board" | "replay">("play");
  const pendingGoalRef = useRef<{ team: GameTeam } | null>(null);
  const boardUntilRef = useRef(0);
  const bufferRef = useRef<Array<{ t: number; players: GameActor[]; ball: GameObject }>>([]);
  const replayRef = useRef<{ frames: Array<{ t: number; players: GameActor[]; ball: GameObject }>; startT: number; duration: number; index: number } | null>(null);
  const replayTRef = useRef(0);
  const prevBallRef = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const postSfxAtRef = useRef(0);
  const matchPointRef = useRef(false);
  const traumaRef = useRef(0);
  const pausedRef = useRef(false);
  const droppedRef = useRef(0);
  const countdownRoomRef = useRef<string | null>(null);
  const lastWriteLogRef = useRef(0);

  const [hud, setHud] = useState({ blue: 0, orange: 0, elapsed: 0, winner: null as GameTeam | null, flags: pickTeamFlags() });
  const [goalNotice, setGoalNotice] = useState<{ team: GameTeam; blue: number; orange: number; id: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [networkError, setNetworkError] = useState("");
  const [metrics, setMetrics] = useState({ ping: 0, fps: 60, sim: 60, draw: 0, simMs: 0 });
  const [wsLive, setWsLive] = useState(false);
  const [showTelemetry, setShowTelemetry] = useState(mode === "online");
  const [replayBadge, setReplayBadge] = useState(false);
  const [muted, setMuted] = useState(() => gameAudio.isMuted());
  const [paused, setPaused] = useState(false);
  const pingRef = useRef(0);
  const fpsRef = useRef(60);
  const netStatsRef = useRef({ snapshots: 0, inputSends: 0, snapshotSends: 0, driftMs: 0, lastDiag: 0 });
  const lastInputPersistAtRef = useRef(0);
  const lastSnapshotPersistAtRef = useRef(0);

  const roomId = room?.id ?? null;
  const roomStatus = room?.status;
  const isHost = mode === "online" && room?.ownerId === playerId && !!ownerToken;
  const { count: countValue, start: startCountdown, cancel: cancelCountdown, frozenRef: countdownFrozen } = useCountdown();

  const prevWinnerRef = useRef<GameTeam | null>(null);

  // Dispara contagem inicial do host apenas UMA vez por sala iniciada (evita reiniciar a cada heartbeat).
  useEffect(() => {
    if (mode !== "online" || !roomId || roomStatus !== "playing" || !isHost) return;
    if (countdownRoomRef.current === roomId) return;
    countdownRoomRef.current = roomId;
    console.info(`[FutBR:Match] Iniciando contagem 1-2-3-JÁ (host, sala=${roomId}).`);
    startCountdown(600);
  }, [roomId, roomStatus, mode, isHost, startCountdown]);

  useEffect(() => {
    if (hud.winner && prevWinnerRef.current !== hud.winner) gameAudio.play("whistleEnd", 1);
    prevWinnerRef.current = hud.winner;
  }, [hud.winner]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    stateRef.current = mode === "online" && roomRef.current
      ? createOnlineGame(roomRef.current.players, undefined, roomRef.current.fieldTheme ?? fieldTheme)
      : createBotGame(bots, undefined, fieldTheme);
    rendererRef.current?.reset();
    chargingRef.current = false;
    inputRef.current.charging = false;
    lastKicksRef.current = {};
    remoteInputsRef.current = {};
    targetRef.current = null;
    targetRevisionRef.current = -1;
    hasAuthoritativeRef.current = false;
    lastGoalCountRef.current = 0;
    hudScoreRef.current = { blue: 0, orange: 0 };
    goalUntilRef.current = 0;
    phaseRef.current = "play";
    pendingGoalRef.current = null;
    bufferRef.current = [];
    replayRef.current = null;
    matchPointRef.current = false;
    gameAudio.stopStomps();
    traumaRef.current = 0;
    if (mode === "bot") startCountdown(600);
  }, [game, mode, bots, roomId, roomStatus, startCountdown, fieldTheme]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === boardRef.current);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    const board = boardRef.current;
    if (!board || document.fullscreenElement) return;
    try {
      const request = board.requestFullscreen() as unknown as Promise<void> | undefined;
      request?.catch(() => undefined);
    } catch {
      // segue sem tela cheia
    }
    return () => {
      if (document.fullscreenElement === board) {
        try {
          const exit = document.exitFullscreen() as unknown as Promise<void> | undefined;
          exit?.catch(() => undefined);
        } catch {
          // já saiu
        }
      }
    };
  }, []);

  const finishReplay = useCallback(() => {
    if (phaseRef.current !== "replay") return;
    replayRef.current = null;
    pendingGoalRef.current = null;
    setReplayBadge(false);
    bufferRef.current = [];
    phaseRef.current = "play";
    resetPositions(stateRef.current);
    stateRef.current.freeze = 0;
    if (!stateRef.current.winner) startCountdown(600);
  }, [startCountdown]);

  const restartMatch = useCallback(() => {
    if (mode !== "bot") return;
    stateRef.current = createBotGame(bots);
    rendererRef.current?.reset();
    chargingRef.current = false;
    inputRef.current.charging = false;
    lastKicksRef.current = {};
    bufferRef.current = [];
    replayRef.current = null;
    pendingGoalRef.current = null;
    targetRef.current = null;
    targetRevisionRef.current = -1;
    hasAuthoritativeRef.current = false;
    lastGoalCountRef.current = 0;
    hudScoreRef.current = { blue: 0, orange: 0 };
    goalUntilRef.current = 0;
    matchPointRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    traumaRef.current = 0;
    setGoalNotice(null);
    setReplayBadge(false);
    gameAudio.stopStomps();
    const fresh = stateRef.current;
    setHud({ blue: 0, orange: 0, elapsed: 0, winner: null, flags: fresh.flags });
    startCountdown(600);
  }, [mode, bots, startCountdown]);

  const beginCharge = useCallback(() => {
    if (phaseRef.current === "replay") {
      finishReplay();
      return;
    }
    const snapshot = stateRef.current;
    if (snapshot.freeze > 0 || snapshot.winner || phaseRef.current !== "play") return;
    const meId = mode === "bot" ? "local" : playerId;
    const me = snapshot.players.find((actor) => actor.id === meId && !actor.bot);
    if (!me || me.cooldown > 0) return;
    chargingRef.current = true;
    chargeStartedAtRef.current = performance.now();
    inputRef.current.charging = true;
    inputRef.current.power = 0.3;
    me.flash = 0.08;
  }, [finishReplay, mode, playerId]);

  const releaseKick = useCallback(() => {
    if (!chargingRef.current) return;
    chargingRef.current = false;
    inputRef.current.charging = false;
    const snapshot = stateRef.current;
    if (snapshot.freeze > 0 || snapshot.winner || phaseRef.current !== "play") return;
    const meId = mode === "bot" ? "local" : playerId;
    const me = snapshot.players.find((actor) => actor.id === meId && !actor.bot);
    if (!me) return;
    // Chute humano ignora o cursor: a direção sai só da posição do jogador
    // em relação à bola, dentro do motor.
    inputRef.current.aimX = 0;
    inputRef.current.aimY = 0;
    const heldFull = (performance.now() - chargeStartedAtRef.current) / 750 >= 1;
    if (heldFull && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      traumaRef.current = Math.max(traumaRef.current, 0.45);
    }
    me.flash = 0.18;
    inputRef.current.kickSeq += 1;
  }, [mode, playerId]);

  const togglePause = useCallback(() => {
    if (mode !== "bot") return;
    const next = !pausedRef.current;
    pausedRef.current = next;
    setPaused(next);
  }, [mode]);

  useEffect(() => {
    const canvas = svgRef.current;
    if (!canvas) return;
    const onDown = (event: KeyboardEvent) => {
      if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyP", "KeyO", "KeyR", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
        gameAudio.ensure();
        if (document.activeElement === canvas) event.preventDefault();
        const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
        const onCanvas = document.activeElement === canvas;
        if (typing) return;
        if (event.code === "Space" && !event.repeat && onCanvas) beginCharge();
        if (event.code === "KeyP" && !event.repeat) togglePause();
        if (event.code === "KeyO" && !event.repeat) zoomRef.current = 1;
        if (event.code === "KeyR" && !event.repeat && training) {
          const ball = stateRef.current.ball;
          ball.x = 0;
          ball.y = 0;
          ball.vx = 0;
          ball.vy = 0;
          ball.spin = 0;
        }
        keysRef.current.add(event.code);
      }
    };
    const onUp = (event: KeyboardEvent) => {
      keysRef.current.delete(event.code);
      if (event.code === "Space") releaseKick();
    };
    const onBlur = () => {
      keysRef.current.clear();
      inputRef.current.x = 0;
      inputRef.current.y = 0;
      chargingRef.current = false;
      inputRef.current.charging = false;
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [game, beginCharge, releaseKick, togglePause, training]);

  useEffect(() => {
    const onPointerUp = () => releaseKick();
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [releaseKick]);

  useEffect(() => {
    gameAudio.preload();
    gameAudio.startMatch();
    gameAudio.stopMenu();
    if (!rendererRef.current) rendererRef.current = new GameRenderer();
    const svg = svgRef.current;
    if (!svg) return;
    rendererRef.current.mount(svg);
    let frame = 0;
    let lastTime = performance.now();
    let hudTime = lastTime;
    let fpsFrames = 0;
    let simSteps = 0;
    let simMsAcc = 0;
    let renderMsAcc = 0;
    let fpsWindowStart = lastTime;

    const STEP = 1 / 60;
    let acc = 0;

    const run = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.25);
      lastTime = now;
      fpsFrames += 1;

      if (now - fpsWindowStart >= 500) {
        const windowMs = Math.max(1, now - fpsWindowStart);
        const fps = Math.round((fpsFrames * 1000) / windowMs);
        const sim = Math.round((simSteps * 1000) / windowMs);
        const draw = Math.round((renderMsAcc / Math.max(1, fpsFrames)) * 10) / 10;
        const simMs = Math.round((simMsAcc / Math.max(1, simSteps)) * 100) / 100;
        fpsRef.current = fps;
        setMetrics({ ping: pingRef.current, fps, sim, draw, simMs });
        if (droppedRef.current > 0) {
          console.warn(`[FutBR:Perf] SIM descartou backlog ${droppedRef.current}x: física acima do teto por fatia.`);
          droppedRef.current = 0;
        }
        fpsFrames = 0;
        simSteps = 0;
        simMsAcc = 0;
        renderMsAcc = 0;
        fpsWindowStart = now;
      }

      const keys = keysRef.current;
      const touch = touchRef.current;
      const keysX = Number(keys.has("KeyD") || keys.has("ArrowRight")) - Number(keys.has("KeyA") || keys.has("ArrowLeft"));
      const keysY = Number(keys.has("KeyS") || keys.has("ArrowDown")) - Number(keys.has("KeyW") || keys.has("ArrowUp"));
      inputRef.current.x = touch.active ? touch.x : keysX;
      inputRef.current.y = touch.active ? touch.y : keysY;
      if (chargingRef.current) {
        const ratio = Math.min(1, (now - chargeStartedAtRef.current) / 750);
        inputRef.current.power = 0.3 + 0.7 * ratio;
        inputRef.current.charging = true;
      }

      const currentRoom = roomRef.current;
      const host = mode === "online" && currentRoom?.ownerId === playerId && !!ownerToken;
      const authoritative = mode === "bot" ? true : host;
      const canReplay = mode === "bot" || host;
      const deadBall = phaseRef.current === "board" || phaseRef.current === "replay";
      const fireGoal = (team: GameTeam) => {
        if (!canReplay || phaseRef.current !== "play") return;
        const st = stateRef.current;
        const goalAt = st.elapsed;
        applyGoal(st, team);
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) traumaRef.current = 1;
        const kept = bufferRef.current.filter((item) => item.t >= goalAt - 4);
        const usable = kept.length > 1 ? kept : bufferRef.current.slice(-30);
        const span = usable.length > 1 ? usable[usable.length - 1].t - usable[0].t : 1;
        const duration = Math.max(1, Math.min(5, span));
        st.freeze = Math.max(st.freeze, 1.9 + duration);
        pendingGoalRef.current = { team };
        replayRef.current = { frames: usable, startT: usable[0]?.t ?? goalAt, duration, index: 0 };
        replayTRef.current = 0;
        phaseRef.current = "board";
        boardUntilRef.current = now + 1800;
      };
      const stepOptions = {
        authoritative,
        deferGoal: canReplay,
        onGoal: fireGoal,
        onCross: () => {
          if (canReplay) gameAudio.play("net", 1);
        },
      };

      const localId = mode === "bot" ? "local" : (playerId ?? "");

      const st = stateRef.current;
      const fw = st.field.w;
      const fh = st.field.h;
      const zoom = followCameraZoom(fw, fh) * zoomRef.current;
      // Câmera que segue o jogador local: o centro persegue a posição dele
      // com suavização e fica limitado ao estádio para não mostrar área vazia.
      const camBounds = stadiumBounds(fw, fh);
      const camMaxX = Math.max(0, camBounds.halfW - VIEW_WIDTH / 2 / zoom);
      const camMaxY = Math.max(0, camBounds.halfH - VIEW_HEIGHT / 2 / zoom);
      const drawFrame = (snapshot: GameSnapshot) => {
        const follower = snapshot.players.find((actor) => actor.id === localId);
        const targetX = Math.max(-camMaxX, Math.min(camMaxX, follower?.x ?? 0));
        const targetY = Math.max(-camMaxY, Math.min(camMaxY, follower?.y ?? 0));
        const damp = 1 - Math.exp(-Math.min(dt, 0.05) * 8);
        camRef.current.x += (targetX - camRef.current.x) * damp;
        camRef.current.y += (targetY - camRef.current.y) * damp;
        const cam = { x: camRef.current.x, y: camRef.current.y, zoom };
        if (traumaRef.current > 0 && phaseRef.current !== "replay") {
          traumaRef.current = Math.max(0, traumaRef.current - dt * 1.4);
          const shove = traumaRef.current * traumaRef.current * 14;
          cam.x += shove * (Math.random() * 2 - 1);
          cam.y += shove * (Math.random() * 2 - 1);
        }
        rendererRef.current?.draw(snapshot, {
          localPlayerId: localId,
          cam,
          now: now / 1000,
        });
      };

      if (pausedRef.current) {
        drawFrame(stateRef.current);
        frame = requestAnimationFrame(run);
        return;
      }

      acc = Math.min(acc + dt, 0.25);
      let steps = 0;
      const tSim0 = performance.now();
      if (!countdownFrozen.current) {
        while (acc >= STEP && steps < 4) {
          if (mode === "bot") {
            stepGame(stateRef.current, deadBall ? {} : { local: inputRef.current }, lastKicksRef.current, STEP, stepOptions);
          } else if (mode === "online" && playerId && currentRoom?.status === "playing") {
            if (host) updateOnlineRoster(stateRef.current, currentRoom.players);
            stepGame(
              stateRef.current,
              deadBall ? {} : { ...remoteInputsRef.current, [playerId]: inputRef.current },
              lastKicksRef.current,
              STEP,
              stepOptions,
            );
            if (!host) {
              reconcileAuthoritativeState(stateRef.current, targetRef.current, playerId, STEP);
              if (targetRef.current) {
                netStatsRef.current.driftMs = Math.round((stateRef.current.elapsed - targetRef.current.elapsed) * 1000);
              }
            }
          } else {
            break;
          }
          acc -= STEP;
          steps += 1;
        }
        if (steps === 4) {
          acc = 0;
          droppedRef.current += 1;
        }
        simMsAcc += performance.now() - tSim0;
        simSteps += steps;
      } else {
        acc = 0;
      }

      const tRender0 = performance.now();

      if (phaseRef.current === "play" && !countdownFrozen.current) {
        const snapshot = stateRef.current;
        bufferRef.current.push({
          t: snapshot.elapsed,
          players: snapshot.players.map((actor) => ({ ...actor })),
          ball: { ...snapshot.ball },
        });
        while (
          bufferRef.current.length > 720
          || (bufferRef.current.length > 60 && bufferRef.current[0].t < snapshot.elapsed - 12)
        ) {
          bufferRef.current.shift();
        }
      }

      if (phaseRef.current === "board" && now >= boardUntilRef.current && replayRef.current) {
        phaseRef.current = "replay";
        replayTRef.current = 0;
        setReplayBadge(true);
      }

      if (phaseRef.current === "replay" && replayRef.current) {
        const replay = replayRef.current;
        replayTRef.current += dt;
        const target = replay.startT + replayTRef.current;
        while (replay.index < replay.frames.length - 1 && replay.frames[replay.index + 1].t <= target) {
          replay.index += 1;
        }
        if (replayTRef.current >= replay.duration) {
          finishReplay();
          drawFrame(stateRef.current);
        } else {
          const replayFrame = replay.frames[replay.index];
          drawFrame({ ...stateRef.current, players: replayFrame.players, ball: replayFrame.ball });
        }
      } else {
        drawFrame(stateRef.current);
      }

      {
        const sim = stateRef.current;
        const ball = sim.ball;
        const prev = prevBallRef.current;
        const prevSpeed = Math.sqrt(prev.vx * prev.vx + prev.vy * prev.vy);
        const curSpeed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        if (curSpeed - prevSpeed > 250) {
          gameAudio.play("kick", curSpeed / 700);
        } else if (curSpeed > 120 && ((prev.vx > 0) !== (ball.vx > 0) || (prev.vy > 0) !== (ball.vy > 0))) {
          gameAudio.play("wall", curSpeed / 800);
        }
        if (curSpeed > 180 && now - postSfxAtRef.current > 400) {
          const hw = sim.field.w / 2;
          const mouth = goalMouth(hw);
          const postHalf = goalHalfFor(sim.field.w);
          for (const px of [-mouth, mouth]) {
            for (const py of [-postHalf, postHalf]) {
              const pdx = ball.x - px;
              const pdy = ball.y - py;
              if (pdx * pdx + pdy * pdy < 30 * 30) {
                postSfxAtRef.current = now;
                gameAudio.play("post", 1);
              }
            }
          }
        }
        prevBallRef.current = { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy };
      }
      renderMsAcc += performance.now() - tRender0;

      const scores = stateRef.current.score;
      const totalGoals = scores.blue + scores.orange;
      if (totalGoals < lastGoalCountRef.current) {
        lastGoalCountRef.current = totalGoals;
        goalUntilRef.current = 0;
        setGoalNotice(null);
        phaseRef.current = "play";
        pendingGoalRef.current = null;
        bufferRef.current = [];
        replayRef.current = null;
        setReplayBadge(false);
      } else if (totalGoals > lastGoalCountRef.current) {
        lastGoalCountRef.current = totalGoals;
        if (stateRef.current.freeze > 0) {
          const team = scores.blue > hudScoreRef.current.blue ? "blue" : "orange";
          goalUntilRef.current = now + 1600;
          setGoalNotice({ team, blue: scores.blue, orange: scores.orange, id: totalGoals });
          gameAudio.play("goal", 1);
        }
      }
      hudScoreRef.current = { blue: scores.blue, orange: scores.orange };

      if (goalUntilRef.current > 0 && now >= goalUntilRef.current) {
        goalUntilRef.current = 0;
        setGoalNotice(null);
      }

      if (now - hudTime > 180) {
        const state = stateRef.current;
        setHud({ blue: state.score.blue, orange: state.score.orange, elapsed: state.elapsed, winner: state.winner, flags: state.flags });
        const target = TARGET_SCORE;
        const matchPoint = !state.winner && state.score.blue === state.score.orange && state.score.blue === target - 1;
        if (matchPoint && !matchPointRef.current) {
          matchPointRef.current = true;
          gameAudio.startStomps();
        } else if (!matchPoint && matchPointRef.current) {
          matchPointRef.current = false;
          gameAudio.stopStomps();
        }
        hudTime = now;
      }

      frame = requestAnimationFrame(run);
    };

    frame = requestAnimationFrame(run);
    return () => {
      cancelAnimationFrame(frame);
      gameAudio.stopMatch();
      gameAudio.stopStomps();
    };
  }, [game, mode, playerId, ownerToken, finishReplay, countdownFrozen]);

  const acceptTarget = useCallback(
    (snapshot: GameSnapshot, hard = false) => {
      const current = targetRef.current;
      const restarted = !!current && snapshot.elapsed + 1 < current.elapsed;
      if (!hard && !restarted && snapshot.revision < targetRevisionRef.current) return;
      targetRevisionRef.current = snapshot.revision;
      targetRef.current = snapshot;

      if (hard || restarted || !hasAuthoritativeRef.current) {
        const firstEver = !hasAuthoritativeRef.current;
        stateRef.current = {
          ...snapshot,
          players: snapshot.players.map((actor) => ({ ...actor })),
          ball: { ...snapshot.ball },
          score: { ...snapshot.score },
        };
        hasAuthoritativeRef.current = true;
        if (firstEver) {
          if (snapshot.elapsed > 5) cancelCountdown();
          else startCountdown(600);
        }
        console.info(
          `[FutBR:Match] Estado autoritativo adotado (rev=${snapshot.revision}, relógio=${snapshot.elapsed.toFixed(2)}s${hard ? ", adoção dura" : ""}).`,
        );
      }
    },
    [cancelCountdown, startCountdown],
  );

  const resync = useCallback(
    async (hard = false): Promise<boolean> => {
      if (mode !== "online" || !roomId || !playerId) return false;

      const startedAt = performance.now();
      try {
        const response = await fetch(`/api/games/rooms/${roomId}/state?game=${game}`, { cache: "no-store" });
        pingRef.current = Math.max(0, Math.round(performance.now() - startedAt));

        if (response.status === 404) {
          console.warn(`[FutBR:HTTP] GET /state retornou 404 — sala ${roomId} não existe mais.`);
          onRoomUpdate(null);
          return false;
        }

        const state = await readResponse<{ room: GameRoom; snapshot: GameSnapshot | null; inputs: Record<string, GameInput> }>(
          response,
          `GET /api/games/rooms/${roomId}/state`,
        );
        roomRef.current = state.room;
        onRoomUpdate(state.room);
        remoteInputsRef.current = state.inputs;

        const host = state.room.ownerId === playerId && !!ownerToken;
        if (!host && state.room.status === "playing" && state.snapshot) {
          acceptTarget(state.snapshot, hard);
        }

        setNetworkError("");
        return true;
      } catch (error) {
        setNetworkError(error instanceof Error ? error.message : "Conexão indisponível.");
        return false;
      }
    },
    [game, mode, roomId, playerId, ownerToken, onRoomUpdate, acceptTarget],
  );

  // Via rápida SpacetimeDB WS para inputs/snapshots; HTTP continua persistindo no Redis como fallback.
  useEffect(() => {
    if (mode !== "online" || !roomId || !playerId || !SpacetimeRoomTransport.available()) return;
    const transport = new SpacetimeRoomTransport();
    spacetimeRef.current = transport;
    let disposed = false;
    const timer = setInterval(() => {
      if (!disposed) setWsLive(transport.status === "connected");
    }, 1000);
    void transport.connect(roomId, playerId).then((channel) => {
      if (disposed || !channel) return;
      transport.onSnapshot((snapshot) => {
        const current = roomRef.current;
        const host = current?.ownerId === playerId;
        if (!host && current?.status === "playing") {
          netStatsRef.current.snapshots += 1;
          acceptTarget(snapshot);
        }
      });
      transport.onInput((id, remoteInput) => {
        remoteInputsRef.current[id] = remoteInput;
      });
      setWsLive(true);
    });
    return () => {
      disposed = true;
      clearInterval(timer);
      transport.close();
      if (spacetimeRef.current === transport) spacetimeRef.current = null;
    };
  }, [mode, roomId, playerId, game, acceptTarget]);

  useEffect(() => {
    if (mode !== "online" || !roomId || !playerId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let inputInFlight = 0;
    let snapshotInFlight = 0;
    let lastInputJson: string | null = null;
    const TICK_MS = 50;
    const MAX_IN_FLIGHT = 3;
    const PERSIST_INPUT_MS = 250;
    const PERSIST_SNAPSHOT_MS = 300;

    const post = async (payload: { action: string } & Record<string, unknown>) => {
      const startedAt = performance.now();
      try {
        const response = await fetch(`/api/games/rooms/${roomId}/state`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          cache: "no-store",
        });
        const sample = Math.max(0, Math.round(performance.now() - startedAt));
        pingRef.current = Math.round(pingRef.current ? pingRef.current * 0.6 + sample * 0.4 : sample);
        if (response.status === 404) {
          console.warn(`[FutBR:HTTP] POST /state (${payload.action}) retornou 404 — encerrando sessão na sala ${roomId}.`);
          active = false;
          onRoomUpdate(null);
          return;
        }
        if (!response.ok) {
          let detail = `Erro HTTP ${response.status}`;
          try {
            const errJson = (await response.json()) as ApiErrorBody;
            detail = errJson.reason ? `${errJson.error ?? detail} (${errJson.reason})` : (errJson.error ?? detail);
          } catch {
            // resposta sem JSON
          }
          const now = performance.now();
          if (now - lastWriteLogRef.current > 2000) {
            lastWriteLogRef.current = now;
            console.error(`[FutBR:HTTP] POST /api/games/rooms/${roomId}/state (${payload.action}) falhou (status=${response.status}): ${detail}`);
          }
          if (active) setNetworkError(detail);
          return;
        }
        if (active) setNetworkError("");
      } catch (error) {
        const now = performance.now();
        if (now - lastWriteLogRef.current > 2000) {
          lastWriteLogRef.current = now;
          console.error(`[FutBR:HTTP] Exceção de rede em POST /state (${payload.action}, sala=${roomId}):`, error);
        }
        if (active) setNetworkError(error instanceof Error ? error.message : "Conexão indisponível.");
      }
    };

    const tick = () => {
      if (!active) return;
      const now = performance.now();
      const currentRoom = roomRef.current;
      const host = currentRoom?.ownerId === playerId && !!ownerToken;
      const playing = currentRoom?.status === "playing";
      const transport = spacetimeRef.current;
      const wsConnected = !!transport && transport.status === "connected";
      const stats = netStatsRef.current;

      const inputJson = JSON.stringify(inputRef.current);
      const inputChanged = inputJson !== lastInputJson;
      if (inputChanged) {
        lastInputJson = inputJson;
        stats.inputSends += 1;
        if (wsConnected) transport.sendInput(playerId, { ...inputRef.current });
        else if (inputInFlight < MAX_IN_FLIGHT) {
          inputInFlight += 1;
          void post({ game, playerId, action: "input", input: { ...inputRef.current } }).finally(() => {
            inputInFlight -= 1;
          });
        }
      }
      if (wsConnected && now - lastInputPersistAtRef.current >= PERSIST_INPUT_MS && inputInFlight < 1) {
        inputInFlight += 1;
        lastInputPersistAtRef.current = now;
        void post({ game, playerId, action: "input", input: { ...inputRef.current } }).finally(() => {
          inputInFlight -= 1;
        });
      }

      if (host && playing) {
        const snapshotCopy: GameSnapshot = {
          ...stateRef.current,
          players: stateRef.current.players.map((actor) => ({ ...actor })),
          ball: { ...stateRef.current.ball },
          score: { ...stateRef.current.score },
        };
        stats.snapshotSends += 1;
        if (wsConnected) {
          wsSnapTickRef.current += 1;
          if (wsSnapTickRef.current % 2 === 0) transport.sendSnapshot(snapshotCopy);
          if (now - lastSnapshotPersistAtRef.current >= PERSIST_SNAPSHOT_MS && snapshotInFlight < 1) {
            snapshotInFlight += 1;
            lastSnapshotPersistAtRef.current = now;
            void post({ game, playerId, ownerToken, action: "snapshot", snapshot: snapshotCopy }).finally(() => {
              snapshotInFlight -= 1;
            });
          }
        } else if (snapshotInFlight < MAX_IN_FLIGHT) {
          snapshotInFlight += 1;
          void post({ game, playerId, ownerToken, action: "snapshot", snapshot: snapshotCopy }).finally(() => {
            snapshotInFlight -= 1;
          });
        }
      }

      if (stats.lastDiag === 0) stats.lastDiag = now;
      const diagWindow = now - stats.lastDiag;
      if (diagWindow >= 4000) {
        const via = wsConnected ? "ws" : "http";
        console.info(
          `[FutBR:Net] sala=${roomId} via=${via} post=${pingRef.current}ms fps=${Math.round(fpsRef.current)} inputs=${Math.round((stats.inputSends * 1000) / diagWindow)}/s publicados=${Math.round((stats.snapshotSends * 1000) / diagWindow)}/s recebidos=${Math.round((stats.snapshots * 1000) / diagWindow)}/s atraso=${stats.driftMs}ms host=${host ? "sim" : "não"}`,
        );
        stats.inputSends = 0;
        stats.snapshotSends = 0;
        stats.snapshots = 0;
        stats.lastDiag = now;
      }

      timer = setTimeout(tick, TICK_MS);
    };

    tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [game, mode, roomId, playerId, ownerToken, onRoomUpdate]);

  // Sondagem HTTP de leitura: ativa somente quando o WS do SpacetimeDB não está conectado.
  useEffect(() => {
    if (mode !== "online" || !roomId || !playerId || wsLive) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;

    const read = async () => {
      if (!active) return;
      const ok = await resync();
      if (active) timer = setTimeout(read, ok ? 200 : 1000);
    };

    void read();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [game, mode, roomId, playerId, wsLive, resync]);

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    event.currentTarget.focus();
    gameAudio.ensure();
    if (phaseRef.current === "replay") {
      finishReplay();
      return;
    }
    if (event.button !== 0) return;
    beginCharge();
  };

  const onPointerUp = () => {
    releaseKick();
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement === boardRef.current) await document.exitFullscreen();
      else await boardRef.current?.requestFullscreen();
    } catch {
      setNetworkError("Tela cheia indisponível neste navegador.");
    }
  };

  const toggleMute = () => {
    const next = !muted;
    gameAudio.setMuted(next);
    setMuted(next);
    if (!next) gameAudio.ensure();
  };

  const time = `${String(Math.floor(hud.elapsed / 60)).padStart(2, "0")}:${String(Math.floor(hud.elapsed % 60)).padStart(2, "0")}`;
  const targetScore = TARGET_SCORE;
  const pingTone = metrics.ping < 80 ? "ok" : metrics.ping < 180 ? "mid" : "bad";
  const fpsTone = metrics.fps > 55 ? "ok" : metrics.fps > 35 ? "mid" : "bad";
  const simTone = metrics.sim >= 55 ? "ok" : "bad";

  return (
    <div ref={boardRef} className="game-board-wrap">
      <div className="game-board-hud">
        <button type="button" className="game-hud-exit" onClick={onExit} title="Sair da partida">
          <ArrowLeft size={14} /> <span>Sair</span>
        </button>

        <div className="game-scoreboard">
          <div className="game-score-team">
            <Image src={`/games/flags/4x3/${hud.flags.blue}.svg`} alt="" width={22} height={16} className="game-hud-flag" />
            <span className="game-score-name">{teamNameCap("blue")}</span>
            <strong>{hud.blue}</strong>
          </div>
          <div className="game-clock" aria-label={`Tempo ${time}`}>
            <span>{time}</span>
            <small>até {targetScore}</small>
          </div>
          <div className="game-score-team away">
            <strong>{hud.orange}</strong>
            <span className="game-score-name">{teamNameCap("orange")}</span>
            <Image src={`/games/flags/4x3/${hud.flags.orange}.svg`} alt="" width={22} height={16} className="game-hud-flag" />
          </div>
        </div>

        <div className="game-hud-tools">
          <button
            type="button"
            className={`game-fullscreen-button${showTelemetry ? " is-active" : ""}`}
            onClick={() => setShowTelemetry((v) => !v)}
            aria-label={showTelemetry ? "Ocultar telemetria" : "Mostrar telemetria"}
            title={showTelemetry ? "Ocultar telemetria" : "Telemetria"}
          >
            <Activity size={14} />
          </button>
          <button
            type="button"
            className="game-fullscreen-button"
            onClick={toggleMute}
            aria-label={muted ? "Ativar som" : "Silenciar"}
            title={muted ? "Ativar som" : "Silenciar"}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            className="game-fullscreen-button"
            onClick={() => void toggleFullscreen()}
            aria-label={isFullscreen ? "Sair da tela cheia" : "Colocar jogo em tela cheia"}
            title={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </div>

      <div className="game-canvas-shell">
        {showTelemetry && (
          <div className="game-net-hud" role="status" aria-label="Desempenho e conexão">
            {mode === "online" && <span className="game-net-hud-mode">{!roomId || !playerId ? "Preparando…" : transportText(wsLive)}</span>}
            {mode === "online" && <span className={`game-net-hud-${pingTone}`}><i aria-hidden="true" />{metrics.ping}ms</span>}
            <span className={`game-net-hud-${simTone}`}><i aria-hidden="true" />sim {metrics.sim}</span>
            <span className={`game-net-hud-${fpsTone}`}><i aria-hidden="true" />fps {metrics.fps}</span>
          </div>
        )}

        {replayBadge && (
          <button type="button" className="game-replay-badge" onClick={() => finishReplay()}>
            <strong>Replay</strong> · clique para pular
          </button>
        )}

        <CountdownOverlay value={countValue} />

        {paused && (
          <div className="game-modal-overlay" role="dialog" aria-label="Jogo pausado">
            <strong>Jogo pausado</strong>
            <p>Aperte P ou escolha uma opção abaixo.</p>
            <div className="game-modal-actions">
              <button type="button" className="game-primary-button" onClick={togglePause}><Play size={14} /> Continuar</button>
              <button type="button" className="game-secondary-button" onClick={restartMatch}><RefreshCcw size={14} /> Reiniciar</button>
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          tabIndex={0}
          className="game-canvas"
          role="img"
          aria-label="FutBR: use WASD ou setas para mover, clique ou Espaço para carregar e soltar para finalizar, scroll para zoom e O para resetar o zoom"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(event) => event.preventDefault()}
        />

        <TouchControls touchRef={touchRef} onKickStart={beginCharge} onKickEnd={releaseKick} />

        {mode === "online" && room?.status === "waiting" && (
          <div className="game-waiting">
            {isHost ? "Convide jogadores e clique em Iniciar partida." : "Aguardando o dono iniciar a partida."}
          </div>
        )}

        {goalNotice && (
          <div key={goalNotice.id} className="game-goal-overlay" role="status">
            <span>GOOOL</span>
            <strong className="game-goal-score">
              <Image src={`/games/flags/4x3/${hud.flags.blue}.svg`} alt="" width={36} height={27} className="goal-flag" />
              <em className={goalNotice.team === "blue" ? "goal-scorer" : undefined}>{teamNameCap("blue")}</em>
              {goalNotice.blue} <i>X</i> {goalNotice.orange}
              <em className={goalNotice.team === "orange" ? "goal-scorer" : undefined}>{teamNameCap("orange")}</em>
              <Image src={`/games/flags/4x3/${hud.flags.orange}.svg`} alt="" width={36} height={27} className="goal-flag" />
            </strong>
            <small>Equipe {teamName(goalNotice.team)} marcou</small>
          </div>
        )}

        {hud.winner && !goalNotice && (
          <div className="game-modal-overlay" role="dialog" aria-label="Fim da partida">
            <span className="game-overline">Fim de jogo</span>
            <strong>Equipe {teamName(hud.winner)} venceu!</strong>
            <p>Placar final: {teamNameCap("blue")} {hud.blue} × {hud.orange} {teamNameCap("orange")}</p>
            <div className="game-modal-actions">
              {mode === "bot" && (
                <button type="button" className="game-primary-button" onClick={restartMatch}>
                  <RefreshCcw size={14} /> Jogar novamente
                </button>
              )}
              <button type="button" className="game-secondary-button" onClick={onExit}>
                <ArrowLeft size={14} /> Voltar
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="game-board-footer">
        <span className="game-controls-hint">
          WASD / Setas mover · Segure clique ou Espaço para chutar · Scroll zoom · O resetar
          {training ? " · R bola ao centro" : ""}
          {mode === "bot" ? " · P pausar" : ""}
        </span>
        {mode === "bot" && (
          <span className="game-board-footer-right">
            <button type="button" onClick={restartMatch} title="Reiniciar partida">
              <RefreshCcw size={14} /> Reiniciar
            </button>
            <button type="button" onClick={togglePause} title={paused ? "Continuar (P)" : "Pausar (P)"}>
              {paused ? <Play size={14} /> : <Pause size={14} />} {paused ? "Continuar" : "Pausar"}
            </button>
          </span>
        )}
      </div>
      {networkError && (
        <div className="game-net-banner" role="alert">
          <span>{networkError}</span>
          {mode === "online" && (
            <button type="button" onClick={() => void resync(true)}>
              <RefreshCcw size={13} /> Ressincronizar
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function GameExperience({ game }: { game: GameId }) {
  const [mode, setMode] = useState<"bot" | "online">("bot");
  const [bots, setBots] = useState<BotCounts>({ blue: 1, orange: 2, difficulty: "normal" });
  const [fieldTheme, setFieldTheme] = useState<FieldTheme>(() => normalizeFieldTheme(DEFAULT_FIELD_THEME));
  const [training, setTraining] = useState(false);
  const [name, setName] = useState(() => (typeof window === "undefined" ? "" : (sessionStorage.getItem("pedro-games-name") ?? "")));
  const [team, setTeam] = useState<GameTeam>("orange");
  const [roomCode, setRoomCode] = useState("");
  const [rooms, setRooms] = useState<GameRoom[]>([]);
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [ownerToken, setOwnerToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [futScreen, setFutScreen] = useState<"menu" | "setup" | "match" | "settings">("menu");
  const [returnScreen, setReturnScreen] = useState<"menu" | "setup">("menu");
  const [volume, setVolume] = useState(() => gameAudio.getVolume());
  const [audioMuted, setAudioMuted] = useState(() => gameAudio.isMuted());
  const onlineNameInputRef = useRef<HTMLInputElement | null>(null);
  const gamePath = "/futbr";

  const updateName = (value: string) => {
    setName(value);
    try {
      sessionStorage.setItem("pedro-games-name", value);
    } catch {
      // storage indisponível
    }
  };

  // Para toda a música e áudio ambiente ao sair do FutBR.
  useEffect(() => {
    return () => {
      gameAudio.stopMenu();
      gameAudio.stopMatch();
      gameAudio.stopStomps();
    };
  }, []);

  // Tema do menu toca nas telas fora da partida.
  useEffect(() => {
    if (room?.status === "playing" || futScreen === "match") {
      gameAudio.stopMenu();
      return;
    }
    if (futScreen === "menu" || futScreen === "settings" || futScreen === "setup") {
      gameAudio.preload();
      gameAudio.playMenu();
    }
  }, [futScreen, room]);

  // Auto-rejoin quando o usuário abre um link ?room=XXXXXXXX.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? "";
    if (!/^[A-Z0-9]{8}$/.test(requested)) return;
    const timer = setTimeout(async () => {
      console.info(`[FutBR:Room] Detectado link de sala ?room=${requested}`);
      setMode("online");
      setFutScreen("setup");
      setRoomCode(requested);
      const saved = sessionStorage.getItem(`pedro-games:${game}:${requested}`);
      if (!saved) return;
      try {
        const { playerId: savedId, ownerToken: savedToken } = JSON.parse(saved) as { playerId: string; ownerToken?: string };
        const response = await fetch(`/api/games/rooms/${requested}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ game, playerId: savedId, action: "heartbeat" }),
        });
        const data = await readResponse<RoomResponse>(response, `Rejoin heartbeat sala ${requested}`);
        if (!data.room.players.some((p) => p.id === savedId)) {
          sessionStorage.removeItem(`pedro-games:${game}:${requested}`);
          return;
        }
        console.info(`[FutBR:Room] Sessão restaurada na sala ${requested} (host=${Boolean(savedToken)}).`);
        setPlayerId(savedId);
        setOwnerToken(savedToken ?? null);
        setRoom(data.room);
      } catch {
        sessionStorage.removeItem(`pedro-games:${game}:${requested}`);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [game]);

  const loadRooms = useCallback(async () => {
    try {
      const response = await fetch(`/api/games/rooms?game=${game}`, { cache: "no-store" });
      const data = await readResponse<{ rooms: GameRoom[] }>(response, "GET /api/games/rooms");
      setRooms(data.rooms);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Salas indisponíveis.");
    }
  }, [game]);

  useEffect(() => {
    if (mode !== "online" || room || futScreen !== "setup") return;
    const first = setTimeout(() => void loadRooms(), 0);
    const interval = setInterval(() => void loadRooms(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [mode, room, futScreen, loadRooms]);

  // Heartbeat único: mais rápido no lobby (1,5s) e econômico durante o jogo (4s).
  const activeRoomId = room?.id;
  const waitingLobby = room?.status === "waiting";
  useEffect(() => {
    if (!activeRoomId || !playerId) return;
    const intervalMs = waitingLobby ? 1500 : 4000;
    const interval = setInterval(async () => {
      try {
        const response = await fetch(`/api/games/rooms/${activeRoomId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ game, playerId, action: "heartbeat" }),
        });
        if (response.status === 404) {
          console.warn(`[FutBR:Room] Heartbeat retornou 404 — sala ${activeRoomId} encerrada.`);
          setRoom(null);
          setPlayerId(null);
          setOwnerToken(null);
          setError("A sala expirou ou foi encerrada.");
          window.history.replaceState({}, "", gamePath);
          return;
        }
        const data = await readResponse<RoomResponse>(response, `POST /rooms/${activeRoomId} (heartbeat)`);
        setRoom(data.room);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Sala desconectada.");
      }
    }, intervalMs);
    return () => clearInterval(interval);
  }, [game, activeRoomId, playerId, waitingLobby]);

  const createRoom = async () => {
    if (name.trim().length < 2) {
      setError("Informe um nome com pelo menos dois caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      updateName(name.trim());
      const response = await fetch("/api/games/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game, name: name.trim(), fieldTheme: normalizeFieldTheme(fieldTheme) }),
      });
      const data = await readResponse<RoomResponse>(response, "POST /api/games/rooms (create)");
      console.info(`[FutBR:Room] Sala criada: ${data.room.id}, host=true`);
      setRoom(data.room);
      setPlayerId(data.playerId ?? null);
      setOwnerToken(data.ownerToken ?? null);
      if (data.playerId) {
        sessionStorage.setItem(
          `pedro-games:${game}:${data.room.id}`,
          JSON.stringify({ playerId: data.playerId, ownerToken: data.ownerToken }),
        );
      }
      window.history.replaceState({}, "", `${gamePath}?room=${data.room.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível criar a sala.");
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (id: string) => {
    const cleanId = id.trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(cleanId)) {
      setError("O código da sala precisa ter 8 caracteres.");
      return;
    }
    if (name.trim().length < 2) {
      setError("Informe um nome com pelo menos dois caracteres.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      updateName(name.trim());
      const freshId = crypto.randomUUID();
      const response = await fetch(`/api/games/rooms/${cleanId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game, name: name.trim(), playerId: freshId, action: "join", team }),
      });
      const data = await readResponse<RoomResponse>(response, `POST /rooms/${cleanId} (join)`);
      console.info(`[FutBR:Room] Entrou na sala ${cleanId}, time=${team}, host=false`);
      setRoom(data.room);
      setPlayerId(data.player?.id ?? freshId);
      setOwnerToken(null);
      sessionStorage.setItem(`pedro-games:${game}:${data.room.id}`, JSON.stringify({ playerId: data.player?.id ?? freshId }));
      window.history.replaceState({}, "", `${gamePath}?room=${data.room.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível entrar na sala.");
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = async () => {
    if (room && playerId) {
      console.info(`[FutBR:Room] Saindo da sala ${room.id}`);
      await fetch(`/api/games/rooms/${room.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game, playerId, ownerToken, action: "leave" }),
      }).catch(() => undefined);
      sessionStorage.removeItem(`pedro-games:${game}:${room.id}`);
    }
    window.history.replaceState({}, "", gamePath);
    setRoom(null);
    setPlayerId(null);
    setOwnerToken(null);
    setFutScreen("setup");
    void loadRooms();
  };

  const startRoom = async () => {
    if (!room || !playerId || !ownerToken) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/games/rooms/${room.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ game, playerId, ownerToken, action: "start" }),
      });
      const data = await readResponse<RoomResponse>(response, `POST /rooms/${room.id} (start)`);
      console.info(`[FutBR:Room] Partida iniciada na sala ${room.id}, jogadores=${data.room.players.length}`);
      setRoom(data.room);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar a partida.");
    } finally {
      setBusy(false);
    }
  };

  const copyRoomLink = async (id: string) => {
    try {
      await navigator.clipboard.writeText(`${location.origin}${gamePath}?room=${id}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Não foi possível copiar o link.");
    }
  };

  const copyRoomCode = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setError("Não foi possível copiar o código.");
    }
  };

  const onRoomUpdate = useCallback(
    (updated: GameRoom | null) => {
      setRoom(updated);
      if (!updated) {
        setPlayerId(null);
        setOwnerToken(null);
        setError("A sala expirou ou foi encerrada.");
        setFutScreen("setup");
        window.history.replaceState({}, "", gamePath);
      }
    },
    [gamePath],
  );

  const openSettings = (from: "menu" | "setup") => {
    gameAudio.ensure();
    setReturnScreen(from);
    setFutScreen("settings");
  };

  const maxPerTeam = 5;
  const screen = futScreen === "setup" && mode === "online" && room?.status === "playing" ? "match" : futScreen;
  const showSetup = screen === "setup";
  const showMatch = screen === "match";
  const activeBots: BotCounts = training ? { blue: 0, orange: 0, difficulty: "normal" } : bots;
  // Em salas online o campo é o escolhido pelo criador; no local vale o seletor.
  const canvasTheme = normalizeFieldTheme(mode === "online" && room?.fieldTheme ? room.fieldTheme : fieldTheme);
  const canvasThemeKey = `${canvasTheme.preset}:${canvasTheme.colorA}:${canvasTheme.colorB}`;

  const bluePlayers = room?.players.filter((p) => p.team === "blue") ?? [];
  const orangePlayers = room?.players.filter((p) => p.team === "orange") ?? [];
  const canStartRoom = bluePlayers.length > 0 && orangePlayers.length > 0;
  const validName = name.trim().length >= 2;

  const exitMatch = () => {
    gameAudio.ensure();
    if (mode === "online" && room) void leaveRoom();
    else setFutScreen("setup");
  };

  return (
    <main className={`game-experience game-futbr shell${showMatch ? " is-match" : ""}`}>
      {screen === "menu" && (
        <div className="futbr-shell">
          <div className="futbr-topbar">
            <Link href="/games" className="futbr-ghost-link">
              <ArrowLeft size={15} /> Voltar ao site
            </Link>
            <button type="button" className="futbr-ghost-link" onClick={() => openSettings("menu")}>
              <Settings size={15} /> Opções
            </button>
          </div>

          <section className="futbr-menu">
            <span className="futbr-flag-lg" role="img" aria-label="Bandeira do Brasil">
              <Image src="/games/flags/4x3/br.svg" alt="" width={64} height={43} />
            </span>
            <h1 className="futbr-logo">FutBR<span>.</span></h1>
            <p className="futbr-subtitle">Futebol brasileiro de arena: drible, carregue o chute e jogue até 5×5 contra bots ou online.</p>

            <label className="futbr-name-row">
              <span>Seu apelido em campo</span>
              <input
                value={name}
                maxLength={20}
                onChange={(event) => updateName(event.target.value)}
                placeholder="Como quer ser chamado?"
              />
            </label>

            <div className="futbr-mode-cards">
              <button
                type="button"
                className="futbr-mode-card is-primary"
                onClick={() => {
                  gameAudio.play("ui");
                  setMode("bot");
                  setError("");
                  setFutScreen("setup");
                }}
              >
                <span className="futbr-mode-icon"><Swords size={20} /></span>
                <span className="futbr-mode-copy">
                  <strong>Partida local</strong>
                  <small>Jogue contra bots ajustáveis ou no treino livre</small>
                </span>
                <ArrowRight size={18} />
              </button>

              <button
                type="button"
                className="futbr-mode-card"
                onClick={() => {
                  gameAudio.ensure();
                  setMode("online");
                  setError("");
                  setFutScreen("setup");
                }}
              >
                <span className="futbr-mode-icon"><Users size={20} /></span>
                <span className="futbr-mode-copy">
                  <strong>Multiplayer online</strong>
                  <small>Crie uma sala pública ou entre com código</small>
                </span>
                <ArrowRight size={18} />
              </button>
            </div>
          </section>
        </div>
      )}

      {screen === "settings" && (
        <div className="futbr-shell">
          <div className="futbr-topbar">
            <button type="button" className="futbr-ghost-link" onClick={() => setFutScreen(returnScreen)}>
              <ArrowLeft size={15} /> Voltar
            </button>
            <span className="futbr-mini-brand">FutBR<span>.</span></span>
          </div>

          <section className="futbr-menu futbr-settings-card">
            <span className="game-overline">Preferências</span>
            <h2 className="futbr-section-title">Áudio e perfil</h2>
            <div className="futbr-settings">
              <div className="futbr-toggle-row">
                <div>
                  <strong>Áudio do jogo</strong>
                  <small>{audioMuted ? "Silenciado em menus e partidas" : "Música, torcida e efeitos ativos"}</small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!audioMuted}
                  className={`futbr-toggle${!audioMuted ? " is-on" : ""}`}
                  onClick={() => {
                    const nextMuted = !audioMuted;
                    gameAudio.setMuted(nextMuted);
                    setAudioMuted(nextMuted);
                    if (!nextMuted) gameAudio.ensure();
                  }}
                >
                  <span className="futbr-toggle-track">
                    <span className="futbr-toggle-thumb" />
                  </span>
                  <span className="futbr-toggle-label">{audioMuted ? "OFF" : "ON"}</span>
                </button>
              </div>

              <label className="futbr-field">
                <span>Volume geral</span>
                <span className="futbr-range-row">
                  <input
                    className="futbr-range"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(volume * 100)}
                    style={{ "--range-pct": `${Math.round(volume * 100)}%` } as React.CSSProperties}
                    onChange={(event) => {
                      const next = Number(event.target.value) / 100;
                      gameAudio.setVolume(next);
                      setVolume(next);
                      if (next > 0 && audioMuted) {
                        gameAudio.setMuted(false);
                        setAudioMuted(false);
                      }
                    }}
                    aria-label="Volume do jogo"
                  />
                  <strong>{Math.round(volume * 100)}%</strong>
                </span>
              </label>

              <label className="futbr-field">
                <span>Seu apelido</span>
                <input
                  value={name}
                  maxLength={20}
                  onChange={(event) => updateName(event.target.value)}
                  placeholder="Como quer ser chamado?"
                />
              </label>

              <div className="futbr-settings-actions">
                <button type="button" className="game-secondary-button" onClick={() => { gameAudio.ensure(); gameAudio.testNarrations(); }}>
                  <Volume2 size={15} /> Testar narrações
                </button>
                <button type="button" className="game-primary-button" onClick={() => setFutScreen(returnScreen)}>
                  Salvar e voltar
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {showSetup && (
        <div className="futbr-shell">
          <div className="futbr-topbar">
            <button
              type="button"
              className="futbr-ghost-link"
              onClick={() => {
                if (room) void leaveRoom();
                setFutScreen("menu");
              }}
            >
              <ArrowLeft size={15} /> Menu
            </button>

            <div className="game-mode-switch" role="tablist" aria-label="Modo de jogo">
              <button
                role="tab"
                type="button"
                aria-selected={mode === "bot"}
                className={mode === "bot" ? "active" : ""}
                onClick={() => {
                  if (room) void leaveRoom();
                  setMode("bot");
                  setError("");
                }}
              >
                Local
              </button>
              <button
                role="tab"
                type="button"
                aria-selected={mode === "online"}
                className={mode === "online" ? "active" : ""}
                onClick={() => {
                  setMode("online");
                  setError("");
                }}
              >
                Online
              </button>
            </div>

            <button type="button" className="futbr-ghost-link" onClick={() => openSettings("setup")}>
              <Settings size={15} /> Opções
            </button>
          </div>

          {mode === "bot" ? (
            <section className="futbr-panel">
              <div className="futbr-panel-head">
                <div>
                  <span className="game-overline">Partida local</span>
                  <h2>{training ? "Treino livre" : "Configurar partida"}</h2>
                  <p>
                    {training
                      ? "Só você e a bola para praticar domínio, curvas e finalização. Aperte R para centralizar a bola."
                      : `Formação atual: ${bots.blue + 1}×${bots.orange} · IA ${difficultyLabel[bots.difficulty ?? "normal"]}.`}
                  </p>
                </div>

                <div className="futbr-toggle-inline">
                  <span>Treino livre</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={training}
                    aria-label="Alternar modo treino livre"
                    className={`futbr-toggle${training ? " is-on" : ""}`}
                    onClick={() => setTraining((prev) => !prev)}
                  >
                    <span className="futbr-toggle-track">
                      <span className="futbr-toggle-thumb" />
                    </span>
                    <span className="futbr-toggle-label">{training ? "ON" : "OFF"}</span>
                  </button>
                </div>
              </div>

              {!training && (
                <>
                  <div className="futbr-presets">
                    <span className="futbr-presets-label">Formação rápida</span>
                    <div className="futbr-preset-pills" role="group" aria-label="Formações rápidas">
                      {[
                        { label: "1×1", blue: 0, orange: 1 },
                        { label: "2×2", blue: 1, orange: 2 },
                        { label: "3×3", blue: 2, orange: 3 },
                        { label: "5×5", blue: 4, orange: 5 },
                      ].map((preset) => {
                        const active = bots.blue === preset.blue && bots.orange === preset.orange;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            className={`futbr-pill${active ? " is-active" : ""}`}
                            onClick={() => setBots((value) => ({ ...value, blue: preset.blue, orange: preset.orange }))}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="futbr-bot-grid">
                    <div className="futbr-field">
                      <span>Aliados no seu time</span>
                      <div className="futbr-stepper" role="group" aria-label="Aliados no seu time">
                        <button
                          type="button"
                          disabled={bots.blue <= 0}
                          aria-label="Diminuir aliados"
                          onClick={() => setBots((value) => ({ ...value, blue: Math.max(0, value.blue - 1) }))}
                        >
                          <Minus size={14} />
                        </button>
                        <div className="futbr-stepper-val">
                          <strong>{bots.blue}</strong>
                          <small>{bots.blue === 0 ? "só você" : bots.blue === 1 ? "bot aliado" : "bots aliados"}</small>
                        </div>
                        <button
                          type="button"
                          disabled={bots.blue >= 4}
                          aria-label="Aumentar aliados"
                          onClick={() => setBots((value) => ({ ...value, blue: Math.min(4, value.blue + 1) }))}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="futbr-field">
                      <span>Adversários</span>
                      <div className="futbr-stepper" role="group" aria-label="Adversários">
                        <button
                          type="button"
                          disabled={bots.orange <= 1}
                          aria-label="Diminuir adversários"
                          onClick={() => setBots((value) => ({ ...value, orange: Math.max(1, value.orange - 1) }))}
                        >
                          <Minus size={14} />
                        </button>
                        <div className="futbr-stepper-val">
                          <strong>{bots.orange}</strong>
                          <small>{bots.orange === 1 ? "adversário" : "adversários"}</small>
                        </div>
                        <button
                          type="button"
                          disabled={bots.orange >= 5}
                          aria-label="Aumentar adversários"
                          onClick={() => setBots((value) => ({ ...value, orange: Math.min(5, value.orange + 1) }))}
                        >
                          <Plus size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="futbr-field">
                      <span>Dificuldade da IA</span>
                      <div className="futbr-segmented" role="group" aria-label="Dificuldade da IA">
                        {(["easy", "normal", "hard"] as const).map((level) => (
                          <button
                            key={level}
                            type="button"
                            className={(bots.difficulty ?? "normal") === level ? "active" : ""}
                            onClick={() => setBots((value) => ({ ...value, difficulty: level }))}
                          >
                            {difficultyLabel[level]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}

              <div className="futbr-theme-row">
                <div className="futbr-theme-copy">
                  <span className="futbr-presets-label">Campo</span>
                  <p>Gramado clássico, quadra de futsal ou gramado com duas cores à sua escolha.</p>
                </div>
                <FieldThemePicker value={fieldTheme} onChange={setFieldTheme} label="Estilo" />
              </div>

              <div className="futbr-panel-footer">
                <button
                  type="button"
                  className="game-primary-button futbr-cta-wide"
                  onClick={() => {
                    gameAudio.ensure();
                    setFutScreen("match");
                  }}
                >
                  Entrar em campo <ArrowRight size={16} />
                </button>
              </div>
            </section>
          ) : !room ? (
            <section className="futbr-panel">
              <div className="futbr-panel-head">
                <div>
                  <span className="game-overline">Salas públicas</span>
                  <h2>Multiplayer online</h2>
                  <p>Crie uma sala para convidar amigos ou entre em uma partida aberta. Até 5 jogadores por equipe.</p>
                </div>
                <div className={`futbr-profile-chip${!validName ? " is-missing" : ""}`}>
                  <span>Jogando como {!validName ? "· obrigatório" : ""}</span>
                  <input
                    ref={onlineNameInputRef}
                    value={name}
                    maxLength={20}
                    onChange={(event) => updateName(event.target.value)}
                    placeholder="Digite seu apelido…"
                    aria-label="Seu nome nas salas"
                  />
                </div>
              </div>

              <div className="futbr-online-actions">
                <div className="futbr-action-box">
                  <strong>Nova sala</strong>
                  <p>Você entra como dono na equipe Verde e inicia quando todos estiverem prontos.</p>
                  <FieldThemePicker value={fieldTheme} onChange={setFieldTheme} label="Campo da sala" />
                  <button
                    type="button"
                    className="game-primary-button"
                    disabled={busy}
                    onClick={() => {
                      if (!validName) {
                        setError("Informe um apelido com pelo menos 2 caracteres para criar uma sala.");
                        onlineNameInputRef.current?.focus();
                        return;
                      }
                      void createRoom();
                    }}
                  >
                    {busy ? "Criando sala…" : "Criar sala"} <ArrowRight size={15} />
                  </button>
                </div>

                <div className="futbr-action-box">
                  <strong>Entrar com código</strong>
                  <p>Escolha seu time e informe o código de 8 caracteres da sala.</p>
                  <div className="futbr-join-row">
                    <input
                      value={roomCode}
                      maxLength={8}
                      onChange={(event) => setRoomCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && roomCode.length === 8 && validName && !busy) void joinRoom(roomCode);
                      }}
                      placeholder="XXXXXXXX"
                      aria-label="Código da sala"
                    />
                    <div className="futbr-team-switch" role="group" aria-label="Equipe ao entrar">
                      <button
                        type="button"
                        className={team === "blue" ? "is-green active" : "is-green"}
                        onClick={() => setTeam("blue")}
                      >
                        <i aria-hidden="true" /> {teamNameCap("blue")}
                      </button>
                      <button
                        type="button"
                        className={team === "orange" ? "is-yellow active" : "is-yellow"}
                        onClick={() => setTeam("orange")}
                      >
                        <i aria-hidden="true" /> {teamNameCap("orange")}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="game-secondary-button"
                      disabled={busy || roomCode.length !== 8}
                      onClick={() => {
                        if (!validName) {
                          setError("Informe um apelido com pelo menos 2 caracteres para entrar na sala.");
                          onlineNameInputRef.current?.focus();
                          return;
                        }
                        void joinRoom(roomCode);
                      }}
                    >
                      Entrar
                    </button>
                  </div>
                </div>
              </div>

              <div className="game-room-list-head">
                <strong>Salas abertas ({rooms.length})</strong>
                <button type="button" onClick={() => void loadRooms()}>
                  <RefreshCcw size={14} /> Atualizar
                </button>
              </div>

              <div className="game-room-list">
                {rooms.length ? (
                  rooms.map((entry) => {
                    const greenCount = entry.players.filter((p) => p.team === "blue").length;
                    const yellowCount = entry.players.filter((p) => p.team === "orange").length;
                    return (
                      <div className="game-room-card" key={entry.id}>
                        <div>
                          <span className="game-room-code">
                            #{entry.id} · {entry.status === "playing" ? "Em andamento" : "Aguardando"}
                          </span>
                          <strong>{entry.players[0]?.name ?? "Sala pública"}</strong>
                          <small className="futbr-room-counts">
                            <span>Verde {greenCount}/{maxPerTeam}</span>
                            <span>Amarelo {yellowCount}/{maxPerTeam}</span>
                          </small>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (!validName) {
                              setError("Informe um apelido com pelo menos 2 caracteres para entrar na sala.");
                              onlineNameInputRef.current?.focus();
                              return;
                            }
                            void joinRoom(entry.id);
                          }}
                        >
                          Entrar ({teamNameCap(team)})
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <p className="game-empty-state">Nenhuma sala aberta no momento. Crie uma nova acima para jogar.</p>
                )}
              </div>

              {error && (
                <p role="alert" className="game-error">
                  {error}
                </p>
              )}
            </section>
          ) : (
            <section className="futbr-panel">
              <div className="game-active-heading">
                <div>
                  <span className="game-overline">
                    Lobby da sala · {room.status === "waiting" ? (canStartRoom ? "Pronto para iniciar" : "Aguardando jogadores") : "Em andamento"}
                  </span>
                  <h2>#{room.id}</h2>
                  <p>{room.status === "waiting" ? "Compartilhe o código ou o link e aguarde pelo menos um jogador em cada lado." : "Partida em andamento."}</p>
                  <span className="futbr-room-theme">
                    <FieldThemePreview value={room.fieldTheme ?? DEFAULT_FIELD_THEME} />
                    Campo: {fieldThemeLabel(room.fieldTheme ?? DEFAULT_FIELD_THEME)}
                  </span>
                </div>
                <div className="game-room-actions">
                  <button type="button" className="game-secondary-button" onClick={() => void copyRoomCode(room.id)}>
                    {copiedCode ? <Check size={14} /> : <Hash size={14} />} {copiedCode ? "Código copiado!" : "Copiar código"}
                  </button>
                  <button type="button" className="game-secondary-button" onClick={() => void copyRoomLink(room.id)}>
                    {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Link copiado!" : "Copiar link"}
                  </button>
                  <button type="button" className="game-secondary-button" onClick={() => void leaveRoom()}>
                    Sair da sala
                  </button>
                </div>
              </div>

              <div className="game-roster">
                <div className="is-green">
                  <strong>
                    Equipe {teamNameCap("blue")} ({bluePlayers.length}/{maxPerTeam})
                  </strong>
                  {bluePlayers.length ? (
                    bluePlayers.map((p) => (
                      <span key={p.id}>
                        {p.name}
                        {p.id === playerId ? " (você)" : ""}
                        {p.id === room.ownerId ? " · dono" : ""}
                      </span>
                    ))
                  ) : (
                    <small>Nenhum jogador neste lado</small>
                  )}
                </div>
                <div className="is-yellow">
                  <strong>
                    Equipe {teamNameCap("orange")} ({orangePlayers.length}/{maxPerTeam})
                  </strong>
                  {orangePlayers.length ? (
                    orangePlayers.map((p) => (
                      <span key={p.id}>
                        {p.name}
                        {p.id === playerId ? " (você)" : ""}
                        {p.id === room.ownerId ? " · dono" : ""}
                      </span>
                    ))
                  ) : (
                    <small>Nenhum jogador neste lado</small>
                  )}
                </div>
              </div>

              {room.status === "waiting" && (
                <div className="game-start-row">
                  {room.ownerId === playerId && ownerToken ? (
                    <>
                      <span>{canStartRoom ? "Equipes prontas para começar." : "Aguardando ao menos 1 jogador em cada equipe."}</span>
                      <button
                        type="button"
                        disabled={busy || !canStartRoom}
                        onClick={() => void startRoom()}
                        className="game-primary-button"
                      >
                        Iniciar partida <ArrowRight size={15} />
                      </button>
                    </>
                  ) : (
                    <span>Aguardando o dono da sala iniciar a partida…</span>
                  )}
                </div>
              )}

              {error && (
                <p role="alert" className="game-error">
                  {error}
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {showMatch && (mode === "bot" || room) && (
        <GameCanvas
          key={`${game}-${mode}-${activeBots.blue}-${activeBots.orange}-${activeBots.difficulty ?? "normal"}-${room?.id ?? "local"}-${canvasThemeKey}`}
          game={game}
          mode={mode}
          training={training}
          bots={activeBots}
          room={room}
          playerId={playerId}
          ownerToken={ownerToken}
          fieldTheme={canvasTheme}
          onRoomUpdate={onRoomUpdate}
          onExit={exitMatch}
        />
      )}
    </main>
  );
}
