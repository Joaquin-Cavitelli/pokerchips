import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase';
import {
  advanceAllInStage,
  awardPots,
  createRoom as engineCreateRoom,
  generateRoomCode,
  handlePlayerAction,
  type InternalRoom,
  joinOrReconnectPlayer,
  rebuyPlayer,
  startNewHand,
  undoLastAction,
  updateSettings,
} from '../server/pokerEngine';
import type { ClientMessage, RoomState, ServerMessage } from '../shared/pokerTypes';

const PLAYER_ID_KEY = 'mesachip_player_id';
const PLAYER_NAME_KEY = 'mesachip_player_name';
const LAST_ROOM_KEY = 'mesachip_last_room';

export type ConnectionStatus =
  | 'auth_required'
  | 'connecting'
  | 'connected'
  | 'offline'
  | 'local';
export type TransportMode = 'ws' | 'http' | 'local' | null;

function getOrCreatePlayerId(): string {
  const existing = localStorage.getItem(PLAYER_ID_KEY);
  if (existing) return existing;
  const created = `plr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localStorage.setItem(PLAYER_ID_KEY, created);
  return created;
}

function getEndpoints(): { httpBase: string; wsUrl: string } {
  const envUrl =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_SERVER_URL?.trim()
      .replace(/\/+$/, '') || '';

  if (envUrl) {
    const parsed = new URL(envUrl);
    const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return {
      httpBase: envUrl,
      wsUrl: `${wsProto}//${parsed.host}/ws`,
    };
  }

  const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    httpBase: '',
    wsUrl: `${wsProto}//${window.location.host}/ws`,
  };
}

async function probeServerHealth(httpBase: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(`${httpBase}/api/health`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return false;
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data?.ok);
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function usePokerSocket() {
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);

  const [savedName, setSavedName] = useState<string>(
    () => localStorage.getItem(PLAYER_NAME_KEY) || ''
  );
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const transportRef = useRef<TransportMode>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sseRef = useRef<EventSource | null>(null);
  const localRoomRef = useRef<InternalRoom | null>(null);
  const activeRoomRef = useRef<string | null>(localStorage.getItem(LAST_ROOM_KEY));
  const pendingMessagesRef = useRef<ClientMessage[]>([]);

  const clearError = useCallback(() => setErrorMsg(null), []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (user?.displayName && !localStorage.getItem(PLAYER_NAME_KEY)) {
        const first = user.displayName.split(' ')[0].slice(0, 20);
        if (first) setSavedName(first);
      }
    });
    return unsub;
  }, []);

  const handleServerMessage = useCallback((data: ServerMessage) => {
    if (data.type === 'ROOM_STATE') {
      setRoomState(data.state);
      activeRoomRef.current = data.state.code;
      if (transportRef.current !== 'local') {
        localStorage.setItem(LAST_ROOM_KEY, data.state.code);
        const url = new URL(window.location.href);
        if (url.searchParams.get('mesa') !== data.state.code) {
          url.searchParams.set('mesa', data.state.code);
          window.history.replaceState({}, '', url.toString());
        }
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
  }, []);

  const postHttpMessage = useCallback(
    async (msg: ClientMessage) => {
      const { httpBase } = getEndpoints();
      try {
        const res = await authFetch(`${httpBase}/api/message`, {
          method: 'POST',
          body: JSON.stringify({ clientId: playerId, message: msg }),
        });
        if (res.status === 401) {
          setErrorMsg('Tu sesión expiró. Vuelve a iniciar sesión con Google.');
          return;
        }
        if (!res.ok) {
          if (res.status >= 500) {
            setErrorMsg('No se pudo procesar la acción. Intenta nuevamente.');
          }
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          messages?: ServerMessage[];
        };
        if (Array.isArray(data.messages)) {
          data.messages.forEach(handleServerMessage);
        }
      } catch {
        setConnectionStatus('offline');
        transportRef.current = null;
      }
    },
    [playerId, handleServerMessage]
  );

  const processLocalMessage = useCallback(
    (msg: ClientMessage) => {
      if (msg.type === 'PING') return;

      if (msg.type === 'CREATE_ROOM') {
        const code = generateRoomCode();
        const room = engineCreateRoom(
          code,
          msg.playerId,
          msg.playerName,
          msg.settings
        );
        localRoomRef.current = room;
        setRoomState(JSON.parse(JSON.stringify(room.state)) as RoomState);
        return;
      }

      if (msg.type === 'LEAVE_ROOM' || msg.type === 'CLOSE_ROOM') {
        localRoomRef.current = null;
        setRoomState(null);
        return;
      }

      if (msg.type === 'JOIN_ROOM' || msg.type === 'RECONNECT_ROOM') {
        setErrorMsg('En modo local solo puedes abrir una mesa en este dispositivo.');
        return;
      }

      const room = localRoomRef.current;
      if (!room) return;

      if (msg.type === 'START_HAND') {
        const res = startNewHand(room);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'PLAYER_ACTION') {
        const targetId = msg.targetPlayerId ?? playerId;
        const res = handlePlayerAction(room, targetId, msg.action, msg.amount);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'ADVANCE_ALLIN_STAGE') {
        const res = advanceAllInStage(room);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'AWARD_POTS') {
        const res = awardPots(room, msg.potWinners);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'UNDO_ACTION') {
        const res = undoLastAction(room);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'REBUY_PLAYER') {
        const res = rebuyPlayer(room, msg.targetPlayerId, msg.amount);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'ADD_LOCAL_GUEST') {
        const guestId = `guest_${Date.now().toString(36)}_${Math.random()
          .toString(36)
          .slice(2, 6)}`;
        const res = joinOrReconnectPlayer(room, guestId, msg.guestName, true);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'REMOVE_PLAYER') {
        if (room.state.stage !== 'WAITING') {
          setErrorMsg('Espera a terminar la mano para quitar un jugador.');
          return;
        }
        if (msg.targetPlayerId === room.state.hostId) {
          setErrorMsg('El anfitrión no puede eliminarse a sí mismo.');
          return;
        }
        room.state.players = room.state.players.filter(
          (p) => p.id !== msg.targetPlayerId
        );
      } else if (msg.type === 'TOGGLE_SIT_OUT') {
        const targetId = msg.targetPlayerId ?? playerId;
        const player = room.state.players.find((p) => p.id === targetId);
        if (player) player.sittingOut = !player.sittingOut;
      } else if (msg.type === 'UPDATE_SETTINGS') {
        const res = updateSettings(room, msg.settings);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      }

      setRoomState(JSON.parse(JSON.stringify(room.state)) as RoomState);
    },
    [playerId]
  );

  const sendMessage = useCallback(
    (msg: ClientMessage) => {
      if (transportRef.current === 'local') {
        processLocalMessage(msg);
        return;
      }
      if (transportRef.current === 'http') {
        void postHttpMessage(msg);
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      } else {
        pendingMessagesRef.current.push(msg);
      }
    },
    [processLocalMessage, postHttpMessage]
  );

  useEffect(() => {
    const isLocalMode = () => transportRef.current === 'local';
    if (isLocalMode()) return;

    if (!authReady) {
      setConnectionStatus('connecting');
      return;
    }

    if (!authUser) {
      let cancelled = false;
      const { httpBase } = getEndpoints();
      void probeServerHealth(httpBase).then((ok) => {
        if (cancelled || isLocalMode()) return;
        setConnectionStatus(ok ? 'auth_required' : 'offline');
      });
      return () => {
        cancelled = true;
      };
    }

    let unmounted = false;
    let wsReconnectTimer: number | null = null;
    let wsHandshakeTimer: number | null = null;
    let pingInterval: number | null = null;
    let pollInterval: number | null = null;

    const cleanupSockets = () => {
      if (wsHandshakeTimer) {
        window.clearTimeout(wsHandshakeTimer);
        wsHandshakeTimer = null;
      }
      if (wsReconnectTimer) {
        window.clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
      if (pingInterval) {
        window.clearInterval(pingInterval);
        pingInterval = null;
      }
      if (pollInterval) {
        window.clearInterval(pollInterval);
        pollInterval = null;
      }
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      if (sseRef.current) {
        sseRef.current.close();
        sseRef.current = null;
      }
    };

    const startHttpFallback = (idToken: string) => {
      if (unmounted || transportRef.current === 'http' || isLocalMode()) {
        return;
      }
      const { httpBase } = getEndpoints();
      transportRef.current = 'http';
      setConnectionStatus('connected');

      if (typeof EventSource !== 'undefined') {
        const es = new EventSource(
          `${httpBase}/api/events?clientId=${encodeURIComponent(playerId)}&token=${encodeURIComponent(idToken)}`
        );
        sseRef.current = es;
        es.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data as string) as ServerMessage;
            handleServerMessage(data);
          } catch {
            // ignore
          }
        };
      }

      while (pendingMessagesRef.current.length > 0) {
        const queued = pendingMessagesRef.current.shift();
        if (queued) void postHttpMessage(queued);
      }

      const lastRoom = activeRoomRef.current;
      if (lastRoom) {
        void postHttpMessage({
          type: 'RECONNECT_ROOM',
          roomCode: lastRoom,
          playerId,
        });
      }

      pollInterval = window.setInterval(async () => {
        if (unmounted || transportRef.current !== 'http') return;
        const code = activeRoomRef.current;
        if (!code) return;
        try {
          const res = await authFetch(
            `${httpBase}/api/rooms/${encodeURIComponent(code)}/state?playerId=${encodeURIComponent(playerId)}`,
            { cache: 'no-store' }
          );
          if (res.status === 404) {
            handleServerMessage({ type: 'ROOM_LEFT' });
            return;
          }
          if (!res.ok) return;
          const data = (await res.json()) as {
            ok?: boolean;
            state?: RoomState;
            yourPlayerId?: string;
          };
          if (data.ok && data.state) {
            handleServerMessage({
              type: 'ROOM_STATE',
              state: data.state,
              yourPlayerId: data.yourPlayerId || playerId,
            });
          }
        } catch {
          // ignore transient poll hiccup
        }
      }, 2200);
    };

    const connect = async () => {
      if (unmounted || isLocalMode()) return;
      cleanupSockets();
      transportRef.current = null;
      setConnectionStatus('connecting');

      let idToken: string;
      try {
        idToken = await authUser.getIdToken();
      } catch {
        if (!unmounted && !isLocalMode()) setConnectionStatus('auth_required');
        return;
      }
      if (unmounted || isLocalMode()) return;

      const { httpBase, wsUrl } = getEndpoints();
      const healthPromise = probeServerHealth(httpBase);

      // Sync authenticated user profile lazily on connect
      void authFetch(`${httpBase}/api/auth/session`, { method: 'POST' }).catch(
        () => {}
      );

      let wsOpened = false;
      let fallbackTriggered = false;

      const handleWsUnavailable = async () => {
        if (unmounted || wsOpened || fallbackTriggered || isLocalMode()) {
          return;
        }
        fallbackTriggered = true;
        if (wsHandshakeTimer) {
          window.clearTimeout(wsHandshakeTimer);
          wsHandshakeTimer = null;
        }
        if (wsRef.current) {
          wsRef.current.onopen = null;
          wsRef.current.onmessage = null;
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.close();
          wsRef.current = null;
        }

        const healthOk = await healthPromise;
        if (unmounted || isLocalMode()) return;
        if (healthOk) {
          startHttpFallback(idToken);
        } else {
          transportRef.current = null;
          setConnectionStatus('offline');
        }
      };

      let ws: WebSocket;
      try {
        ws = new WebSocket(`${wsUrl}?token=${encodeURIComponent(idToken)}`);
      } catch {
        void handleWsUnavailable();
        return;
      }
      wsRef.current = ws;

      wsHandshakeTimer = window.setTimeout(() => {
        if (!wsOpened && !unmounted) {
          void handleWsUnavailable();
        }
      }, 2400);

      ws.onopen = () => {
        if (unmounted || fallbackTriggered) {
          ws.close();
          return;
        }
        wsOpened = true;
        if (wsHandshakeTimer) {
          window.clearTimeout(wsHandshakeTimer);
          wsHandshakeTimer = null;
        }
        transportRef.current = 'ws';
        setConnectionStatus('connected');

        while (pendingMessagesRef.current.length > 0) {
          const queued = pendingMessagesRef.current.shift();
          if (queued) ws.send(JSON.stringify(queued));
        }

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
          handleServerMessage(data);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = (ev) => {
        if (unmounted || isLocalMode()) return;
        if (ev.code === 4401) {
          setConnectionStatus('auth_required');
          return;
        }
        if (!wsOpened) {
          void handleWsUnavailable();
          return;
        }
        transportRef.current = null;
        setConnectionStatus('connecting');
        wsReconnectTimer = window.setTimeout(() => {
          void connect();
        }, 1500);
      };

      ws.onerror = () => {
        if (!wsOpened) {
          void handleWsUnavailable();
        } else {
          ws.close();
        }
      };

      pingInterval = window.setInterval(() => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'PING' }));
        }
      }, 20000);
    };

    void connect();

    return () => {
      unmounted = true;
      cleanupSockets();
    };
  }, [
    authReady,
    authUser,
    playerId,
    retryNonce,
    handleServerMessage,
    postHttpMessage,
  ]);

  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  const handleSignIn = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setErrorMsg('No se pudo iniciar sesión con Google.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    activeRoomRef.current = null;
    localStorage.removeItem(LAST_ROOM_KEY);
    if (roomState) {
      sendMessage({ type: 'LEAVE_ROOM' });
    }
    setRoomState(null);
    await logOut();
  }, [roomState, sendMessage]);

  const retryConnection = useCallback(() => {
    transportRef.current = null;
    localRoomRef.current = null;
    setConnectionStatus('connecting');
    setRetryNonce((n) => n + 1);
  }, []);

  const enableLocalMode = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    if (sseRef.current) {
      sseRef.current.close();
      sseRef.current = null;
    }
    pendingMessagesRef.current = [];
    transportRef.current = 'local';
    setConnectionStatus('local');
  }, []);

  const createRoom = useCallback(
    (
      playerName: string,
      settings?: {
        smallBlind: number;
        bigBlind: number;
        ante: number;
        startingStack: number;
      }
    ) => {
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

  const closeRoom = useCallback(() => {
    activeRoomRef.current = null;
    localStorage.removeItem(LAST_ROOM_KEY);
    sendMessage({ type: 'CLOSE_ROOM' });
  }, [sendMessage]);

  const connected =
    connectionStatus === 'connected' || connectionStatus === 'local';

  return {
    playerId,
    authUser,
    authLoading,
    savedName,
    roomState,
    connected,
    connectionStatus,
    errorMsg,
    clearError,
    signIn: handleSignIn,
    signOut: handleSignOut,
    retryConnection,
    enableLocalMode,
    createRoom,
    joinRoom,
    leaveRoom,
    closeRoom,
    sendMessage,
  };
}
