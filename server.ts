import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  deleteRoomFromDb,
  loadRoomFromDb,
  pruneIdleRoomsFromDb,
  saveRoomToDb,
} from './src/db/rooms.ts';
import { getOrCreateUser } from './src/db/users.ts';
import {
  type AuthRequest,
  requireAuth,
  verifyBearerToken,
} from './src/middleware/auth.ts';
import {
  advanceAllInStage,
  awardPots,
  createRoom,
  generateRoomCode,
  handlePlayerAction,
  type InternalRoom,
  joinOrReconnectPlayer,
  rebuyPlayer,
  startNewHand,
  undoLastAction,
  updateSettings,
} from './src/server/pokerEngine.ts';
import type { ClientMessage, ServerMessage } from './src/shared/pokerTypes.ts';

dotenv.config();

interface RoomRecord {
  room: InternalRoom;
  hostUid: string;
  playerUidMap: Map<string, string>;
}

interface ClientMeta {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  ws: WebSocket | null;
  sseRes: express.Response | null;
  pendingReply: ServerMessage[] | null;
  roomCode: string | null;
  playerId: string | null;
  lastSeenAt: number;
}

const rooms = new Map<string, RoomRecord>();
const sessions = new Map<string, ClientMeta>();

function sendToMeta(meta: ClientMeta, msg: ServerMessage): void {
  if (meta.ws && meta.ws.readyState === WebSocket.OPEN) {
    meta.ws.send(JSON.stringify(msg));
    return;
  }
  if (meta.pendingReply) {
    meta.pendingReply.push(msg);
  }
  if (meta.sseRes && !meta.sseRes.writableEnded) {
    try {
      meta.sseRes.write(`data: ${JSON.stringify(msg)}\n\n`);
    } catch {
      meta.sseRes = null;
    }
  }
}

function broadcastRoom(room: InternalRoom): void {
  for (const meta of sessions.values()) {
    if (meta.roomCode === room.state.code && meta.playerId) {
      sendToMeta(meta, {
        type: 'ROOM_STATE',
        state: room.state,
        yourPlayerId: meta.playerId,
      });
    }
  }
}

function broadcastRoomClosed(code: string): void {
  for (const meta of sessions.values()) {
    if (meta.roomCode === code) {
      meta.roomCode = null;
      sendToMeta(meta, { type: 'ROOM_LEFT' });
    }
  }
}

function uniqueRoomCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    if (!rooms.has(code)) return code;
  }
  return `${generateRoomCode()}${Math.floor(Math.random() * 9)}`;
}

async function getOrLoadRoom(code: string): Promise<RoomRecord | null> {
  const cleanCode = code.toUpperCase().trim();
  const cached = rooms.get(cleanCode);
  if (cached) return cached;

  const persisted = await loadRoomFromDb(cleanCode);
  if (!persisted) return null;

  const record: RoomRecord = {
    room: persisted.room,
    hostUid: persisted.hostUid,
    playerUidMap: new Map<string, string>(),
  };
  rooms.set(cleanCode, record);
  return record;
}

async function persistRoom(record: RoomRecord): Promise<void> {
  await saveRoomToDb(record.room, record.hostUid, record.playerUidMap);
}

async function closeAndDeleteRoom(code: string): Promise<void> {
  const cleanCode = code.toUpperCase().trim();
  rooms.delete(cleanCode);
  broadcastRoomClosed(cleanCode);
  await deleteRoomFromDb(cleanCode);
}

async function handleClientMessage(
  meta: ClientMeta,
  msg: ClientMessage
): Promise<void> {
  meta.lastSeenAt = Date.now();

  if (msg.type === 'PING') {
    sendToMeta(meta, { type: 'PONG' });
    return;
  }

  try {
    if (msg.type === 'CREATE_ROOM') {
      await getOrCreateUser(meta.uid, meta.email, msg.playerName || meta.displayName);
      const code = uniqueRoomCode();
      const room = createRoom(code, msg.playerId, msg.playerName, msg.settings);
      const playerUidMap = new Map<string, string>([[msg.playerId, meta.uid]]);
      const record: RoomRecord = { room, hostUid: meta.uid, playerUidMap };
      await persistRoom(record);
      rooms.set(code, record);
      meta.roomCode = code;
      meta.playerId = msg.playerId;
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'JOIN_ROOM') {
      await getOrCreateUser(meta.uid, meta.email, msg.playerName || meta.displayName);
      const code = msg.roomCode.toUpperCase().trim();
      const record = await getOrLoadRoom(code);
      if (!record) {
        sendToMeta(meta, { type: 'ERROR', message: `No se encontró la mesa "${code}".` });
        return;
      }
      const res = joinOrReconnectPlayer(record.room, msg.playerId, msg.playerName, false);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      record.playerUidMap.set(msg.playerId, meta.uid);
      await persistRoom(record);
      meta.roomCode = code;
      meta.playerId = msg.playerId;
      broadcastRoom(record.room);
      return;
    }

    if (msg.type === 'RECONNECT_ROOM') {
      const code = msg.roomCode.toUpperCase().trim();
      const record = await getOrLoadRoom(code);
      if (!record) {
        sendToMeta(meta, { type: 'ROOM_LEFT' });
        return;
      }
      const existing = record.room.state.players.find((p) => p.id === msg.playerId);
      if (!existing) {
        sendToMeta(meta, { type: 'ROOM_LEFT' });
        return;
      }
      existing.connected = true;
      record.playerUidMap.set(msg.playerId, meta.uid);
      await persistRoom(record);
      meta.roomCode = code;
      meta.playerId = msg.playerId;
      broadcastRoom(record.room);
      return;
    }

    if (msg.type === 'LEAVE_ROOM') {
      const code = meta.roomCode;
      const leavingPlayerId = meta.playerId;
      meta.roomCode = null;
      sendToMeta(meta, { type: 'ROOM_LEFT' });

      if (code && leavingPlayerId) {
        const record = await getOrLoadRoom(code);
        if (record) {
          const p = record.room.state.players.find((pl) => pl.id === leavingPlayerId);
          if (p) p.connected = false;
          const anyConnectedHuman = record.room.state.players.some(
            (pl) => !pl.isLocalGuest && pl.connected
          );
          if (!anyConnectedHuman) {
            await closeAndDeleteRoom(code);
          } else {
            await persistRoom(record);
            broadcastRoom(record.room);
          }
        }
      }
      return;
    }

    if (!meta.roomCode || !meta.playerId) {
      sendToMeta(meta, { type: 'ERROR', message: 'No estás conectado a ninguna mesa.' });
      return;
    }

    const record = await getOrLoadRoom(meta.roomCode);
    if (!record) {
      meta.roomCode = null;
      sendToMeta(meta, { type: 'ROOM_LEFT' });
      return;
    }
    const { room } = record;
    const isHost = room.state.hostId === meta.playerId || record.hostUid === meta.uid;

    if (msg.type === 'CLOSE_ROOM') {
      if (!isHost) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Solo el anfitrión puede cerrar la mesa.',
        });
        return;
      }
      await closeAndDeleteRoom(room.state.code);
      return;
    }

    if (msg.type === 'START_HAND') {
      const res = startNewHand(room);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'PLAYER_ACTION') {
      const targetId = msg.targetPlayerId ?? meta.playerId;
      const targetPlayer = room.state.players.find((p) => p.id === targetId);
      if (!targetPlayer) {
        sendToMeta(meta, { type: 'ERROR', message: 'Jugador no encontrado.' });
        return;
      }
      const canControl =
        targetId === meta.playerId ||
        (isHost && (targetPlayer.isLocalGuest || !targetPlayer.connected));
      if (!canControl) {
        sendToMeta(meta, { type: 'ERROR', message: 'Solo puedes actuar en tu turno.' });
        return;
      }
      const res = handlePlayerAction(room, targetId, msg.action, msg.amount);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'ADVANCE_ALLIN_STAGE') {
      const res = advanceAllInStage(room);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'AWARD_POTS') {
      const res = awardPots(room, msg.potWinners);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'UNDO_ACTION') {
      const res = undoLastAction(room);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'REBUY_PLAYER') {
      const canRebuy = isHost || msg.targetPlayerId === meta.playerId;
      if (!canRebuy) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Solo el anfitrión o el jugador pueden recomprar.',
        });
        return;
      }
      const res = rebuyPlayer(room, msg.targetPlayerId, msg.amount);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'ADD_LOCAL_GUEST') {
      if (!isHost) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Solo el anfitrión puede agregar invitados presenciales.',
        });
        return;
      }
      const guestId = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const res = joinOrReconnectPlayer(room, guestId, msg.guestName, true);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'REMOVE_PLAYER') {
      if (!isHost) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Solo el anfitrión puede quitar jugadores.',
        });
        return;
      }
      if (room.state.stage !== 'WAITING') {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Espera a terminar la mano para quitar un jugador.',
        });
        return;
      }
      if (msg.targetPlayerId === room.state.hostId) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'El anfitrión no puede eliminarse a sí mismo.',
        });
        return;
      }
      room.state.players = room.state.players.filter((p) => p.id !== msg.targetPlayerId);
      record.playerUidMap.delete(msg.targetPlayerId);
      await persistRoom(record);
      broadcastRoom(room);
      return;
    }

    if (msg.type === 'TOGGLE_SIT_OUT') {
      const targetId = msg.targetPlayerId ?? meta.playerId;
      if (targetId !== meta.playerId && !isHost) {
        sendToMeta(meta, { type: 'ERROR', message: 'Sin permisos para cambiar estado.' });
        return;
      }
      const player = room.state.players.find((p) => p.id === targetId);
      if (player) {
        player.sittingOut = !player.sittingOut;
        await persistRoom(record);
        broadcastRoom(room);
      }
      return;
    }

    if (msg.type === 'UPDATE_SETTINGS') {
      if (!isHost) {
        sendToMeta(meta, {
          type: 'ERROR',
          message: 'Solo el anfitrión puede ajustar las ciegas.',
        });
        return;
      }
      const res = updateSettings(room, msg.settings);
      if (!res.ok) {
        sendToMeta(meta, { type: 'ERROR', message: res.error });
        return;
      }
      await persistRoom(record);
      broadcastRoom(room);
    }
  } catch (error) {
    console.error('Error handling poker room operation:', error);
    sendToMeta(meta, {
      type: 'ERROR',
      message: 'No se pudo procesar la operación. Intenta nuevamente.',
    });
  }
}

// Periodically prune idle rooms older than 6 hours from memory and PostgreSQL
setInterval(() => {
  const cutoffMs = Date.now() - 6 * 60 * 60 * 1000;
  for (const [code, record] of rooms.entries()) {
    const hasConnected = record.room.state.players.some(
      (p) => p.connected && !p.isLocalGuest
    );
    if (!hasConnected && record.room.lastUpdatedAt < cutoffMs) {
      rooms.delete(code);
    }
  }
  for (const [id, meta] of sessions.entries()) {
    if (!meta.ws && !meta.sseRes && meta.lastSeenAt < cutoffMs) {
      sessions.delete(id);
    }
  }
  void pruneIdleRoomsFromDb(new Date(cutoffMs));
}, 15 * 60 * 1000);

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, transports: ['ws', 'sse', 'http'] });
  });

  app.post('/api/auth/session', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      const user = await getOrCreateUser(uid, email, name);
      res.json({ ok: true, user });
    } catch (error) {
      console.error('Failed to sync auth session:', error);
      res.status(500).json({ error: 'No se pudo iniciar la sesión.' });
    }
  });

  app.get('/api/rooms/:code', requireAuth, async (req, res) => {
    try {
      const code = String(req.params.code || '').toUpperCase().trim();
      const record = await getOrLoadRoom(code);
      if (!record) {
        res.status(404).json({ exists: false });
        return;
      }
      res.json({
        exists: true,
        code: record.room.state.code,
        playerCount: record.room.state.players.length,
        stage: record.room.state.stage,
        smallBlind: record.room.state.settings.smallBlind,
        bigBlind: record.room.state.settings.bigBlind,
      });
    } catch (error) {
      console.error('Failed to query room:', error);
      res.status(500).json({ error: 'No se pudo consultar la mesa.' });
    }
  });

  app.delete('/api/rooms/:code', requireAuth, async (req: AuthRequest, res) => {
    try {
      const code = String(req.params.code || '').toUpperCase().trim();
      const record = await getOrLoadRoom(code);
      if (!record) {
        res.status(404).json({ error: 'Mesa no encontrada.' });
        return;
      }
      if (record.hostUid !== req.user!.uid) {
        res.status(403).json({ error: 'Solo el anfitrión puede cerrar la mesa.' });
        return;
      }
      await closeAndDeleteRoom(code);
      res.json({ ok: true });
    } catch (error) {
      console.error('Failed to delete room:', error);
      res.status(500).json({ error: 'No se pudo cerrar la mesa.' });
    }
  });

  app.get('/api/rooms/:code/state', requireAuth, async (req, res) => {
    try {
      const code = String(req.params.code || '').toUpperCase().trim();
      const playerId = String(req.query.playerId || '').trim();
      const record = await getOrLoadRoom(code);
      if (!record) {
        res.status(404).json({ ok: false, left: true });
        return;
      }
      const existing = record.room.state.players.find((p) => p.id === playerId);
      if (!existing) {
        res.status(404).json({ ok: false, left: true });
        return;
      }
      res.json({ ok: true, state: record.room.state, yourPlayerId: playerId });
    } catch (error) {
      console.error('Failed to load room state:', error);
      res.status(500).json({ error: 'No se pudo obtener el estado de la mesa.' });
    }
  });

  app.get('/api/events', async (req, res) => {
    const token = String(req.query.token || '').trim();
    const decoded = await verifyBearerToken(token);
    if (!decoded) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const clientId =
      String(req.query.clientId || '').trim() ||
      `http_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let meta = sessions.get(clientId);
    if (!meta) {
      meta = {
        id: clientId,
        uid: decoded.uid,
        email: decoded.email ?? '',
        displayName: typeof decoded.name === 'string' ? decoded.name : 'Jugador',
        ws: null,
        sseRes: res,
        pendingReply: null,
        roomCode: null,
        playerId: null,
        lastSeenAt: Date.now(),
      };
      sessions.set(clientId, meta);
    } else {
      meta.uid = decoded.uid;
      meta.email = decoded.email ?? '';
      meta.sseRes = res;
      meta.lastSeenAt = Date.now();
    }

    res.write(': connected\n\n');

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      if (meta && meta.sseRes === res) {
        meta.sseRes = null;
      }
    });
  });

  app.post('/api/message', requireAuth, async (req: AuthRequest, res) => {
    const body = req.body as { clientId?: string; message?: ClientMessage } | undefined;
    if (!body?.message || typeof body.message.type !== 'string') {
      res.status(400).json({ ok: false, error: 'Mensaje inválido.' });
      return;
    }

    const clientId =
      String(body.clientId || '').trim() ||
      `http_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    const decoded = req.user!;
    let meta = sessions.get(clientId);
    if (!meta) {
      meta = {
        id: clientId,
        uid: decoded.uid,
        email: decoded.email ?? '',
        displayName: typeof decoded.name === 'string' ? decoded.name : 'Jugador',
        ws: null,
        sseRes: null,
        pendingReply: null,
        roomCode: null,
        playerId: null,
        lastSeenAt: Date.now(),
      };
      sessions.set(clientId, meta);
    } else {
      meta.uid = decoded.uid;
      meta.email = decoded.email ?? '';
    }

    const replyMessages: ServerMessage[] = [];
    meta.pendingReply = replyMessages;
    try {
      await handleClientMessage(meta, body.message);
    } finally {
      meta.pendingReply = null;
    }

    res.json({ ok: true, messages: replyMessages });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const earlyMessages: string[] = [];
    let verifiedMeta: ClientMeta | null = null;
    let closedEarly = false;

    const onEarlyMessage = (raw: WebSocket.RawData) => {
      earlyMessages.push(raw.toString());
    };
    ws.on('message', onEarlyMessage);
    ws.on('close', () => {
      closedEarly = true;
    });

    const reqUrl = new URL(req.url || '/ws', 'http://localhost');
    const token = reqUrl.searchParams.get('token');
    const decoded = await verifyBearerToken(token);

    if (!decoded || closedEarly || ws.readyState !== WebSocket.OPEN) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.close(4401, 'Unauthorized');
      }
      return;
    }

    ws.off('message', onEarlyMessage);

    const id = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    verifiedMeta = {
      id,
      uid: decoded.uid,
      email: decoded.email ?? '',
      displayName: typeof decoded.name === 'string' ? decoded.name : 'Jugador',
      ws,
      sseRes: null,
      pendingReply: null,
      roomCode: null,
      playerId: null,
      lastSeenAt: Date.now(),
    };
    sessions.set(id, verifiedMeta);

    const dispatchRaw = async (rawStr: string) => {
      if (!verifiedMeta) return;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(rawStr) as ClientMessage;
      } catch {
        sendToMeta(verifiedMeta, { type: 'ERROR', message: 'Mensaje inválido.' });
        return;
      }
      await handleClientMessage(verifiedMeta, msg);
    };

    ws.on('message', (raw) => {
      void dispatchRaw(raw.toString());
    });

    ws.on('close', () => {
      if (verifiedMeta?.roomCode && verifiedMeta.playerId) {
        const record = rooms.get(verifiedMeta.roomCode);
        if (record) {
          const p = record.room.state.players.find(
            (pl) => pl.id === verifiedMeta!.playerId
          );
          if (p) {
            p.connected = false;
            void persistRoom(record).catch(() => {});
            broadcastRoom(record.room);
          }
        }
      }
      sessions.delete(id);
    });

    for (const rawStr of earlyMessages) {
      await dispatchRaw(rawStr);
    }
  });

  const distPath = path.resolve('dist');
  const distIndex = path.join(distPath, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndex));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`MesaChip server running on http://0.0.0.0:${port}`);
  });
}

bootstrap();
