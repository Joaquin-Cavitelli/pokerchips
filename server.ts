import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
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

interface ClientMeta {
  id: string;
  ws: WebSocket | null;
  sseRes: express.Response | null;
  pendingReply: ServerMessage[] | null;
  roomCode: string | null;
  playerId: string | null;
  lastSeenAt: number;
}

const rooms = new Map<string, InternalRoom>();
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

function uniqueRoomCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    if (!rooms.has(code)) return code;
  }
  return `${generateRoomCode()}${Math.floor(Math.random() * 9)}`;
}

function handleClientMessage(meta: ClientMeta, msg: ClientMessage): void {
  meta.lastSeenAt = Date.now();

  if (msg.type === 'PING') {
    sendToMeta(meta, { type: 'PONG' });
    return;
  }

  if (msg.type === 'CREATE_ROOM') {
    const code = uniqueRoomCode();
    const room = createRoom(code, msg.playerId, msg.playerName, msg.settings);
    rooms.set(code, room);
    meta.roomCode = code;
    meta.playerId = msg.playerId;
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'JOIN_ROOM') {
    const code = msg.roomCode.toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      sendToMeta(meta, { type: 'ERROR', message: `No se encontró la mesa "${code}".` });
      return;
    }
    const res = joinOrReconnectPlayer(room, msg.playerId, msg.playerName, false);
    if (!res.ok) {
      sendToMeta(meta, { type: 'ERROR', message: res.error });
      return;
    }
    meta.roomCode = code;
    meta.playerId = msg.playerId;
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'RECONNECT_ROOM') {
    const code = msg.roomCode.toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      sendToMeta(meta, { type: 'ROOM_LEFT' });
      return;
    }
    const existing = room.state.players.find((p) => p.id === msg.playerId);
    if (!existing) {
      sendToMeta(meta, { type: 'ROOM_LEFT' });
      return;
    }
    existing.connected = true;
    meta.roomCode = code;
    meta.playerId = msg.playerId;
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'LEAVE_ROOM') {
    if (meta.roomCode && meta.playerId) {
      const room = rooms.get(meta.roomCode);
      if (room) {
        const p = room.state.players.find((pl) => pl.id === meta.playerId);
        if (p) p.connected = false;
        broadcastRoom(room);
      }
    }
    meta.roomCode = null;
    sendToMeta(meta, { type: 'ROOM_LEFT' });
    return;
  }

  if (!meta.roomCode || !meta.playerId) {
    sendToMeta(meta, { type: 'ERROR', message: 'No estás conectado a ninguna mesa.' });
    return;
  }

  const room = rooms.get(meta.roomCode);
  if (!room) {
    sendToMeta(meta, { type: 'ROOM_LEFT' });
    return;
  }

  const isHost = room.state.hostId === meta.playerId;

  if (msg.type === 'START_HAND') {
    const res = startNewHand(room);
    if (!res.ok) {
      sendToMeta(meta, { type: 'ERROR', message: res.error });
      return;
    }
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
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'ADVANCE_ALLIN_STAGE') {
    const res = advanceAllInStage(room);
    if (!res.ok) {
      sendToMeta(meta, { type: 'ERROR', message: res.error });
      return;
    }
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'AWARD_POTS') {
    const res = awardPots(room, msg.potWinners);
    if (!res.ok) {
      sendToMeta(meta, { type: 'ERROR', message: res.error });
      return;
    }
    broadcastRoom(room);
    return;
  }

  if (msg.type === 'UNDO_ACTION') {
    const res = undoLastAction(room);
    if (!res.ok) {
      sendToMeta(meta, { type: 'ERROR', message: res.error });
      return;
    }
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
    broadcastRoom(room);
  }
}

// Periodically prune idle rooms and stale HTTP sessions older than 6 hours
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    const hasConnected = room.state.players.some((p) => p.connected && !p.isLocalGuest);
    if (!hasConnected && room.lastUpdatedAt < cutoff) {
      rooms.delete(code);
    }
  }
  for (const [id, meta] of sessions.entries()) {
    if (!meta.ws && !meta.sseRes && meta.lastSeenAt < cutoff) {
      sessions.delete(id);
    }
  }
}, 15 * 60 * 1000);

async function bootstrap() {
  const app = express();
  app.use(express.json());

  // Allow cross-origin requests on /api/* when frontend & backend are hosted separately
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, transports: ['ws', 'sse', 'http'] });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false });
      return;
    }
    res.json({
      exists: true,
      code: room.state.code,
      playerCount: room.state.players.length,
      stage: room.state.stage,
      smallBlind: room.state.settings.smallBlind,
      bigBlind: room.state.settings.bigBlind,
    });
  });

  // HTTP Polling fallback for strict proxies that block both WS and SSE
  app.get('/api/rooms/:code/state', (req, res) => {
    const code = String(req.params.code || '').toUpperCase().trim();
    const playerId = String(req.query.playerId || '').trim();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ ok: false, left: true });
      return;
    }
    const existing = room.state.players.find((p) => p.id === playerId);
    if (!existing) {
      res.status(404).json({ ok: false, left: true });
      return;
    }
    res.json({ ok: true, state: room.state, yourPlayerId: playerId });
  });

  // SSE stream fallback when hosting proxy blocks WebSocket upgrades
  app.get('/api/events', (req, res) => {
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
        ws: null,
        sseRes: res,
        pendingReply: null,
        roomCode: null,
        playerId: null,
        lastSeenAt: Date.now(),
      };
      sessions.set(clientId, meta);
    } else {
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

  // HTTP RPC fallback for sending client messages when WS is unavailable
  app.post('/api/message', (req, res) => {
    const body = req.body as { clientId?: string; message?: ClientMessage } | undefined;
    if (!body?.message || typeof body.message.type !== 'string') {
      res.status(400).json({ ok: false, error: 'Mensaje inválido.' });
      return;
    }

    const clientId =
      String(body.clientId || '').trim() ||
      `http_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    let meta = sessions.get(clientId);
    if (!meta) {
      meta = {
        id: clientId,
        ws: null,
        sseRes: null,
        pendingReply: null,
        roomCode: null,
        playerId: null,
        lastSeenAt: Date.now(),
      };
      sessions.set(clientId, meta);
    }

    const replyMessages: ServerMessage[] = [];
    meta.pendingReply = replyMessages;
    try {
      handleClientMessage(meta, body.message);
    } finally {
      meta.pendingReply = null;
    }

    res.json({ ok: true, messages: replyMessages });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const id = `ws_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const meta: ClientMeta = {
      id,
      ws,
      sseRes: null,
      pendingReply: null,
      roomCode: null,
      playerId: null,
      lastSeenAt: Date.now(),
    };
    sessions.set(id, meta);

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        sendToMeta(meta, { type: 'ERROR', message: 'Mensaje inválido.' });
        return;
      }
      handleClientMessage(meta, msg);
    });

    ws.on('close', () => {
      if (meta.roomCode && meta.playerId) {
        const room = rooms.get(meta.roomCode);
        if (room) {
          const p = room.state.players.find((pl) => pl.id === meta.playerId);
          if (p) {
            p.connected = false;
            broadcastRoom(room);
          }
        }
      }
      sessions.delete(id);
    });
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
