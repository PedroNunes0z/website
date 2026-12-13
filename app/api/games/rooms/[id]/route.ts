import { NextRequest, NextResponse } from "next/server";
import { heartbeatGameRoom, joinGameRoom, leaveGameRoom, startGameRoom, gameFromString, isValidPlayerName, type GameTeam } from "@/lib/games";
import { checkRoomRateLimit } from "@/lib/room-ratelimit";
import { isSameOrigin } from "@/lib/request-security";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Origem inválida." }, { status: 403 });
  const { id } = await context.params;
  if (!/^[A-Z0-9]{8}$/.test(id)) return NextResponse.json({ error: "Sala inválida." }, { status: 400 });

  try {
    const body = await request.json();
    const game = gameFromString(body.game ?? "");
    if (!game) return NextResponse.json({ error: "Jogo inválido." }, { status: 400 });
    if (body.action === "join") {
      if (!(await checkRoomRateLimit("join", request))) {
        return NextResponse.json({ error: "Muitas tentativas de entrar. Aguarde um minuto e tente novamente." }, { status: 429 });
      }
      if (!isValidPlayerName(body.name) || typeof body.playerId !== "string" || body.playerId.length > 64) {
        return NextResponse.json({ error: "Informe nome e jogador válidos." }, { status: 400 });
      }
      const team: GameTeam = body.team === "orange" ? "orange" : "blue";
      const { room, player } = await joinGameRoom(game, id, body.playerId, body.name.trim(), team);
      return NextResponse.json({ room, player });
    }
    if (body.action === "heartbeat") {
      if (typeof body.playerId !== "string") return NextResponse.json({ error: "Jogador inválido." }, { status: 400 });
      return NextResponse.json(await heartbeatGameRoom(game, id, body.playerId));
    }
    if (body.action === "start") {
      if (typeof body.playerId !== "string" || typeof body.ownerToken !== "string" || body.ownerToken.length > 64) return NextResponse.json({ error: "Dono da sala inválido." }, { status: 400 });
      const { room } = await startGameRoom(game, id, body.playerId, body.ownerToken);
      return NextResponse.json({ room });
    }
    if (body.action === "leave") {
      if (typeof body.playerId !== "string") return NextResponse.json({ error: "Jogador inválido." }, { status: 400 });
      await leaveGameRoom(game, id, body.playerId, typeof body.ownerToken === "string" ? body.ownerToken : "");
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNKNOWN";
    if (code === "STORAGE_NOT_CONFIGURED") {
      console.error(`[API:Room] room=${id} STORAGE_NOT_CONFIGURED`);
      return NextResponse.json({ error: "As salas online precisam de Redis configurado.", code }, { status: 503 });
    }
    if (code === "NOT_FOUND") {
      console.warn(`[API:Room] room=${id} NOT_FOUND`);
      return NextResponse.json({ error: "A sala expirou ou não existe.", code }, { status: 404 });
    }
    if (code === "FULL") return NextResponse.json({ error: "A sala está cheia.", code }, { status: 409 });
    if (code === "NEED_TEAMS") return NextResponse.json({ error: "É preciso ter ao menos um jogador em cada equipe.", code }, { status: 409 });
    if (code === "NOT_OWNER") return NextResponse.json({ error: "Apenas o dono pode iniciar ou encerrar a sala.", code }, { status: 403 });
    console.error(`[API:Room] room=${id} unexpected error:`, error);
    return NextResponse.json({ error: "Não foi possível atualizar a sala.", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}
