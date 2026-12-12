import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Layers,
  LogIn,
  Plus,
  RefreshCw,
  Smartphone,
  Users,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ConnectionStatus } from '../hooks/usePokerSocket';

interface LobbyViewProps {
  initialRoomCode?: string;
  initialName?: string;
  authUser: User | null;
  authLoading: boolean;
  connected: boolean;
  connectionStatus: ConnectionStatus;
  onSignIn: () => void;
  onSignOut: () => void;
  onRetryConnection: () => void;
  onEnableLocalMode: () => void;
  onCreateRoom: (
    playerName: string,
    settings: { smallBlind: number; bigBlind: number; ante: number; startingStack: number }
  ) => void;
  onJoinRoom: (roomCode: string, playerName: string) => void;
}

const BLIND_PRESETS = [
  { label: '5 / 10', sb: 5, bb: 10 },
  { label: '10 / 20', sb: 10, bb: 20 },
  { label: '25 / 50', sb: 25, bb: 50 },
  { label: '50 / 100', sb: 50, bb: 100 },
];

const STACK_PRESETS = [500, 1000, 2500, 5000];

export function LobbyView({
  initialRoomCode = '',
  initialName = '',
  authUser,
  authLoading,
  connected,
  connectionStatus,
  onSignIn,
  onSignOut,
  onRetryConnection,
  onEnableLocalMode,
  onCreateRoom,
  onJoinRoom,
}: LobbyViewProps) {
  const [mode, setMode] = useState<'join' | 'create'>(initialRoomCode ? 'join' : 'create');
  const [playerName, setPlayerName] = useState(initialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [blindIdx, setBlindIdx] = useState(1);
  const [startingStack, setStartingStack] = useState(1000);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode.toUpperCase());
      setMode('join');
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (initialName && !playerName) {
      setPlayerName(initialName);
    }
  }, [initialName, playerName]);

  useEffect(() => {
    if (connectionStatus === 'local' && mode === 'join') {
      setMode('create');
    }
  }, [connectionStatus, mode]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const blind = BLIND_PRESETS[blindIdx];
    onCreateRoom(playerName.trim() || 'Anfitrión', {
      smallBlind: blind.sb,
      bigBlind: blind.bb,
      ante: 0,
      startingStack,
    });
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomCode.trim()) return;
    onJoinRoom(roomCode.trim(), playerName.trim() || 'Jugador');
  };

  const buttonIdleLabel =
    connectionStatus === 'offline'
      ? 'Sin servidor'
      : connectionStatus === 'auth_required'
        ? 'Inicia sesión para jugar'
        : 'Conectando...';

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-6 sm:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
      {/* Left Hero Copy */}
      <div className="lg:col-span-6 flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <p className="text-xs font-semibold tracking-wide text-emerald-700 dark:text-emerald-400">
            Cartas físicas · Fichas digitales sincronizadas
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] [text-wrap:balance]">
            Juega póker con tu mazo, sin llevar fichas.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-lg">
            Cada jugador apuesta desde su celular en tiempo real. El pozo, las ciegas, las cartas de etapa y las estadísticas se sincronizan al instante en toda la mesa.
          </p>
        </div>

        {/* 3 concise functional highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Pozo en vivo entre celulares
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Escanea el QR de la mesa y suma apuestas con gestos táctiles.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Etapas con cartas Joker
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preflop boca abajo y Flop, Turn y River boca arriba para seguir el ritmo físico.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Interactive Card */}
      <div className="lg:col-span-6">
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-7 shadow-sm flex flex-col gap-5">
          {/* Google Sign-In Gate when server is ready and user is not signed in */}
          {connectionStatus === 'auth_required' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 flex flex-col gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Inicia sesión para crear o unirte a una mesa
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Usa tu cuenta de Google para sincronizar fichas en línea entre dispositivos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={onSignIn}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{authLoading ? 'Abriendo Google...' : 'Continuar con Google'}</span>
                </button>
                <button
                  type="button"
                  onClick={onEnableLocalMode}
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Modo local (1 celular)
                </button>
              </div>
            </div>
          )}

          {/* Signed-in indicator */}
          {authUser && connectionStatus !== 'local' && (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate">
                Sesión:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {authUser.displayName || authUser.email}
                </strong>
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-semibold shrink-0"
              >
                Salir
              </button>
            </div>
          )}

          {/* Offline / Local mode helper banner */}
          {connectionStatus === 'offline' && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex flex-col gap-2.5">
              <div className="flex items-start gap-2.5">
                <WifiOff className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <p className="font-semibold">No se detectó el servidor de mesas</p>
                  <p className="text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                    Para jugar entre varios celulares, el hosting debe iniciar Node (<span className="font-mono-num font-semibold">npm start</span>), no solo archivos estáticos.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-100 flex items-center gap-1.5 hover:bg-amber-100/60 dark:hover:bg-slate-700 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={onEnableLocalMode}
                  className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Modo local (1 celular)
                </button>
              </div>
            </div>
          )}

          {connectionStatus === 'local' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-700 dark:text-slate-300 font-medium">
                Modo local activo · Todos juegan desde este dispositivo
              </span>
              <button
                type="button"
                onClick={onRetryConnection}
                className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline shrink-0"
              >
                Reconectar
              </button>
            </div>
          )}

          {/* Segmented Mode Switch */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setMode('create')}
              className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                mode === 'create'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Crear mesa
            </button>
            <button
              type="button"
              disabled={connectionStatus === 'local'}
              onClick={() => setMode('join')}
              className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap disabled:opacity-40 ${
                mode === 'join'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Unirse con código
            </button>
          </div>

          {mode === 'create' ? (
            <form onSubmit={handleCreate} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="create-name"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Tu nombre en la mesa
                </label>
                <input
                  id="create-name"
                  type="text"
                  maxLength={20}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Ej: Joaquín"
                  className="w-full h-12 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ciegas iniciales (SB / BB)
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {BLIND_PRESETS.map((b, i) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => setBlindIdx(i)}
                      className={`min-h-[42px] rounded-xl font-mono-num text-xs font-semibold border transition-all ${
                        blindIdx === i
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Fichas iniciales por jugador
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {STACK_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStartingStack(s)}
                      className={`min-h-[42px] rounded-xl font-mono-num text-xs font-semibold border transition-all ${
                        startingStack === s
                          ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {s.toLocaleString('es-AR')}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={!connected}
                className="mt-1 w-full min-h-[50px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/15 active:scale-[0.98] transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>{connected ? 'Abrir nueva mesa' : buttonIdleLabel}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoin} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="join-code"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Código de mesa
                </label>
                <input
                  id="join-code"
                  type="text"
                  maxLength={6}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Ej: K7M2"
                  className="w-full h-14 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 font-mono-num text-xl font-bold tracking-[0.2em] uppercase text-center text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="join-name"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Tu nombre
                </label>
                <input
                  id="join-name"
                  type="text"
                  maxLength={20}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Ej: Sofía"
                  className="w-full h-12 px-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <button
                type="submit"
                disabled={!connected || !roomCode.trim()}
                className="mt-1 w-full min-h-[50px] rounded-2xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 text-white dark:text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
              >
                <span>{connected ? 'Entrar a la mesa' : buttonIdleLabel}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
