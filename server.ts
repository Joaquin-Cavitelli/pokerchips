import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  advanceAllInStage,
  awardPots,
  createRoom,
  generateRoomCode,
  handlePlayerAction,
  InternalRoom,
  joinOrReconnectPlayer,
  rebuyPlayer,
  startNewHand,
  undoLastAction,
  updateSettings,
} from './src/server/pokerEngine.ts';
import type { ClientMessage, ServerMessage } from './src/shared/pokerTypes.ts';

dotenv.config();

interface ClientMeta {
  ws: WebSocket;
  roomCode: string | null;
  playerId: string | null;
}

const rooms = new Map<string, InternalRoom>();
const clients = new Map<WebSocket, ClientMeta>();

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: InternalRoom): void {
  for (const meta of clients.values()) {
    if (meta.roomCode === room.state.code && meta.playerId) {
      send(meta.ws, {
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

// Periodically prune idle rooms older than 6 hours with zero connected clients
setInterval(() => {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000;
  for (const [code, room] of rooms.entries()) {
    const hasConnected = room.state.players.some((p) => p.connected && !p.isLocalGuest);
    if (!hasConnected && room.lastUpdatedAt < cutoff) {
      rooms.delete(code);
    }
  }
}, 15 * 60 * 1000);

async function bootstrap() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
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

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const meta: ClientMeta = { ws, roomCode: null, playerId: null };
    clients.set(ws, meta);

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        send(ws, { type: 'ERROR', message: 'Mensaje inválido.' });
        return;
      }

      if (msg.type === 'PING') {
        send(ws, { type: 'PONG' });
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
          send(ws, { type: 'ERROR', message: `No se encontró la mesa "${code}".` });
          return;
        }
        const res = joinOrReconnectPlayer(room, msg.playerId, msg.playerName, false);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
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
          send(ws, { type: 'ROOM_LEFT' });
          return;
        }
        const existing = room.state.players.find((p) => p.id === msg.playerId);
        if (!existing) {
          send(ws, { type: 'ROOM_LEFT' });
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
        send(ws, { type: 'ROOM_LEFT' });
        return;
      }

      if (!meta.roomCode || !meta.playerId) {
        send(ws, { type: 'ERROR', message: 'No estás conectado a ninguna mesa.' });
        return;
      }

      const room = rooms.get(meta.roomCode);
      if (!room) {
        send(ws, { type: 'ROOM_LEFT' });
        return;
      }

      const isHost = room.state.hostId === meta.playerId;

      if (msg.type === 'START_HAND') {
        const res = startNewHand(room);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'PLAYER_ACTION') {
        const targetId = msg.targetPlayerId ?? meta.playerId;
        const targetPlayer = room.state.players.find((p) => p.id === targetId);
        if (!targetPlayer) {
          send(ws, { type: 'ERROR', message: 'Jugador no encontrado.' });
          return;
        }
        // Only the player themselves, or the host controlling a local guest / disconnected player, can act
        const canControl =
          targetId === meta.playerId ||
          (isHost && (targetPlayer.isLocalGuest || !targetPlayer.connected));
        if (!canControl) {
          send(ws, { type: 'ERROR', message: 'Solo puedes actuar en tu turno.' });
          return;
        }
        const res = handlePlayerAction(room, targetId, msg.action, msg.amount);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'ADVANCE_ALLIN_STAGE') {
        const res = advanceAllInStage(room);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'AWARD_POTS') {
        const res = awardPots(room, msg.potWinners);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'UNDO_ACTION') {
        const res = undoLastAction(room);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'REBUY_PLAYER') {
        const canRebuy = isHost || msg.targetPlayerId === meta.playerId;
        if (!canRebuy) {
          send(ws, { type: 'ERROR', message: 'Solo el anfitrión o el jugador pueden recomprar.' });
          return;
        }
        const res = rebuyPlayer(room, msg.targetPlayerId, msg.amount);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'ADD_LOCAL_GUEST') {
        if (!isHost) {
          send(ws, { type: 'ERROR', message: 'Solo el anfitrión puede agregar invitados presenciales.' });
          return;
        }
        const guestId = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const res = joinOrReconnectPlayer(room, guestId, msg.guestName, true);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'REMOVE_PLAYER') {
        if (!isHost) {
          send(ws, { type: 'ERROR', message: 'Solo el anfitrión puede quitar jugadores.' });
          return;
        }
        if (room.state.stage !== 'WAITING') {
          send(ws, { type: 'ERROR', message: 'Espera a terminar la mano para quitar un jugador.' });
          return;
        }
        if (msg.targetPlayerId === room.state.hostId) {
          send(ws, { type: 'ERROR', message: 'El anfitrión no puede eliminarse a sí mismo.' });
          return;
        }
        room.state.players = room.state.players.filter((p) => p.id !== msg.targetPlayerId);
        broadcastRoom(room);
        return;
      }

      if (msg.type === 'TOGGLE_SIT_OUT') {
        const targetId = msg.targetPlayerId ?? meta.playerId;
        if (targetId !== meta.playerId && !isHost) {
          send(ws, { type: 'ERROR', message: 'Sin permisos para cambiar estado.' });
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
          send(ws, { type: 'ERROR', message: 'Solo el anfitrión puede ajustar las ciegas.' });
          return;
        }
        const res = updateSettings(room, msg.settings);
        if (!res.ok) {
          send(ws, { type: 'ERROR', message: res.error });
          return;
        }
        broadcastRoom(room);
      }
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
      clients.delete(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`MesaChip server running on http://0.0.0.0:${port}`);
  });
}

bootstrap();
