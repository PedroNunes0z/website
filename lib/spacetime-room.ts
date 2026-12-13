import type { GameInput, GameSnapshot } from "@/lib/game-engine";
import { DbConnection } from "@/lib/spacetime-bindings";

export type SpacetimeStatus = "idle" | "connecting" | "connected" | "disconnected" | "unavailable";

const SPACETIME_URI = process.env.NEXT_PUBLIC_SPACETIME_URI ?? "wss://maincloud.spacetimedb.com";
const SPACETIME_DB_NAME = process.env.NEXT_PUBLIC_SPACETIME_DB_NAME ?? "futbr-g5kff";
const TOKEN_KEY = `${SPACETIME_URI}/${SPACETIME_DB_NAME}/auth_token`;

function readToken(): string | undefined {
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveToken(token: string) {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // storage indisponível: a sessão segue anônima nesta aba
  }
}

/**
 * Transporte ao vivo via SpacetimeDB (event tables efêmeras do módulo
 * `futbr-g5kff`): inputs e snapshots são transmitidos aos assinantes da
 * sala e nunca retidos no banco.
 *
 * O modelo host-autoritativo não muda: todo jogador publica `input` ao
 * mudar; o host publica `snapshot` a ~10 Hz; o HTTP segue persistindo
 * lobby/estado no Redis como fallback. Sem conexão, `connect()` resolve
 * `null` e o jogo segue só no HTTP, sem quebrar.
 */
export class SpacetimeRoomTransport {
  private conn: DbConnection | null = null;
  private subscription: { unsubscribe: () => void } | null = null;
  private roomId = "";
  private snapshotCb: ((snapshot: GameSnapshot) => void) | null = null;
  private inputCb: ((playerId: string, input: GameInput) => void) | null = null;
  private lastInputErrAt = 0;
  private lastSnapshotErrAt = 0;
  status: SpacetimeStatus = "idle";
  lastError: string | null = null;

  static serverUrl(): string {
    return SPACETIME_URI;
  }

  static available(): boolean {
    return SPACETIME_URI.length > 0 && SPACETIME_DB_NAME.length > 0;
  }

  async connect(roomId: string, playerId: string): Promise<DbConnection | null> {
    if (!/^[A-Z0-9]{8}$/.test(roomId)) {
      this.status = "unavailable";
      this.lastError = `roomId inválido: ${roomId}`;
      console.warn(`[FutBR:Spacetime] Conexão ignorada — ${this.lastError}`);
      return null;
    }
    this.roomId = roomId;
    this.status = "connecting";
    this.lastError = null;
    const startedAt = performance.now();
    console.info(`[FutBR:Spacetime] Conectando... uri=${SPACETIME_URI} db=${SPACETIME_DB_NAME} room=${roomId} player=${playerId.slice(0, 8)}`);
    try {
      let settled = false;
      let settle: ((ok: boolean) => void) | null = null;
      const connected = new Promise<boolean>((resolve) => {
        settle = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok);
        };
      });
      const conn = DbConnection.builder()
        .withUri(SPACETIME_URI)
        .withDatabaseName(SPACETIME_DB_NAME)
        .withToken(readToken())
        .withAutomaticReconnect()
        .onConnect((_conn, identity, token) => {
          saveToken(token);
          this.status = "connected";
          this.lastError = null;
          const elapsed = Math.round(performance.now() - startedAt);
          console.info(`[FutBR:Spacetime] Conectado em ${elapsed}ms (room=${roomId}, identity=${identity.toHexString().slice(0, 12)}…)`);
          settle?.(true);
        })
        .onAutomaticReconnect((_conn, identity, token) => {
          saveToken(token);
          this.status = "connected";
          this.lastError = null;
          console.info(`[FutBR:Spacetime] Reconectado automaticamente (room=${roomId}, identity=${identity.toHexString().slice(0, 12)}…)`);
        })
        .onDisconnect((_ctx, error) => {
          this.status = "disconnected";
          const reason = error instanceof Error ? error.message : error ? String(error) : "conexão encerrada";
          this.lastError = reason;
          console.warn(`[FutBR:Spacetime] Desconectado (room=${roomId}):`, error ?? reason);
        })
        .onConnectError((_ctx, error) => {
          this.status = "unavailable";
          const reason = error instanceof Error ? error.message : String(error ?? "erro desconhecido");
          this.lastError = reason;
          console.error(`[FutBR:Spacetime] Falha na conexão WS (room=${roomId}):`, error);
          settle?.(false);
        })
        .build();
      this.conn = conn;

      conn.db.playerInput.onInsert((_ctx, row) => {
        try {
          this.inputCb?.(row.playerId, JSON.parse(row.inputJson) as GameInput);
        } catch (err) {
          console.warn(`[FutBR:Spacetime] Payload player_input malformado (room=${roomId}, player=${row.playerId}):`, err);
        }
      });
      conn.db.matchSnapshot.onInsert((_ctx, row) => {
        try {
          const snapshot = JSON.parse(row.snapshotJson) as GameSnapshot;
          if (typeof snapshot?.revision === "number") this.snapshotCb?.(snapshot);
        } catch (err) {
          console.warn(`[FutBR:Spacetime] Payload match_snapshot malformado (room=${roomId}):`, err);
        }
      });

      this.subscription = conn.subscriptionBuilder()
        .onApplied(() => {
          console.info(`[FutBR:Spacetime] Assinatura ativa para sala ${roomId} (player_input + match_snapshot).`);
        })
        .onError((ctx) => {
          console.error(`[FutBR:Spacetime] Erro na assinatura da sala ${roomId}:`, ctx.event);
        })
        .subscribe([
          `SELECT * FROM player_input WHERE room_id = '${roomId}'`,
          `SELECT * FROM match_snapshot WHERE room_id = '${roomId}'`,
        ]);

      const ok = await Promise.race([
        connected,
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
      ]);
      if (!ok) {
        if (!this.lastError) this.lastError = "timeout de 8s ao conectar ao SpacetimeDB";
        console.warn(`[FutBR:Spacetime] Fallback para HTTP — ${this.lastError} (room=${roomId})`);
        this.close();
        this.status = "unavailable";
        return null;
      }
      return conn;
    } catch (err) {
      this.status = "unavailable";
      this.lastError = err instanceof Error ? err.message : String(err);
      console.error(`[FutBR:Spacetime] Exceção ao inicializar transporte (room=${roomId}):`, err);
      return null;
    }
  }

  onSnapshot(callback: (snapshot: GameSnapshot) => void): void {
    this.snapshotCb = callback;
  }

  onInput(callback: (playerId: string, input: GameInput) => void): void {
    this.inputCb = callback;
  }

  sendInput(playerId: string, input: GameInput): void {
    if (this.status !== "connected" || !this.conn) return;
    void this.conn.reducers.sendInput({
      roomId: this.roomId,
      playerId,
      inputJson: JSON.stringify(input),
    }).catch((err: unknown) => {
      const now = performance.now();
      if (now - this.lastInputErrAt > 3000) {
        this.lastInputErrAt = now;
        console.warn(`[FutBR:Spacetime] Falha no reducer sendInput (room=${this.roomId}, player=${playerId.slice(0, 8)}):`, err);
      }
    });
  }

  sendSnapshot(snapshot: GameSnapshot): void {
    if (this.status !== "connected" || !this.conn) return;
    void this.conn.reducers.publishSnapshot({
      roomId: this.roomId,
      revision: BigInt(snapshot.revision),
      snapshotJson: JSON.stringify(snapshot),
    }).catch((err: unknown) => {
      const now = performance.now();
      if (now - this.lastSnapshotErrAt > 3000) {
        this.lastSnapshotErrAt = now;
        console.warn(`[FutBR:Spacetime] Falha no reducer publishSnapshot (room=${this.roomId}, rev=${snapshot.revision}):`, err);
      }
    });
  }

  close(): void {
    try {
      this.subscription?.unsubscribe();
    } catch {
      // ignore
    }
    try {
      this.conn?.disconnect();
    } catch {
      // ignore
    }
    this.subscription = null;
    this.conn = null;
    this.status = "idle";
  }
}
