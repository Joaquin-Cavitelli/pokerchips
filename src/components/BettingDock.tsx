import { ArrowUp, RotateCcw, Undo2 } from 'lucide-react';
import { motion, useMotionValue, useTransform } from 'motion/react';
import type React from 'react';
import { useRef } from 'react';
import type { Player, PlayerActionType, RoomState } from '../shared/pokerTypes';
import { soundFX } from '../utils/sound';
import { PokerChip } from './PokerChip';

export interface ChipOriginRects {
  byTier: Record<number, DOMRect>;
  fallbackRect?: DOMRect;
}

interface BettingDockProps {
  room: RoomState;
  yourPlayerId: string;
  stagedTotalBet: number;
  hasPressedChips: boolean;
  isCommitting?: boolean;
  onTapChip: (value: number, tierIdx: number, rect: DOMRect) => void;
  onSetStagedBet: (totalBet: number) => void;
  onResetStaged: () => void;
  onCommitBet: (
    action: PlayerActionType,
    amount?: number,
    targetPlayerId?: string,
    originRects?: ChipOriginRects
  ) => void;
  onAction: (action: PlayerActionType, amount?: number, targetPlayerId?: string) => void;
  onUndo: () => void;
}

export function BettingDock({
  room,
  yourPlayerId,
  stagedTotalBet,
  hasPressedChips,
  isCommitting = false,
  onTapChip,
  onSetStagedBet,
  onResetStaged,
  onCommitBet,
  onAction,
  onUndo,
}: BettingDockProps) {
  const chipTrayRef = useRef<HTMLDivElement | null>(null);
  const betButtonRef = useRef<HTMLButtonElement | null>(null);

  const isHost = room.hostId === yourPlayerId;
  const activePlayer: Player | undefined = room.players.find(
    (p) => p.id === room.activeTurnPlayerId
  );

  const canActForActive = Boolean(
    activePlayer &&
      (activePlayer.id === yourPlayerId ||
        (isHost && (activePlayer.isLocalGuest || !activePlayer.connected)))
  );

  const actingPlayer = canActForActive ? activePlayer : undefined;
  const myPlayer = room.players.find((p) => p.id === yourPlayerId);

  const toCall = actingPlayer ? Math.max(0, room.currentBet - actingPlayer.currentBet) : 0;
  const maxTotalBet = actingPlayer ? actingPlayer.currentBet + actingPlayer.stack : 0;
  const minRaiseTarget = actingPlayer
    ? Math.min(
        maxTotalBet,
        room.currentBet === 0
          ? room.settings.bigBlind
          : room.currentBet + room.minRaiseDelta
      )
    : 0;

  const dragY = useMotionValue(0);
  const swipeHintOpacity = useTransform(dragY, [0, -56], [0.65, 1]);
  const swipeScale = useTransform(dragY, [0, -64], [1, 1.04]);

  // If waiting or showdown, hide dock
  if (room.stage === 'WAITING' || room.stage === 'SHOWDOWN') {
    return null;
  }

  if (room.allInRunoutPending) {
    return (
      <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-4 py-3 pb-safe">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium">
            Jugadores All-In · Esperando revelar cartas en mesa
          </p>
          {room.canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Deshacer
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!actingPlayer) {
    return (
      <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-4 py-3 pb-safe">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Turno de {activePlayer?.name ?? '...'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
              {myPlayer
                ? `Tus fichas: ${myPlayer.stack.toLocaleString('es-AR')}${myPlayer.folded ? ' · Retirado' : ''}`
                : 'Observando mesa'}
            </p>
          </div>
          {room.canUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Deshacer
            </button>
          )}
        </div>
      </div>
    );
  }

  const chipValues = room.settings.chipValues;
  const canRaise = actingPlayer.stack > toCall;
  const isOpeningBet = room.currentBet === 0;
  const effectiveStaged = hasPressedChips
    ? Math.min(maxTotalBet, stagedTotalBet)
    : Math.min(maxTotalBet, Math.max(minRaiseTarget, stagedTotalBet));
  const isBelowMinRaise =
    hasPressedChips && effectiveStaged < minRaiseTarget && effectiveStaged < maxTotalBet;
  const chipsNeededForStaged = Math.max(0, effectiveStaged - actingPlayer.currentBet);
  const isAllInStaged = effectiveStaged >= maxTotalBet;

  const collectOriginRects = (fallbackEl?: HTMLElement | null): ChipOriginRects => {
    const byTier: Record<number, DOMRect> = {};
    if (chipTrayRef.current) {
      const buttons = chipTrayRef.current.querySelectorAll('button');
      buttons.forEach((btn, idx) => {
        const r = btn.getBoundingClientRect();
        if (r.width > 0) byTier[idx] = r;
      });
    }
    return {
      byTier,
      fallbackRect: fallbackEl?.getBoundingClientRect(),
    };
  };

  const handleChipClick = (
    val: number,
    tierIdx: number,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (isCommitting) return;
    soundFX.chipClick(tierIdx);
    const rect = e.currentTarget.getBoundingClientRect();
    onTapChip(val, tierIdx, rect);
  };

  const setPreset = (target: number) => {
    if (isCommitting) return;
    soundFX.chipClick(1);
    const clamped = Math.min(maxTotalBet, Math.max(minRaiseTarget, Math.floor(target)));
    onSetStagedBet(clamped);
  };

  const commitPrimaryBet = (btnEl?: HTMLElement | null) => {
    if (isCommitting) return;
    const origins = collectOriginRects(btnEl ?? betButtonRef.current);
    if (isAllInStaged) {
      onCommitBet('ALL_IN', undefined, actingPlayer.id, origins);
      return;
    }
    const actionType: PlayerActionType = isOpeningBet ? 'BET' : 'RAISE';
    onCommitBet(actionType, effectiveStaged, actingPlayer.id, origins);
  };

  const stepUnit = chipValues[0] || 5;
  const potHalf = room.currentBet + Math.max(room.settings.bigBlind, Math.floor(room.pot * 0.5));
  const potFull = room.currentBet + Math.max(room.settings.bigBlind, room.pot);

  const controllingGuest = actingPlayer.id !== yourPlayerId;

  return (
    <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 sm:px-5 pt-2.5 pb-3 pb-safe shadow-[0_-8px_30px_rgba(15,23,42,0.06)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.4)]">
      <div className="max-w-2xl mx-auto flex flex-col gap-2.5">
        {/* Turn header */}
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">
              {controllingGuest ? `Actuando por ${actingPlayer.name}` : 'Tu turno'}
            </span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="font-mono-num text-slate-600 dark:text-slate-300 whitespace-nowrap">
              Fichas: {actingPlayer.stack.toLocaleString('es-AR')}
            </span>
          </div>
          {room.canUndo && (
            <button
              type="button"
              onClick={onUndo}
              disabled={isCommitting}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Deshacer
            </button>
          )}
        </div>

        {/* Chip tray + Presets + Slider (only if player can bet/raise) */}
        {canRaise && (
          <>
            {/* Tap-to-stack chips */}
            <div className="flex items-center justify-between gap-2">
              <div
                ref={chipTrayRef}
                className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-1.5 px-0.5"
              >
                {chipValues.map((val, idx) => (
                  <PokerChip
                    key={val}
                    value={val}
                    tier={idx}
                    size="sm"
                    disabled={isCommitting || effectiveStaged >= maxTotalBet}
                    onClick={(e) => handleChipClick(val, idx, e)}
                  />
                ))}
              </div>
              <button
                type="button"
                disabled={isCommitting}
                onClick={() => {
                  soundFX.chipClick(-1);
                  onResetStaged();
                }}
                className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1 shrink-0 transition-colors disabled:opacity-40"
                aria-label="Limpiar montoncito"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Mín
              </button>
            </div>

            {/* Quick Sizing & Slider */}
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isCommitting}
                  onClick={() => setPreset(potHalf)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  ½ Pozo
                </button>
                <button
                  type="button"
                  disabled={isCommitting}
                  onClick={() => setPreset(potFull)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  Pozo
                </button>
                <button
                  type="button"
                  disabled={isCommitting}
                  onClick={() => setPreset(maxTotalBet)}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/60 transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  All-In
                </button>
              </div>
              <input
                type="range"
                disabled={isCommitting}
                min={minRaiseTarget}
                max={maxTotalBet}
                step={Math.min(stepUnit, Math.max(1, maxTotalBet - minRaiseTarget))}
                value={Math.max(minRaiseTarget, effectiveStaged)}
                onChange={(e) => onSetStagedBet(Number(e.target.value))}
                className="poker-slider w-full bg-slate-200 dark:bg-slate-700"
                aria-label="Ajustar monto de apuesta"
              />
            </div>
          </>
        )}

        {/* Primary Action Row with Swipe-Up Gesture to Bet */}
        <div className="grid grid-cols-12 gap-2 items-stretch">
          {/* Fold */}
          <button
            type="button"
            disabled={isCommitting}
            onClick={() => {
              soundFX.cardFlip();
              onAction('FOLD', undefined, actingPlayer.id);
            }}
            className="col-span-3 min-h-[48px] rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold text-xs sm:text-sm hover:bg-rose-100 dark:hover:bg-rose-900/50 active:scale-[0.97] transition-all whitespace-nowrap disabled:opacity-40"
          >
            Retirarse
          </button>

          {/* Check or Call */}
          <button
            type="button"
            disabled={isCommitting}
            onClick={(e) => {
              if (toCall === 0) {
                soundFX.chipClick(0);
                onAction('CHECK', undefined, actingPlayer.id);
              } else {
                const origins = collectOriginRects(e.currentTarget);
                onCommitBet('CALL', undefined, actingPlayer.id, origins);
              }
            }}
            className={`${canRaise ? 'col-span-4' : 'col-span-9'} min-h-[48px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-xs sm:text-sm hover:bg-slate-800 dark:hover:bg-white active:scale-[0.97] transition-all flex flex-col items-center justify-center leading-tight px-2 whitespace-nowrap disabled:opacity-50`}
          >
            {toCall === 0 ? (
              <span>Pasar</span>
            ) : (
              <>
                <span>{toCall >= actingPlayer.stack ? 'All-In' : 'Igualar'}</span>
                <span className="font-mono-num text-[11px] opacity-85">
                  {Math.min(toCall, actingPlayer.stack).toLocaleString('es-AR')}
                </span>
              </>
            )}
          </button>

          {/* Bet / Raise with Swipe-Up Gesture */}
          {canRaise && (
            <motion.button
              ref={betButtonRef}
              type="button"
              disabled={isCommitting || isBelowMinRaise}
              drag={isCommitting || isBelowMinRaise ? false : 'y'}
              dragConstraints={{ top: -72, bottom: 0 }}
              dragElastic={0.18}
              style={{ y: dragY, scale: swipeScale }}
              onDragEnd={(_, info) => {
                if (
                  !isCommitting &&
                  !isBelowMinRaise &&
                  (info.offset.y < -42 || info.velocity.y < -320)
                ) {
                  commitPrimaryBet();
                }
              }}
              onClick={(e) => commitPrimaryBet(e.currentTarget)}
              whileTap={isCommitting || isBelowMinRaise ? undefined : { scale: 0.97 }}
              className="col-span-5 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-600 dark:disabled:text-slate-300 disabled:shadow-none disabled:cursor-not-allowed text-white font-semibold text-xs sm:text-sm shadow-md shadow-emerald-600/20 flex items-center justify-center gap-1.5 px-2.5 touch-none select-none cursor-grab active:cursor-grabbing whitespace-nowrap"
              title="Toca o desliza hacia arriba para apostar"
            >
              {!isBelowMinRaise && (
                <motion.span style={{ opacity: swipeHintOpacity }} className="shrink-0">
                  <ArrowUp className="w-3.5 h-3.5" />
                </motion.span>
              )}
              <span className="flex flex-col items-start leading-tight">
                {isBelowMinRaise ? (
                  <>
                    <span>Mín. {minRaiseTarget.toLocaleString('es-AR')}</span>
                    <span className="font-mono-num text-[11px] opacity-85">
                      Faltan {(minRaiseTarget - effectiveStaged).toLocaleString('es-AR')}
                    </span>
                  </>
                ) : (
                  <>
                    <span>
                      {isAllInStaged ? 'All-In' : isOpeningBet ? 'Apostar' : 'Subir a'}
                    </span>
                    <span className="font-mono-num text-[11px] opacity-90">
                      {effectiveStaged.toLocaleString('es-AR')}
                      {!isOpeningBet && chipsNeededForStaged > 0
                        ? ` (+${chipsNeededForStaged})`
                        : ''}
                    </span>
                  </>
                )}
              </span>
            </motion.button>
          )}
        </div>
      </div>
    </div>
  );
}
