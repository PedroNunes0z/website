import { Ratelimit } from "@upstash/ratelimit";
import type { NextRequest } from "next/server";
import { getRedis } from "@/lib/redis";
import { getClientAddress } from "@/lib/request-security";

let limiters: { create: Ratelimit; join: Ratelimit } | null = null;

function getLimiters() {
  if (limiters) return limiters;
  const redis = getRedis();
  if (!redis) return null;
  limiters = {
    create: new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(5, "60 s"),
      prefix: "rooms:create",
    }),
    join: new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(30, "60 s"),
      prefix: "rooms:join",
    }),
  };
  return limiters;
}

/**
 * Anti-spam do lobby (Upstash): barra criação em massa de salas falsas e
 * flood de tentativas de entrada por IP. Sem Redis configurado, libera
 * (o restante da rota segue com as validações normais).
 */
export async function checkRoomRateLimit(kind: "create" | "join", request: NextRequest) {
  const active = getLimiters();
  if (!active) return true;
  const { success } = await active[kind].limit(getClientAddress(request));
  return success;
}
