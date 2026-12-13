import { NextRequest, NextResponse, after } from "next/server";
import { acceptGameInput, acceptGameSnapshot, gameFromString, getGameRoomState } from "@/lib/games";
import { isSameOrigin } from "@/lib/request-security";
import type { GameInput, GameSnapshot } from "@/lib/game-engine";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

function failure(error: unknown, context: { roomId: string; method: string; action?: string }) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[API:RoomState] ${context.method} room=${context.roomId} action=${context.action ?? "-"} failed:`, error);
  if (message === "STORAGE_NOT_CONFIGURED") return NextResponse.json({ error: "Redis não configurado.", code: "STORAGE_NOT_CONFIGURED" }, { status: 503 });
  if (message === "NOT_FOUND") return NextResponse.json({ error: "Sala indisponível ou expirada.", code: "NOT_FOUND" }, { status: 404 });
  if (message === "NOT_HOST") return NextResponse.json({ error: "Apenas o criador pode atualizar a partida.", code: "NOT_HOST" }, { status: 403 });
  return NextResponse.json({ error: "Não foi possível atualizar a partida.", code: "INTERNAL_ERROR" }, { status: 500 });
}

function validateInput(value: unknown): { ok: true; input: GameInput } | { ok: false; reason: string } {
  if (!value || typeof value !== "object") return { ok: false, reason: "input ausente ou não é objeto" };
  const raw = value as Record<string, unknown>;
  if (typeof raw.x !== "number" || !Number.isFinite(raw.x) || Math.abs(raw.x) > 1.001) return { ok: false, reason: `x inválido (${String(raw.x)})` };
  if (typeof raw.y !== "number" || !Number.isFinite(raw.y) || Math.abs(raw.y) > 1.001) return { ok: false, reason: `y inválido (${String(raw.y)})` };
  if (typeof raw.kickSeq !== "number" || !Number.isSafeInteger(raw.kickSeq) || raw.kickSeq < 0) return { ok: false, reason: `kickSeq inválido (${String(raw.kickSeq)})` };
  if (typeof raw.aimX !== "number" || !Number.isFinite(raw.aimX) || Math.abs(raw.aimX) > 5000) return { ok: false, reason: `aimX inválido (${String(raw.aimX)})` };
  if (typeof raw.aimY !== "number" || !Number.isFinite(raw.aimY) || Math.abs(raw.aimY) > 5000) return { ok: false, reason: `aimY inválido (${String(raw.aimY)})` };
  if (typeof raw.power !== "number" || !Number.isFinite(raw.power) || raw.power < 0 || raw.power > 1.001) return { ok: false, reason: `power inválido (${String(raw.power)})` };
  if (typeof raw.spin !== "boolean") return { ok: false, reason: `spin inválido (${typeof raw.spin})` };
  if (typeof raw.charging !== "boolean") return { ok: false, reason: `charging inválido (${typeof raw.charging})` };

  return {
    ok: true,
    input: {
      x: Math.max(-1, Math.min(1, raw.x)),
      y: Math.max(-1, Math.min(1, raw.y)),
      kickSeq: raw.kickSeq,
      aimX: raw.aimX,
      aimY: raw.aimY,
      power: Math.max(0, Math.min(1, raw.power)),
      spin: raw.spin,
      charging: raw.charging,
    },
  };
}

function validateSnapshot(value: unknown, game: string): { ok: true; snapshot: GameSnapshot } | { ok: false; reason: string } {
  if (!value || typeof value !== "object") return { ok: false, reason: "snapshot ausente ou não é objeto" };
  const snapshot = value as Record<string, unknown>;
  if (snapshot.game !== game) return { ok: false, reason: `snapshot.game divergente (${String(snapshot.game)} !== ${game})` };
  if (!Array.isArray(snapshot.players) || snapshot.players.length > 10) return { ok: false, reason: `snapshot.players inválido (length=${Array.isArray(snapshot.players) ? snapshot.players.length : "n/a"})` };
  if (!snapshot.ball || typeof snapshot.ball !== "object") return { ok: false, reason: "snapshot.ball ausente" };
  const ball = snapshot.ball as Record<string, unknown>;
  if (![ball.x, ball.y, ball.vx, ball.vy].every((number) => typeof number === "number" && Number.isFinite(number) && Math.abs(number) < 5000)) {
    return { ok: false, reason: `snapshot.ball fora dos limites (x=${String(ball.x)}, y=${String(ball.y)}, vx=${String(ball.vx)}, vy=${String(ball.vy)})` };
  }
  for (let i = 0; i < snapshot.players.length; i += 1) {
    const player = snapshot.players[i];
    if (!player || typeof player !== "object") return { ok: false, reason: `players[${i}] não é objeto` };
    const actor = player as Record<string, unknown>;
    if (typeof actor.id !== "string" || actor.id.length > 64) return { ok: false, reason: `players[${i}].id inválido` };
    if (typeof actor.name !== "string" || actor.name.length > 20) return { ok: false, reason: `players[${i}].name inválido` };
    if (actor.team !== "blue" && actor.team !== "orange") return { ok: false, reason: `players[${i}].team inválido (${String(actor.team)})` };
    if (![actor.x, actor.y, actor.vx, actor.vy].every((number) => typeof number === "number" && Number.isFinite(number) && Math.abs(number) < 5000)) {
      return { ok: false, reason: `players[${i}] coordenadas fora dos limites` };
    }
  }
  return { ok: true, snapshot: value as GameSnapshot };
}

export async function GET(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const game = gameFromString(request.nextUrl.searchParams.get("game") ?? "");
  if (!/^[A-Z0-9]{8}$/.test(id) || !game) {
    console.warn(`[API:RoomState] GET 400 room=${id} game=${request.nextUrl.searchParams.get("game") ?? ""}`);
    return NextResponse.json({ error: "Sala ou jogo inválido.", code: "INVALID_PARAMS" }, { status: 400 });
  }
  try {
    return NextResponse.json(await getGameRoomState(game, id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error, { roomId: id, method: "GET" });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  if (!isSameOrigin(request)) {
    console.warn(`[API:RoomState] POST 403 same-origin blocked room=${id} origin=${request.headers.get("origin") ?? "none"}`);
    return NextResponse.json({ error: "Origem inválida.", code: "INVALID_ORIGIN" }, { status: 403 });
  }
  if (!/^[A-Z0-9]{8}$/.test(id)) {
    console.warn(`[API:RoomState] POST 400 invalid roomId=${id}`);
    return NextResponse.json({ error: "Sala inválida.", code: "INVALID_ROOM_ID" }, { status: 400 });
  }
  let action: string | undefined;
  try {
    const raw = await request.text();
    if (raw.length > 32_000) {
      console.warn(`[API:RoomState] POST 413 payload too large room=${id} bytes=${raw.length}`);
      return NextResponse.json({ error: "Dados grandes demais.", code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    }
    const body = JSON.parse(raw) as Record<string, unknown>;
    action = typeof body.action === "string" ? body.action : undefined;
    const game = gameFromString(typeof body.game === "string" ? body.game : "");
    if (!game || typeof body.playerId !== "string" || body.playerId.length === 0 || body.playerId.length > 64) {
      console.warn(`[API:RoomState] POST 400 invalid player/game room=${id} action=${action ?? "-"} game=${String(body.game)}`);
      return NextResponse.json({ error: "Jogador ou jogo inválido.", code: "INVALID_PLAYER" }, { status: 400 });
    }
    if (action === "input") {
      const checked = validateInput(body.input);
      if (!checked.ok) {
        console.warn(`[API:RoomState] POST 400 invalid input room=${id} playerId=${body.playerId}: ${checked.reason}`);
        return NextResponse.json({ error: `Input inválido: ${checked.reason}`, code: "INVALID_INPUT", reason: checked.reason }, { status: 400 });
      }
      const persist = await acceptGameInput(game, id, body.playerId, checked.input);
      // A resposta volta rápido e a gravação no Redis roda depois dela.
      after(async () => {
        try {
          await persist();
        } catch (persistError) {
          console.error(`[API:RoomState] Redis persist input failed room=${id} playerId=${body.playerId}:`, persistError);
        }
      });
      return NextResponse.json({ ok: true });
    }
    if (action === "snapshot") {
      const checked = validateSnapshot(body.snapshot, game);
      if (!checked.ok) {
        console.warn(`[API:RoomState] POST 400 invalid snapshot room=${id} playerId=${body.playerId}: ${checked.reason}`);
        return NextResponse.json({ error: `Snapshot inválido: ${checked.reason}`, code: "INVALID_SNAPSHOT", reason: checked.reason }, { status: 400 });
      }
      if (typeof body.ownerToken !== "string" || body.ownerToken.length === 0 || body.ownerToken.length > 64) {
        console.warn(`[API:RoomState] POST 403 missing/invalid ownerToken room=${id} playerId=${body.playerId}`);
        return NextResponse.json({ error: "Dono da sala inválido.", code: "INVALID_OWNER_TOKEN" }, { status: 403 });
      }
      const persist = await acceptGameSnapshot(game, id, body.playerId, body.ownerToken, checked.snapshot);
      after(async () => {
        try {
          await persist();
        } catch (persistError) {
          console.error(`[API:RoomState] Redis persist snapshot failed room=${id} playerId=${body.playerId}:`, persistError);
        }
      });
      return NextResponse.json({ ok: true });
    }
    console.warn(`[API:RoomState] POST 400 unknown action room=${id} action=${String(body.action)}`);
    return NextResponse.json({ error: `Ação inválida: ${String(body.action)}`, code: "INVALID_ACTION" }, { status: 400 });
  } catch (error) {
    if (error instanceof SyntaxError) {
      console.warn(`[API:RoomState] POST 400 invalid JSON room=${id}:`, error.message);
      return NextResponse.json({ error: "JSON inválido.", code: "INVALID_JSON" }, { status: 400 });
    }
    return failure(error, { roomId: id, method: "POST", action });
  }
}
