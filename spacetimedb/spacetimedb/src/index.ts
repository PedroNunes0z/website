import { schema, table, t, SenderError } from 'spacetimedb/server';

/**
 * Relay ao vivo do FutBR (host-autoritativo no cliente, como antes no geckos).
 *
 * Event tables: linhas são transmitidas aos assinantes da sala e apagadas
 * ao fim da transação — inputs e snapshots não são retidos no banco.
 * A lista de salas (lobby/matchmaking) fica no Upstash, fora daqui.
 */
const playerInput = table(
  { name: 'player_input', public: true, event: true },
  {
    roomId: t.string().index('btree'),
    playerId: t.string(),
    inputJson: t.string(),
  },
);

const matchSnapshot = table(
  { name: 'match_snapshot', public: true, event: true },
  {
    roomId: t.string().index('btree'),
    revision: t.u64(),
    snapshotJson: t.string(),
  },
);

const spacetimedb = schema({ playerInput, matchSnapshot });
export default spacetimedb;

export const init = spacetimedb.init((_ctx) => {});

export const onConnect = spacetimedb.clientConnected((_ctx) => {});

export const onDisconnect = spacetimedb.clientDisconnected((_ctx) => {});

function assertRoomId(roomId: string) {
  if (!/^[A-Z0-9]{8}$/.test(roomId)) throw new SenderError('invalid roomId');
}

export const sendInput = spacetimedb.reducer(
  { roomId: t.string(), playerId: t.string(), inputJson: t.string() },
  (ctx, { roomId, playerId, inputJson }) => {
    assertRoomId(roomId);
    if (playerId.length === 0 || playerId.length > 64) throw new SenderError('invalid playerId');
    if (inputJson.length === 0 || inputJson.length > 4096) throw new SenderError('invalid input payload');
    ctx.db.playerInput.insert({ roomId, playerId, inputJson });
  },
);

export const publishSnapshot = spacetimedb.reducer(
  { roomId: t.string(), revision: t.u64(), snapshotJson: t.string() },
  (ctx, { roomId, revision, snapshotJson }) => {
    assertRoomId(roomId);
    if (snapshotJson.length === 0 || snapshotJson.length > 65536) throw new SenderError('invalid snapshot payload');
    ctx.db.matchSnapshot.insert({ roomId, revision, snapshotJson });
  },
);
