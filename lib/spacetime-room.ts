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
  status: SpacetimeStatus = "idle";

  static serverUrl(): string {
    return SPACETIME_URI;
  }

  static available(): boolean {
    return SPACETIME_URI.length > 0 && SPACETIME_DB_NAME.length > 0;
  }

  async connect(roomId: string, _playerId: string): Promise<DbConnection | null> {
    void _playerId;
    if (!/^[A-Z0-9]{8}$/.test(roomId)) {
      this.status = "unavailable";
      return null;
    }
    this.roomId = roomId;
    this.status = "connecting";
    try {
      let settle: ((ok: boolean) => void) | null = null;
      const connected = new Promise<boolean>((resolve) => {
        settle = resolve;
      });
      const conn = DbConnection.builder()
        .withUri(SPACETIME_URI)
        .withDatabaseName(SPACETIME_DB_NAME)
        .withToken(readToken())
        .withAutomaticReconnect()
        .onConnect((_conn, _identity, token) => {
          saveToken(token);
          this.status = "connected";
          settle?.(true);
        })
        .onAutomaticReconnect((_conn, _identity, token) => {
          saveToken(token);
          this.status = "connected";
        })
        .onConnectError(() => {
          this.status = "unavailable";
          settle?.(false);
        })
        .build();
      this.conn = conn;

      conn.db.playerInput.onInsert((_ctx, row) => {
        try {
          this.inputCb?.(row.playerId, JSON.parse(row.inputJson) as GameInput);
        } catch {
          // payload malformado de outro cliente: ignora
        }
      });
      conn.db.matchSnapshot.onInsert((_ctx, row) => {
        try {
          const snapshot = JSON.parse(row.snapshotJson) as GameSnapshot;
          if (typeof snapshot?.revision === "number") this.snapshotCb?.(snapshot);
        } catch {
          // payload malformado de outro cliente: ignora
        }
      });

      this.subscription = conn.subscriptionBuilder().subscribe([
        `SELECT * FROM player_input WHERE room_id = '${roomId}'`,
        `SELECT * FROM match_snapshot WHERE room_id = '${roomId}'`,
      ]);

      const ok = await Promise.race([
        connected,
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 8000)),
      ]);
      if (!ok) {
        this.close();
        this.status = "unavailable";
        return null;
      }
      return conn;
    } catch {
      this.status = "unavailable";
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
    }).catch(() => {
      // Transporte é tempo real: o próximo envio corrige.
    });
  }

  sendSnapshot(snapshot: GameSnapshot): void {
    if (this.status !== "connected" || !this.conn) return;
    void this.conn.reducers.publishSnapshot({
      roomId: this.roomId,
      revision: BigInt(snapshot.revision),
      snapshotJson: JSON.stringify(snapshot),
    }).catch(() => {
      // Transporte é tempo real: o próximo snapshot corrige.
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
