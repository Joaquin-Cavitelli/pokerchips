import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, RoomState, ServerMessage } from '../shared/pokerTypes';

const PLAYER_ID_KEY = 'mesachip_player_id';
const PLAYER_NAME_KEY = 'mesachip_player_name';
const LAST_ROOM_KEY = 'mesachip_last_room';

function getOrCreatePlayerId(): string {
  const existing = localStorage.getItem(PLAYER_ID_KEY);
  if (existing) return existing;
  const created = `plr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localStorage.setItem(PLAYER_ID_KEY, created);
  return created;
}

export function usePokerSocket() {
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [savedName, setSavedName] = useState<string>(() => localStorage.getItem(PLAYER_NAME_KEY) || '');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [connected, setConnected] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const activeRoomRef = useRef<string | null>(localStorage.getItem(LAST_ROOM_KEY));
  const pendingMessagesRef = useRef<ClientMessage[]>([]);

  const clearError = useCallback(() => setErrorMsg(null), []);

  const sendMessage = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      pendingMessagesRef.current.push(msg);
    }
  }, []);

  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setConnected(true);

        // Flush any queued messages
        while (pendingMessagesRef.current.length > 0) {
          const queued = pendingMessagesRef.current.shift();
          if (queued) ws.send(JSON.stringify(queued));
        }

        // Auto-reconnect into previous room if present and no pending join/create
        const lastRoom = activeRoomRef.current;
        if (lastRoom) {
          ws.send(
            JSON.stringify({
              type: 'RECONNECT_ROOM',
              roomCode: lastRoom,
              playerId,
            } satisfies ClientMessage)
          );
        }
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as ServerMessage;
          if (data.type === 'ROOM_STATE') {
            setRoomState(data.state);
            activeRoomRef.current = data.state.code;
            localStorage.setItem(LAST_ROOM_KEY, data.state.code);
            // Update URL query cleanly without reload
            const url = new URL(window.location.href);
            if (url.searchParams.get('mesa') !== data.state.code) {
              url.searchParams.set('mesa', data.state.code);
              window.history.replaceState({}, '', url.toString());
            }
          } else if (data.type === 'ROOM_LEFT') {
            setRoomState(null);
            activeRoomRef.current = null;
            localStorage.removeItem(LAST_ROOM_KEY);
            const url = new URL(window.location.href);
            if (url.searchParams.has('mesa')) {
              url.searchParams.delete('mesa');
              window.history.replaceState({}, '', url.toString());
            }
          } else if (data.type === 'ERROR') {
            setErrorMsg(data.message);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    const pingInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'PING' }));
      }
    }, 20000);

    return () => {
      unmounted = true;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [playerId]);

  // Auto-dismiss error toast after 4 seconds
  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  const createRoom = useCallback(
    (playerName: string, settings?: { smallBlind: number; bigBlind: number; ante: number; startingStack: number }) => {
      const clean = playerName.trim() || 'Anfitrión';
      localStorage.setItem(PLAYER_NAME_KEY, clean);
      setSavedName(clean);
      activeRoomRef.current = null;
      sendMessage({
        type: 'CREATE_ROOM',
        playerName: clean,
        playerId,
        settings,
      });
    },
    [playerId, sendMessage]
  );

  const joinRoom = useCallback(
    (roomCode: string, playerName: string) => {
      const clean = playerName.trim() || 'Jugador';
      localStorage.setItem(PLAYER_NAME_KEY, clean);
      setSavedName(clean);
      activeRoomRef.current = null;
      sendMessage({
        type: 'JOIN_ROOM',
        roomCode: roomCode.toUpperCase().trim(),
        playerName: clean,
        playerId,
      });
    },
    [playerId, sendMessage]
  );

  const leaveRoom = useCallback(() => {
    activeRoomRef.current = null;
    localStorage.removeItem(LAST_ROOM_KEY);
    sendMessage({ type: 'LEAVE_ROOM' });
  }, [sendMessage]);

  return {
    playerId,
    savedName,
    roomState,
    connected,
    errorMsg,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    sendMessage,
  };
}
