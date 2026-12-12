import {
  Award,
  Check,
  ChevronRight,
  Play,
  Plus,
  QrCode,
  Sparkles,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Player, RoomState } from '../shared/pokerTypes';
import {
  canControlDealerActions,
  canStartNextHand,
  getNextHandDealerPlayer,
} from '../server/pokerEngine';
import { soundFX } from '../utils/sound';
import { JokerCommunityCards } from './JokerCommunityCards';
import {
  decomposeAmountToChips,
  StackedChipDisc,
  type StagedChipItem,
} from './PokerChip';

interface PokerTableViewProps {
  room: RoomState;
  yourPlayerId: string;
  stagedChips: StagedChipItem[];
  stagedBetAmount: number;
  showStagingZone: boolean;
  pushingToPot: boolean;
  pileRef: RefObject<HTMLDivElement | null>;
  potRef: RefObject<HTMLDivElement | null>;
  onPopStagedChip: () => void;
  onStartHand: () => void;
  onAdvanceAllIn: () => void;
  onAwardPots: (potWinners: Record<string, string[]>) => void;
  onOpenPlayers: () => void;
  onOpenInvite: () => void;
}

export function PokerTableView({
  room,
  yourPlayerId,
  stagedChips,
  stagedBetAmount,
  showStagingZone,
  pushingToPot,
  pileRef,
  potRef,
  onPopStagedChip,
  onStartHand,
  onAdvanceAllIn,
  onAwardPots,
  onOpenPlayers,
  onOpenInvite,
}: PokerTableViewProps) {
  const canControlDealer = canControlDealerActions(room, yourPlayerId);
  const canDealNextHand = canStartNextHand(room, yourPlayerId);
  const prevTurnRef = useRef<string | null>(null);
  const prevWinnerHandRef = useRef<number | null>(null);

  // Showdown winner selections per pot ID
  const [potSelections, setPotSelections] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (
      room.activeTurnPlayerId === yourPlayerId &&
      prevTurnRef.current !== yourPlayerId
    ) {
      soundFX.yourTurnPing();
    }
    prevTurnRef.current = room.activeTurnPlayerId;
  }, [room.activeTurnPlayerId, yourPlayerId]);

  useEffect(() => {
    if (
      room.lastWinnerBanner &&
      room.lastWinnerBanner.handNumber !== prevWinnerHandRef.current
    ) {
      soundFX.winChime();
      prevWinnerHandRef.current = room.lastWinnerBanner.handNumber;
    }
  }, [room.lastWinnerBanner]);

  // Reset showdown selections whenever entering showdown
  useEffect(() => {
    if (room.stage === 'SHOWDOWN') {
      setPotSelections({});
    }
  }, [room.stage, room.handNumber]);

  const sortedPlayers = [...room.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const eligibleToStartCount = sortedPlayers.filter((p) => !p.sittingOut && p.stack > 0).length;

  const showdownPots =
    room.sidePots.length > 0
      ? room.sidePots
      : [
          {
            id: 'pot_0',
            amount: room.pot,
            eligiblePlayerIds: sortedPlayers
              .filter((p) => p.inCurrentHand && !p.folded)
              .map((p) => p.id),
          },
        ];

  const togglePotWinner = (potId: string, playerId: string) => {
    setPotSelections((prev) => {
      const current = prev[potId] ?? [];
      const exists = current.includes(playerId);
      return {
        ...prev,
        [potId]: exists ? current.filter((id) => id !== playerId) : [...current, playerId],
      };
    });
  };

  const allPotsAssigned = showdownPots.every(
    (pot) => (potSelections[pot.id]?.length ?? 0) > 0
  );

  const activeTurnPlayer = sortedPlayers.find((p) => p.id === room.activeTurnPlayerId);
  const myPlayer = sortedPlayers.find((p) => p.id === yourPlayerId);
  const dealerPlayer = sortedPlayers.find((p) => p.seatIndex === room.dealerSeatIndex);
  const nextDealerPlayer = getNextHandDealerPlayer(room);

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3.5 w-full">
      {/* Compact Table Top Strip: Active Turn / My Stack on left + Side Players Modal Button on right */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2.5">
          {activeTurnPlayer ? (
            <>
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ring-2 ring-emerald-500/40"
                style={{ backgroundColor: activeTurnPlayer.avatarColor }}
              >
                {activeTurnPlayer.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {activeTurnPlayer.id === yourPlayerId
                    ? 'Es tu turno'
                    : `Turno de ${activeTurnPlayer.name}`}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num truncate">
                  {myPlayer
                    ? `Tus fichas: ${myPlayer.stack.toLocaleString('es-AR')}`
                    : `Fichas: ${activeTurnPlayer.stack.toLocaleString('es-AR')}`}
                  {room.currentBet > 0 ? ` · Apuesta ${room.currentBet.toLocaleString('es-AR')}` : ''}
                </p>
              </div>
            </>
          ) : (
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                {room.stage === 'WAITING'
                  ? room.handNumber > 0
                    ? `Próx. dealer: ${nextDealerPlayer?.name ?? '—'}`
                    : `Mesa lista · Dealer: ${nextDealerPlayer?.name ?? '—'}`
                  : `Mano #${room.handNumber} · Repartidor: ${dealerPlayer?.name ?? '—'}`}
              </p>
              {myPlayer && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                  Tus fichas: {myPlayer.stack.toLocaleString('es-AR')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Button next to the table to open Players Modal */}
        <button
          type="button"
          onClick={onOpenPlayers}
          className="min-h-[42px] px-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0 active:scale-[0.97] transition-all whitespace-nowrap"
          aria-label="Ver jugadores en la mesa"
        >
          <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>Jugadores</span>
          <span className="font-mono-num text-slate-500 dark:text-slate-400">
            ({sortedPlayers.length})
          </span>
        </button>
      </div>

      {/* Central Poker Felt Surface */}
      <div className="relative rounded-[28px] sm:rounded-[36px] bg-[#E8EFEA] dark:bg-[#0E1E1B] border border-emerald-900/10 dark:border-emerald-500/15 px-4 py-4 sm:px-8 sm:py-6 shadow-inner">
        {/* Inner architectural felt rail */}
        <div className="flex flex-col items-center gap-4">
          {/* Pot Display + Mini Pot Chip Stack */}
          <div className="flex flex-col items-center text-center">
            <span className="text-xs font-medium text-emerald-900/70 dark:text-emerald-300/75">
              Pozo Total
            </span>
            <div ref={potRef} className="flex items-center justify-center gap-3 mt-1">
              {room.pot > 0 && (
                <div className="flex items-end gap-1 h-9 pb-0.5" aria-hidden="true">
                  {(() => {
                    const potChips = decomposeAmountToChips(
                      room.pot,
                      room.settings.chipValues,
                      10
                    );
                    const cols: StagedChipItem[][] = [];
                    potChips.forEach((c, idx) => {
                      const colIdx = Math.floor(idx / 5);
                      if (!cols[colIdx]) cols[colIdx] = [];
                      cols[colIdx].push(c);
                    });
                    return cols.map((col, cIdx) => (
                      <div key={cIdx} className="relative w-10 h-8 flex items-end justify-center">
                        {col.map((chip, rIdx) => (
                          <motion.div
                            key={chip.id}
                            initial={{ y: -rIdx * 5 - 8, opacity: 0 }}
                            animate={{ y: -rIdx * 5, opacity: 1 }}
                            transition={{ duration: 0.18 }}
                            style={{ zIndex: rIdx + 1 }}
                            className="absolute bottom-0 left-0"
                          >
                            <StackedChipDisc
                              value={chip.value}
                              tier={chip.tier}
                              showLabel={rIdx === col.length - 1}
                            />
                          </motion.div>
                        ))}
                      </div>
                    ));
                  })()}
                </div>
              )}

              <motion.div
                key={room.pot}
                initial={{ scale: 0.94, opacity: 0.8 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.18 }}
                className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white font-mono-num"
              >
                {room.pot.toLocaleString('es-AR')}
              </motion.div>
            </div>

            {/* Unboxed metadata line for call / side pots */}
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 mt-1 text-xs text-slate-600 dark:text-slate-300">
              {room.currentBet > 0 && (
                <span className="font-mono-num">
                  Apuesta actual: {room.currentBet.toLocaleString('es-AR')}
                </span>
              )}
              {room.sidePots.length > 1 &&
                room.sidePots.map((sp, i) => (
                  <span key={sp.id} className="font-mono-num">
                    {i > 0 || room.currentBet > 0 ? '· ' : ''}
                    {i === 0 ? 'Principal' : `Secundario ${i}`}: {sp.amount.toLocaleString('es-AR')}
                  </span>
                ))}
            </div>
          </div>

          {/* 5 Community Stage Cards (Face down -> Joker Face Up) */}
          <JokerCommunityCards stage={room.stage} handNumber={room.handNumber} />

          {/* Interactive Staged Chip Pile ("Montoncito en la mesa") */}
          {(showStagingZone || stagedChips.length > 0 || pushingToPot) && (
            <div
              ref={pileRef}
              className="w-full max-w-xs flex flex-col items-center gap-1.5"
            >
              <motion.button
                type="button"
                onClick={onPopStagedChip}
                disabled={stagedChips.length === 0 || pushingToPot}
                animate={
                  pushingToPot
                    ? { y: -56, scale: 0.65, opacity: 0 }
                    : { y: 0, scale: 1, opacity: 1 }
                }
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className={`relative min-h-[72px] w-full rounded-2xl border border-dashed px-4 py-2.5 flex items-center justify-center gap-3 transition-colors ${
                  stagedChips.length > 0
                    ? 'border-emerald-600/45 dark:border-emerald-400/40 bg-white/65 dark:bg-slate-900/55 shadow-sm cursor-pointer active:scale-[0.98]'
                    : 'border-emerald-900/20 dark:border-emerald-500/25 bg-emerald-950/[0.03] dark:bg-emerald-500/[0.04] cursor-default'
                }`}
                title={stagedChips.length > 0 ? 'Toca para quitar la última ficha' : undefined}
              >
                {stagedChips.length === 0 ? (
                  <span className="text-xs font-medium text-emerald-900/60 dark:text-emerald-300/70">
                    Toca las fichas para apilar tu apuesta aquí
                  </span>
                ) : (
                  <>
                    {/* Stacked multi-column chip pile */}
                    <div className="flex items-end justify-center gap-1.5 min-h-[54px] pt-5">
                      {(() => {
                        const visible = stagedChips.slice(-24);
                        const cols: StagedChipItem[][] = [];
                        visible.forEach((c, idx) => {
                          const colIdx = Math.floor(idx / 6);
                          if (!cols[colIdx]) cols[colIdx] = [];
                          cols[colIdx].push(c);
                        });
                        return cols.map((col, cIdx) => (
                          <div
                            key={cIdx}
                            className="relative w-10 h-8 flex items-end justify-center"
                          >
                            <AnimatePresence initial={false}>
                              {col.map((chip, rIdx) => {
                                const jitter = ((rIdx + cIdx) % 3) - 1;
                                const isTop = rIdx === col.length - 1;
                                return (
                                  <motion.div
                                    key={chip.id}
                                    initial={{ y: -rIdx * 5.5 - 14, scale: 1.12, opacity: 0 }}
                                    animate={{
                                      y: -rIdx * 5.5,
                                      x: jitter * 0.6,
                                      scale: 1,
                                      opacity: 1,
                                    }}
                                    exit={{ y: -rIdx * 5.5 - 12, scale: 0.8, opacity: 0 }}
                                    transition={{
                                      type: 'spring',
                                      stiffness: 460,
                                      damping: 26,
                                    }}
                                    style={{ zIndex: rIdx + 1 }}
                                    className="absolute bottom-0 left-0"
                                  >
                                    <StackedChipDisc
                                      value={chip.value}
                                      tier={chip.tier}
                                      showLabel={isTop}
                                    />
                                  </motion.div>
                                );
                              })}
                            </AnimatePresence>
                          </div>
                        ));
                      })()}
                    </div>

                    <div className="flex flex-col items-start text-left">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Montoncito · {stagedChips.length}{' '}
                        {stagedChips.length === 1 ? 'ficha' : 'fichas'}
                      </span>
                      <span className="font-mono-num text-sm font-bold text-slate-900 dark:text-white">
                        +{stagedBetAmount.toLocaleString('es-AR')}
                      </span>
                    </div>
                  </>
                )}
              </motion.button>
            </div>
          )}

          {/* Winner Banner when hand finishes */}
          <AnimatePresence>
            {room.stage === 'WAITING' && room.lastWinnerBanner && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="w-full max-w-md rounded-2xl bg-white/90 dark:bg-slate-900/90 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex items-center gap-3 shadow-sm"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Mano #{room.lastWinnerBanner.handNumber} finalizada
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {room.lastWinnerBanner.winners
                      .map((w) => `${w.playerName} (+${w.amount.toLocaleString('es-AR')})`)
                      .join(' · ')}
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* WAITING: Deal New Hand (Next Dealer only) or Invite */}
          {room.stage === 'WAITING' && (
            <div className="w-full max-w-sm flex flex-col sm:flex-row items-center justify-center gap-2.5">
              {eligibleToStartCount >= 2 ? (
                canDealNextHand ? (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.cardFlip();
                      onStartHand();
                    }}
                    className="w-full min-h-[48px] px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-700/15 active:scale-[0.98] transition-all whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>
                      {room.handNumber === 0 ? 'Repartir primera mano' : 'Repartir nueva mano'}
                    </span>
                  </button>
                ) : (
                  <div className="w-full min-h-[48px] px-4 rounded-2xl bg-white/80 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 text-center">
                    {room.handNumber === 0
                      ? `Esperando a ${nextDealerPlayer?.name ?? 'el dealer'} (D) para iniciar la mano`
                      : `Esperando a ${nextDealerPlayer?.name ?? 'el siguiente dealer'} (D) para la siguiente mano`}
                  </div>
                )
              ) : (
                <div className="w-full flex flex-col items-center gap-2.5 text-center">
                  <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Users className="w-4 h-4" />
                    Se necesitan al menos 2 jugadores con fichas
                  </p>
                  <button
                    type="button"
                    onClick={onOpenInvite}
                    className="w-full min-h-[46px] px-5 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>Compartir código o QR</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ALL-IN RUNOUT: Advance Physical Stage Button */}
          {room.allInRunoutPending && room.stage !== 'SHOWDOWN' && room.stage !== 'WAITING' && (
            <button
              type="button"
              onClick={onAdvanceAllIn}
              className="w-full max-w-sm min-h-[48px] px-5 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all"
            >
              <span>
                {room.stage === 'PREFLOP'
                  ? 'Revelar Flop (3 cartas)'
                  : room.stage === 'FLOP'
                  ? 'Revelar Turn (4.ª carta)'
                  : room.stage === 'TURN'
                  ? 'Revelar River (5.ª carta)'
                  : 'Ir a Showdown'}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}

          {/* SHOWDOWN: Select Winner(s) based on Physical Cards (Dealer only) */}
          {room.stage === 'SHOWDOWN' && (
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-3.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    {canControlDealer
                      ? 'Elegir ganador con cartas físicas'
                      : `Showdown · Decide ${dealerPlayer?.name ?? 'el dealer'} (D)`}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {canControlDealer
                      ? 'Toca uno o más jugadores si hubo empate'
                      : 'Solo el dealer puede elegir al ganador y entregar el pozo'}
                  </p>
                </div>
              </div>

              {showdownPots.map((pot, idx) => {
                const selected = potSelections[pot.id] ?? [];
                const eligiblePlayers = sortedPlayers.filter((p) =>
                  pot.eligiblePlayerIds.includes(p.id)
                );

                return (
                  <div key={pot.id} className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                      <span>
                        {showdownPots.length === 1
                          ? 'Pozo Principal'
                          : idx === 0
                          ? 'Pozo Principal'
                          : `Pozo Secundario ${idx}`}
                      </span>
                      <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                        {pot.amount.toLocaleString('es-AR')}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {eligiblePlayers.map((p) => {
                        if (!canControlDealer) {
                          return (
                            <div
                              key={p.id}
                              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 flex items-center"
                            >
                              <span className="text-xs font-semibold truncate">{p.name}</span>
                            </div>
                          );
                        }
                        const isPicked = selected.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => togglePotWinner(pot.id, p.id)}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                              isPicked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-emerald-400'
                            }`}
                          >
                            <span className="text-xs font-semibold truncate">{p.name}</span>
                            {isPicked ? (
                              <Check className="w-4 h-4 shrink-0" />
                            ) : (
                              <Plus className="w-3.5 h-3.5 opacity-40 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {canControlDealer && (
                <button
                  type="button"
                  disabled={!allPotsAssigned}
                  onClick={() => onAwardPots(potSelections)}
                  className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all active:scale-[0.98]"
                >
                  Entregar pozo
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Single latest action line to keep table compact */}
      {room.history.length > 0 && (
        <div className="px-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">{room.history[0].message}</span>
          <span className="text-[11px] font-mono-num shrink-0 ml-2">
            {new Date(room.history[0].timestamp).toLocaleTimeString('es-AR', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
      )}
    </div>
  );
}
