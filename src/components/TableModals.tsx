import {
  Check,
  Copy,
  LogOut,
  Moon,
  Plus,
  Sun,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { Player, RoomState, TableSettings } from '../shared/pokerTypes';
import { getNextHandDealerPlayer } from '../server/pokerEngine';

interface InviteModalProps {
  room: RoomState;
  isHost: boolean;
  onClose: () => void;
  onAddLocalGuest: (name: string) => void;
}

export function InviteModal({
  room,
  isHost,
  onClose,
  onAddLocalGuest,
}: InviteModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [guestName, setGuestName] = useState('');

  const shareLink = `${window.location.origin}?mesa=${room.code}`;

  useEffect(() => {
    QRCode.toDataURL(shareLink, {
      width: 240,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrUrl)
      .catch(() => {});
  }, [shareLink]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback ignored
    }
  };

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) return;
    onAddLocalGuest(guestName.trim());
    setGuestName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Invitar jugadores a la mesa
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Escanea el código QR desde otro celular
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 py-2">
          {qrUrl ? (
            <div className="p-3 rounded-2xl bg-white border border-slate-200 shadow-sm">
              <img
                src={qrUrl}
                alt={`Código QR para mesa ${room.code}`}
                className="w-44 h-44"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : (
            <div className="w-44 h-44 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
          )}

          <div className="text-center">
            <span className="text-xs text-slate-500 dark:text-slate-400">Código de mesa</span>
            <p className="font-mono-num text-3xl font-bold tracking-[0.2em] text-slate-900 dark:text-white">
              {room.code}
            </p>
          </div>

          <button
            type="button"
            onClick={copyLink}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Enlace copiado' : 'Copiar enlace de invitación'}</span>
          </button>
        </div>

        {isHost && room.players.length < 9 && (
          <form
            onSubmit={handleAddGuest}
            className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2"
          >
            <label
              htmlFor="guest-name"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
            >
              <UserPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Sumar jugador sin celular (gestionado por ti)
            </label>
            <div className="flex gap-2">
              <input
                id="guest-name"
                type="text"
                maxLength={20}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Nombre del invitado"
                className="flex-1 h-11 px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="submit"
                disabled={!guestName.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
              >
                Agregar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface PlayerDetailModalProps {
  player: Player;
  room: RoomState;
  yourPlayerId: string;
  onClose: () => void;
  onRebuy: (playerId: string, amount: number) => void;
  onToggleSitOut: (playerId: string) => void;
  onRemovePlayer: (playerId: string) => void;
}

export function PlayerDetailModal({
  player,
  room,
  yourPlayerId,
  onClose,
  onRebuy,
  onToggleSitOut,
  onRemovePlayer,
}: PlayerDetailModalProps) {
  const isHost = room.hostId === yourPlayerId;
  const canManage = isHost || player.id === yourPlayerId;
  const net = player.stack - player.totalBuyIn;
  const vpip =
    player.stats.handsPlayed > 0
      ? Math.round((player.stats.vpipCount / player.stats.handsPlayed) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0"
              style={{ backgroundColor: player.avatarColor }}
            >
              {player.name.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                {player.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                Fichas: {player.stack.toLocaleString('es-AR')} · Balance:{' '}
                <span
                  className={
                    net >= 0
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-rose-600 dark:text-rose-400 font-semibold'
                  }
                >
                  {net > 0 ? `+${net}` : net}
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mini stats */}
        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Ganadas</p>
            <p className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
              {player.stats.handsWon}/{player.stats.handsPlayed}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">VPIP</p>
            <p className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
              {vpip}%
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Recompras</p>
            <p className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
              {player.stats.rebuys}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Recomprar fichas
            </span>
            <div className="grid grid-cols-3 gap-2">
              {[
                Math.round(room.settings.startingStack * 0.5),
                room.settings.startingStack,
                room.settings.startingStack * 2,
              ].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    onRebuy(player.id, amt);
                    onClose();
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-emerald-500 font-mono-num text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  {amt.toLocaleString('es-AR')}
                </button>
              ))}
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  onToggleSitOut(player.id);
                  onClose();
                }}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {player.sittingOut ? 'Volver a la mesa' : 'Marcar ausente'}
              </button>

              {isHost && player.id !== room.hostId && room.stage === 'WAITING' && (
                <button
                  type="button"
                  onClick={() => {
                    onRemovePlayer(player.id);
                    onClose();
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Quitar
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface SettingsPanelProps {
  room: RoomState;
  yourPlayerId: string;
  theme: 'light' | 'dark';
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onUpdateSettings: (partial: Partial<TableSettings>) => void;
  onLeaveRoom: () => void;
  onCloseRoom: () => void;
}

export function SettingsPanel({
  room,
  yourPlayerId,
  theme,
  soundEnabled,
  onToggleTheme,
  onToggleSound,
  onUpdateSettings,
  onLeaveRoom,
  onCloseRoom,
}: SettingsPanelProps) {
  const isHost = room.hostId === yourPlayerId;
  const [sb, setSb] = useState(room.settings.smallBlind);
  const [bb, setBb] = useState(room.settings.bigBlind);
  const [ante, setAnte] = useState(room.settings.ante);

  useEffect(() => {
    setSb(room.settings.smallBlind);
    setBb(room.settings.bigBlind);
    setAnte(room.settings.ante);
  }, [room.settings]);

  const handleSaveBlinds = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({ smallBlind: sb, bigBlind: bb, ante });
  };

  return (
    <div className="w-full max-w-xl mx-auto flex flex-col gap-4">
      {/* Appearance & Audio */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        <div className="pb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Tema visual</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {theme === 'light' ? 'Modo claro activo' : 'Modo oscuro activo'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-semibold flex items-center gap-2"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            <span>{theme === 'light' ? 'Cambiar a oscuro' : 'Cambiar a claro'}</span>
          </button>
        </div>

        <div className="pt-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">Sonidos táctiles</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Fichas, cartas y aviso de turno
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleSound}
            className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-semibold flex items-center gap-2"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundEnabled ? 'Activados' : 'Silenciados'}</span>
          </button>
        </div>
      </div>

      {/* Host Blind Settings */}
      <form
        onSubmit={handleSaveBlinds}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-3"
      >
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Estructura de ciegas
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isHost
              ? room.stage === 'WAITING'
                ? 'Ajusta las ciegas antes de la siguiente mano'
                : 'Disponible al terminar la mano actual'
              : 'Solo el anfitrión puede modificar las ciegas'}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ciega Pequeña
            </label>
            <input
              type="number"
              min={1}
              disabled={!isHost || room.stage !== 'WAITING'}
              value={sb}
              onChange={(e) => {
                const v = Math.max(1, Number(e.target.value));
                setSb(v);
                if (bb < v * 2) setBb(v * 2);
              }}
              className="mt-1 w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono-num text-sm text-slate-900 dark:text-white disabled:opacity-50"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ciega Grande
            </label>
            <input
              type="number"
              min={2}
              disabled={!isHost || room.stage !== 'WAITING'}
              value={bb}
              onChange={(e) => setBb(Math.max(2, Number(e.target.value)))}
              className="mt-1 w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono-num text-sm text-slate-900 dark:text-white disabled:opacity-50"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ante
            </label>
            <input
              type="number"
              min={0}
              disabled={!isHost || room.stage !== 'WAITING'}
              value={ante}
              onChange={(e) => setAnte(Math.max(0, Number(e.target.value)))}
              className="mt-1 w-full h-11 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono-num text-sm text-slate-900 dark:text-white disabled:opacity-50"
            />
          </div>
        </div>

        {isHost && (
          <button
            type="submit"
            disabled={room.stage !== 'WAITING'}
            className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-xs disabled:opacity-40"
          >
            Guardar ciegas
          </button>
        )}
      </form>

      {/* Leave or Close Room */}
      <div className="flex flex-col gap-2">
        {isHost && (
          <button
            type="button"
            onClick={onCloseRoom}
            className="w-full min-h-[48px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>Cerrar mesa</span>
          </button>
        )}
        <button
          type="button"
          onClick={onLeaveRoom}
          className="w-full min-h-[48px] rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 font-semibold text-sm flex items-center justify-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          <span>Salir de la mesa</span>
        </button>
      </div>
    </div>
  );
}

interface PlayersListModalProps {
  room: RoomState;
  yourPlayerId: string;
  onClose: () => void;
  onSelectPlayer: (player: Player) => void;
  onOpenInvite: () => void;
}

export function PlayersListModal({
  room,
  yourPlayerId,
  onClose,
  onSelectPlayer,
  onOpenInvite,
}: PlayersListModalProps) {
  const sortedPlayers = [...room.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const displayDealerSeatIndex =
    room.stage === 'WAITING'
      ? (getNextHandDealerPlayer(room)?.seatIndex ?? room.dealerSeatIndex)
      : room.dealerSeatIndex;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col gap-4 max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden shrink-0" />

        <div className="flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Jugadores en mesa ({sortedPlayers.length}/9)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Toca un jugador para recomprar fichas o gestionar su asiento
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex flex-col gap-2 overflow-y-auto pr-0.5">
          {sortedPlayers.map((player) => {
            const isTurn = room.activeTurnPlayerId === player.id;
            const isMe = player.id === yourPlayerId;
            const isDealer = displayDealerSeatIndex === player.seatIndex;
            const isSB =
              room.smallBlindSeatIndex === player.seatIndex && room.stage !== 'WAITING';
            const isBB =
              room.bigBlindSeatIndex === player.seatIndex && room.stage !== 'WAITING';

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelectPlayer(player);
                }}
                className={`w-full text-left rounded-2xl p-3 border transition-all flex items-center justify-between gap-3 ${
                  isTurn
                    ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-500 dark:border-emerald-400'
                    : player.folded
                    ? 'bg-slate-50 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800/70 opacity-60'
                    : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{ backgroundColor: player.avatarColor }}
                  >
                    {player.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {player.name}
                      </span>
                      {isMe && (
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          (Tú)
                        </span>
                      )}
                      {isTurn && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                          · Turno
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {player.sittingOut
                        ? 'Ausente'
                        : !player.connected && !player.isLocalGuest
                        ? 'Desconectado'
                        : player.lastAction || (player.inCurrentHand ? 'En mano' : 'Listo')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="flex items-center gap-1">
                    {isDealer && (
                      <span className="w-5 h-5 rounded-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[10px] font-bold flex items-center justify-center">
                        D
                      </span>
                    )}
                    {isSB && (
                      <span className="px-1.5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold flex items-center justify-center">
                        SB
                      </span>
                    )}
                    {isBB && (
                      <span className="px-1.5 h-5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold flex items-center justify-center">
                        BB
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                      {player.stack.toLocaleString('es-AR')}
                    </p>
                    {player.currentBet > 0 && (
                      <p className="font-mono-num text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Apuesta {player.currentBet.toLocaleString('es-AR')}
                      </p>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {sortedPlayers.length < 9 && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenInvite();
            }}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shrink-0 active:scale-[0.98] transition-all"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invitar o sumar jugador</span>
          </button>
        )}
      </div>
    </div>
  );
}
