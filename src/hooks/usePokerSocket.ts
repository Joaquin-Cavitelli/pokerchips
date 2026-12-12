import { useCallback, useEffect, useRef, useState } from 'react';
import {
  closeFirestoreRoom,
  createFirestoreRoom,
  leaveFirestoreRoom,
  mutateFirestoreRoom,
  reconnectFirestoreRoom,
  RoomBusinessError,
  subscribeFirestoreRoom,
} from '../lib/firestorePoker';
import {
  advanceAllInStage,
  awardPots,
  canControlDealerActions,
  canStartNextHand,
  createRoom as engineCreateRoom,
  generateRoomCode,
  handlePlayerAction,
  type InternalRoom,
  joinOrReconnectPlayer,
  rebuyPlayer,
  removePlayerFromRoom,
  startNewHand,
  undoLastAction,
  updateSettings,
} from '../server/pokerEngine';
import type { ClientMessage, RoomState } from '../shared/pokerTypes';

const PLAYER_ID_KEY = 'mesachip_player_id';
const PLAYER_NAME_KEY = 'mesachip_player_name';
const LAST_ROOM_KEY = 'mesachip_last_room';

export type ConnectionStatus = 'connecting' | 'connected' | 'offline' | 'local';

function getOrCreatePlayerId(): string {
  const existing = localStorage.getItem(PLAYER_ID_KEY);
  if (existing) return existing;
  const created = `plr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  localStorage.setItem(PLAYER_ID_KEY, created);
  return created;
}

export function usePokerSocket() {
  const [playerId] = useState<string>(() => getOrCreatePlayerId());
  const [savedName, setSavedName] = useState<string>(
    () => localStorage.getItem(PLAYER_NAME_KEY) || ''
  );
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(
    () => localStorage.getItem(LAST_ROOM_KEY)
  );
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connected');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const localRoomRef = useRef<InternalRoom | null>(null);

  const clearError = useCallback(() => setErrorMsg(null), []);

  const syncUrlRoomParam = useCallback((code: string | null) => {
    const url = new URL(window.location.href);
    if (code) {
      localStorage.setItem(LAST_ROOM_KEY, code);
      if (url.searchParams.get('mesa') !== code) {
        url.searchParams.set('mesa', code);
        window.history.replaceState({}, '', url.toString());
      }
    } else {
      localStorage.removeItem(LAST_ROOM_KEY);
      if (url.searchParams.has('mesa')) {
        url.searchParams.delete('mesa');
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, []);

  // Reconnect into last room on mount if present in localStorage
  useEffect(() => {
    if (connectionStatus === 'local') return;
    const savedRoom = localStorage.getItem(LAST_ROOM_KEY);
    if (!savedRoom) return;

    let cancelled = false;
    void reconnectFirestoreRoom(savedRoom, playerId)
      .then((state) => {
        if (cancelled) return;
        if (!state) {
          setActiveRoomCode(null);
          setRoomState(null);
          syncUrlRoomParam(null);
        } else {
          setRoomState(state);
          setActiveRoomCode(state.code);
        }
      })
      .catch(() => {
        // subscription below handles transient issues
      });

    return () => {
      cancelled = true;
    };
  }, [playerId, connectionStatus, syncUrlRoomParam]);

  // Live Firestore onSnapshot listener for active room
  useEffect(() => {
    if (connectionStatus === 'local' || !activeRoomCode) return;

    const unsubscribe = subscribeFirestoreRoom(
      activeRoomCode,
      (nextRoom) => {
        if (!nextRoom) {
          // Room was closed / deleted from Firestore
          setRoomState(null);
          setActiveRoomCode(null);
          syncUrlRoomParam(null);
          return;
        }
        setRoomState(nextRoom);
        syncUrlRoomParam(nextRoom.code);
      },
      (err) => {
        console.error('Firestore room subscription error:', err);
        setErrorMsg('No se pudo sincronizar la mesa en tiempo real.');
      }
    );

    return unsubscribe;
  }, [activeRoomCode, connectionStatus, syncUrlRoomParam]);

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
        if (!canStartNextHand(room.state, playerId)) {
          setErrorMsg('Solo el siguiente dealer puede iniciar la mano.');
          return;
        }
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
        if (!canControlDealerActions(room.state, playerId)) {
          setErrorMsg('Solo el dealer puede decidir quién se lleva el pozo.');
          return;
        }
        const res = awardPots(room, msg.potWinners);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
      } else if (msg.type === 'UNDO_ACTION') {
        const res = undoLastAction(room, playerId);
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
        const res = removePlayerFromRoom(room, msg.targetPlayerId);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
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
      if (connectionStatus === 'local') {
        processLocalMessage(msg);
        return;
      }

      const code = activeRoomCode || roomState?.code;
      if (!code) return;

      const handleError = (err: unknown) => {
        if (err instanceof RoomBusinessError) {
          setErrorMsg(err.message);
        } else {
          console.error('Firestore action error:', err);
          setErrorMsg('No se pudo actualizar la mesa. Intenta nuevamente.');
        }
      };

      if (msg.type === 'LEAVE_ROOM') {
        setActiveRoomCode(null);
        setRoomState(null);
        syncUrlRoomParam(null);
        void leaveFirestoreRoom(code, playerId).catch(handleError);
        return;
      }

      if (msg.type === 'CLOSE_ROOM') {
        void closeFirestoreRoom(code, playerId)
          .then(() => {
            setActiveRoomCode(null);
            setRoomState(null);
            syncUrlRoomParam(null);
          })
          .catch(handleError);
        return;
      }

      void mutateFirestoreRoom(code, (room) => {
        const isHost = room.state.hostId === playerId;

        if (msg.type === 'START_HAND') {
          if (!canStartNextHand(room.state, playerId)) {
            return {
              ok: false,
              error: 'Solo el siguiente dealer puede iniciar la mano.',
            };
          }
          return startNewHand(room);
        }
        if (msg.type === 'PLAYER_ACTION') {
          const targetId = msg.targetPlayerId ?? playerId;
          const targetPlayer = room.state.players.find((p) => p.id === targetId);
          if (!targetPlayer) {
            return { ok: false, error: 'Jugador no encontrado.' };
          }
          const canControl =
            targetId === playerId ||
            (isHost && (targetPlayer.isLocalGuest || !targetPlayer.connected));
          if (!canControl) {
            return { ok: false, error: 'Solo puedes actuar en tu turno.' };
          }
          return handlePlayerAction(room, targetId, msg.action, msg.amount);
        }
        if (msg.type === 'ADVANCE_ALLIN_STAGE') {
          return advanceAllInStage(room);
        }
        if (msg.type === 'AWARD_POTS') {
          if (!canControlDealerActions(room.state, playerId)) {
            return {
              ok: false,
              error: 'Solo el dealer puede decidir quién se lleva el pozo.',
            };
          }
          return awardPots(room, msg.potWinners);
        }
        if (msg.type === 'UNDO_ACTION') {
          return undoLastAction(room, playerId);
        }
        if (msg.type === 'REBUY_PLAYER') {
          if (!isHost && msg.targetPlayerId !== playerId) {
            return {
              ok: false,
              error: 'Solo el anfitrión o el jugador pueden recomprar.',
            };
          }
          return rebuyPlayer(room, msg.targetPlayerId, msg.amount);
        }
        if (msg.type === 'ADD_LOCAL_GUEST') {
          if (!isHost) {
            return {
              ok: false,
              error: 'Solo el anfitrión puede agregar invitados presenciales.',
            };
          }
          const guestId = `guest_${Date.now().toString(36)}_${Math.random()
            .toString(36)
            .slice(2, 6)}`;
          return joinOrReconnectPlayer(room, guestId, msg.guestName, true);
        }
        if (msg.type === 'REMOVE_PLAYER') {
          if (!isHost) {
            return { ok: false, error: 'Solo el anfitrión puede quitar jugadores.' };
          }
          return removePlayerFromRoom(room, msg.targetPlayerId);
        }
        if (msg.type === 'TOGGLE_SIT_OUT') {
          const targetId = msg.targetPlayerId ?? playerId;
          if (targetId !== playerId && !isHost) {
            return { ok: false, error: 'Sin permisos para cambiar estado.' };
          }
          const player = room.state.players.find((p) => p.id === targetId);
          if (player) player.sittingOut = !player.sittingOut;
          return { ok: true };
        }
        if (msg.type === 'UPDATE_SETTINGS') {
          if (!isHost) {
            return {
              ok: false,
              error: 'Solo el anfitrión puede ajustar las ciegas.',
            };
          }
          return updateSettings(room, msg.settings);
        }
        return { ok: true };
      })
        .then((nextState) => {
          setRoomState(nextState);
        })
        .catch(handleError);
    },
    [
      connectionStatus,
      activeRoomCode,
      roomState?.code,
      playerId,
      processLocalMessage,
      syncUrlRoomParam,
    ]
  );

  useEffect(() => {
    if (!errorMsg) return;
    const t = window.setTimeout(() => setErrorMsg(null), 4000);
    return () => window.clearTimeout(t);
  }, [errorMsg]);

  const retryConnection = useCallback(() => {
    localRoomRef.current = null;
    setConnectionStatus('connected');
  }, []);

  const enableLocalMode = useCallback(() => {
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

      if (connectionStatus === 'local') {
        processLocalMessage({
          type: 'CREATE_ROOM',
          playerName: clean,
          playerId,
          settings,
        });
        return;
      }

      void createFirestoreRoom(playerId, clean, settings)
        .then((created) => {
          setRoomState(created);
          setActiveRoomCode(created.code);
          syncUrlRoomParam(created.code);
        })
        .catch((err) => {
          if (err instanceof RoomBusinessError) {
            setErrorMsg(err.message);
          } else {
            console.error('Failed to create Firestore room:', err);
            setErrorMsg('No se pudo abrir la mesa. Intenta nuevamente.');
          }
        });
    },
    [playerId, connectionStatus, processLocalMessage, syncUrlRoomParam]
  );

  const joinRoom = useCallback(
    (roomCode: string, playerName: string) => {
      const clean = playerName.trim() || 'Jugador';
      const cleanCode = roomCode.toUpperCase().trim();
      localStorage.setItem(PLAYER_NAME_KEY, clean);
      setSavedName(clean);

      if (connectionStatus === 'local') {
        processLocalMessage({
          type: 'JOIN_ROOM',
          roomCode: cleanCode,
          playerName: clean,
          playerId,
        });
        return;
      }

      void mutateFirestoreRoom(cleanCode, (room) =>
        joinOrReconnectPlayer(room, playerId, clean, false)
      )
        .then((joined) => {
          setRoomState(joined);
          setActiveRoomCode(joined.code);
          syncUrlRoomParam(joined.code);
        })
        .catch((err) => {
          if (err instanceof RoomBusinessError) {
            setErrorMsg(err.message);
          } else {
            console.error('Failed to join Firestore room:', err);
            setErrorMsg(`No se pudo entrar a la mesa "${cleanCode}".`);
          }
        });
    },
    [playerId, connectionStatus, processLocalMessage, syncUrlRoomParam]
  );

  const leaveRoom = useCallback(() => {
    sendMessage({ type: 'LEAVE_ROOM' });
  }, [sendMessage]);

  const closeRoom = useCallback(() => {
    sendMessage({ type: 'CLOSE_ROOM' });
  }, [sendMessage]);

  return {
    playerId,
    savedName,
    roomState,
    connected: connectionStatus === 'connected' || connectionStatus === 'local',
    connectionStatus,
    errorMsg,
    clearError,
    retryConnection,
    enableLocalMode,
    createRoom,
    joinRoom,
    leaveRoom,
    closeRoom,
    sendMessage,
  };
}
