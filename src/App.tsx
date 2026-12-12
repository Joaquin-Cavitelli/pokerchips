import {
  ArrowLeft,
  BarChart3,
  Moon,
  QrCode,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BettingDock, type ChipOriginRects } from './components/BettingDock';
import {
  type FlyingChipFlight,
  FlyingChipsOverlay,
} from './components/FlyingChipsOverlay';
import { LobbyView } from './components/LobbyView';
import { PlayerStatsView } from './components/PlayerStatsView';
import {
  decomposeAmountToChips,
  type StagedChipItem,
} from './components/PokerChip';
import { PokerTableView } from './components/PokerTableView';
import {
  InviteModal,
  PlayerDetailModal,
  PlayersListModal,
  SettingsPanel,
} from './components/TableModals';
import { usePokerSocket } from './hooks/usePokerSocket';
import type { Player, PlayerActionType } from './shared/pokerTypes';
import { soundFX } from './utils/sound';

const THEME_KEY = 'mesachip_theme';

export default function App() {
  // Light mode by default, toggleable to dark
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  });
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [activeTab, setActiveTab] = useState<'table' | 'stats' | 'settings'>('table');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);

  // Chip staging & flying animation state
  const [stagedChips, setStagedChips] = useState<StagedChipItem[]>([]);
  const [flyingChips, setFlyingChips] = useState<FlyingChipFlight[]>([]);
  const [pushingToPot, setPushingToPot] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const pileRef = useRef<HTMLDivElement | null>(null);
  const potRef = useRef<HTMLDivElement | null>(null);
  const flightTimersRef = useRef<number[]>([]);

  const initialMesaCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('mesa') || ''
      : '';

  const {
    playerId,
    authUser,
    authLoading,
    savedName,
    roomState,
    connected,
    connectionStatus,
    errorMsg,
    clearError,
    signIn,
    signOut,
    retryConnection,
    enableLocalMode,
    createRoom,
    joinRoom,
    leaveRoom,
    closeRoom,
    sendMessage,
  } = usePokerSocket();

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const clearFlightTimers = useCallback(() => {
    flightTimersRef.current.forEach((t) => window.clearTimeout(t));
    flightTimersRef.current = [];
  }, []);

  // Reset staged chips whenever active turn, street, or room resets
  useEffect(() => {
    clearFlightTimers();
    setFlyingChips([]);
    setStagedChips([]);
    setPushingToPot(false);
    setIsCommitting(false);
  }, [
    roomState?.activeTurnPlayerId,
    roomState?.stage,
    roomState?.currentBet,
    roomState?.handNumber,
    clearFlightTimers,
  ]);

  useEffect(() => clearFlightTimers, [clearFlightTimers]);

  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundFX.enabled = next;
      return next;
    });
  };

  const selectedPlayer: Player | null =
    roomState?.players.find((p) => p.id === selectedPlayerId) ?? null;

  // Derive active turn player & staging math
  const isHost = roomState?.hostId === playerId;
  const activePlayer = roomState?.players.find(
    (p) => p.id === roomState.activeTurnPlayerId
  );
  const canActForActive = Boolean(
    activePlayer &&
      (activePlayer.id === playerId ||
        (isHost && (activePlayer.isLocalGuest || !activePlayer.connected)))
  );
  const actingPlayer = canActForActive ? activePlayer : undefined;

  const toCall =
    actingPlayer && roomState
      ? Math.max(0, roomState.currentBet - actingPlayer.currentBet)
      : 0;
  const maxTotalBet = actingPlayer
    ? actingPlayer.currentBet + actingPlayer.stack
    : 0;
  const minRaiseTarget =
    actingPlayer && roomState
      ? Math.min(
          maxTotalBet,
          roomState.currentBet === 0
            ? roomState.settings.bigBlind
            : roomState.currentBet + roomState.minRaiseDelta
        )
      : 0;

  const stagedChipsAddedSum = stagedChips.reduce((acc, c) => acc + c.value, 0);
  // Also include in-flight chips in immediate total so button updates with 0ms latency
  const inFlightSum = flyingChips.reduce((acc, c) => acc + c.value, 0);
  const totalPressedAdded = stagedChipsAddedSum + inFlightSum;

  const stagedTotalBet = actingPlayer
    ? totalPressedAdded > 0
      ? Math.min(maxTotalBet, actingPlayer.currentBet + totalPressedAdded)
      : minRaiseTarget
    : 0;

  const showStagingZone = Boolean(
    roomState &&
      roomState.stage !== 'WAITING' &&
      roomState.stage !== 'SHOWDOWN' &&
      !roomState.allInRunoutPending &&
      actingPlayer &&
      actingPlayer.stack > toCall
  );

  const handleTapChip = useCallback(
    (value: number, tier: number, fromRect: DOMRect) => {
      if (!actingPlayer) return;
      const currentAdded = stagedChipsAddedSum + inFlightSum;
      const remainingStack = Math.max(0, actingPlayer.stack - currentAdded);
      if (remainingStack <= 0) return;

      const addedValue = Math.min(value, remainingStack);
      const flightId = `flt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const targetRect = pileRef.current?.getBoundingClientRect();

      if (!targetRect || targetRect.width === 0) {
        setStagedChips((prev) => [
          ...prev,
          { id: flightId, value: addedValue, tier },
        ]);
        return;
      }

      const stackCount = stagedChips.length + flyingChips.length;
      const colOffset = Math.floor((stackCount % 24) / 6) * 18 - 10;
      const rowOffset = (stackCount % 6) * 4;

      const flight: FlyingChipFlight = {
        id: flightId,
        value: addedValue,
        tier,
        fromX: fromRect.left + fromRect.width / 2,
        fromY: fromRect.top + fromRect.height / 2,
        toX: targetRect.left + targetRect.width * 0.36 + colOffset,
        toY: targetRect.top + targetRect.height * 0.55 - rowOffset,
      };

      setFlyingChips((prev) => [...prev, flight]);

      const timer = window.setTimeout(() => {
        setFlyingChips((prev) => prev.filter((f) => f.id !== flightId));
        setStagedChips((prev) => [
          ...prev,
          { id: flightId, value: addedValue, tier },
        ]);
      }, 260);
      flightTimersRef.current.push(timer);
    },
    [actingPlayer, stagedChipsAddedSum, inFlightSum, stagedChips.length, flyingChips.length]
  );

  const handleSetStagedBet = useCallback(
    (targetTotalBet: number) => {
      if (!actingPlayer || !roomState) return;
      clearFlightTimers();
      setFlyingChips([]);
      const added = Math.max(0, Math.min(actingPlayer.stack, targetTotalBet - actingPlayer.currentBet));
      setStagedChips(
        decomposeAmountToChips(added, roomState.settings.chipValues, 24)
      );
    },
    [actingPlayer, roomState, clearFlightTimers]
  );

  const handleResetStaged = useCallback(() => {
    clearFlightTimers();
    setFlyingChips([]);
    setStagedChips([]);
  }, [clearFlightTimers]);

  const handlePopStagedChip = useCallback(() => {
    if (stagedChips.length === 0) return;
    soundFX.chipClick(-1);
    setStagedChips((prev) => prev.slice(0, -1));
  }, [stagedChips.length]);

  const handleCommitBet = useCallback(
    (
      action: PlayerActionType,
      amount?: number,
      targetPlayerId?: string,
      originRects?: ChipOriginRects
    ) => {
      if (isCommitting) return;
      clearFlightTimers();
      setFlyingChips([]);

      const targetRect = potRef.current?.getBoundingClientRect();
      const POT_FLIGHT_DURATION_S = 0.6;
      const POT_FLIGHT_STAGGER_MS = 85;
      const POT_FLIGHT_CLEANUP_MS = 620;
      const POT_COMMIT_BASE_MS = 560;

      // 1. If user built a staged chip pile on the table (for BET/RAISE/ALL_IN),
      //    fly those staged chips from the table pile directly into the pot.
      if (stagedChips.length > 0 && action !== 'CALL') {
        const pileRect = pileRef.current?.getBoundingClientRect();
        if (pileRect && pileRect.width > 0 && targetRect && targetRect.width > 0) {
          const chipsToLaunch = [...stagedChips.slice(-6)].reverse();
          setStagedChips([]);
          setIsCommitting(true);

          const fromBaseX = pileRect.left + pileRect.width * 0.36;
          const fromBaseY = pileRect.top + pileRect.height * 0.52;
          const toCenterX = targetRect.left + targetRect.width / 2;
          const toCenterY = targetRect.top + targetRect.height / 2;

          chipsToLaunch.forEach((chip, seqIdx) => {
            const delay = seqIdx * POT_FLIGHT_STAGGER_MS;
            const fromOffsetX = (seqIdx - (chipsToLaunch.length - 1) / 2) * 5;
            const fromOffsetY = (chipsToLaunch.length - 1 - seqIdx) * 3;
            const toSpreadX = (seqIdx - (chipsToLaunch.length - 1) / 2) * 8;
            const flightId = `pile_pot_flt_${Date.now()}_${seqIdx}_${Math.random()
              .toString(36)
              .slice(2, 6)}`;

            const launchTimer = window.setTimeout(() => {
              soundFX.chipClick(chip.tier);
              const flight: FlyingChipFlight = {
                id: flightId,
                value: chip.value,
                tier: chip.tier,
                fromX: fromBaseX + fromOffsetX,
                fromY: fromBaseY - fromOffsetY,
                toX: toCenterX + toSpreadX,
                toY: toCenterY,
                duration: POT_FLIGHT_DURATION_S,
              };
              setFlyingChips((prev) => [...prev, flight]);

              const landTimer = window.setTimeout(() => {
                setFlyingChips((prev) => prev.filter((f) => f.id !== flightId));
              }, POT_FLIGHT_CLEANUP_MS);
              flightTimersRef.current.push(landTimer);
            }, delay);

            flightTimersRef.current.push(launchTimer);
          });

          const commitDelay =
            POT_COMMIT_BASE_MS + (chipsToLaunch.length - 1) * POT_FLIGHT_STAGGER_MS;
          const commitTimer = window.setTimeout(() => {
            setIsCommitting(false);
            sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId });
          }, commitDelay);
          flightTimersRef.current.push(commitTimer);
          return;
        }

        // Fallback if rects aren't measurable
        setIsCommitting(true);
        setPushingToPot(true);
        const t = window.setTimeout(() => {
          setStagedChips([]);
          setPushingToPot(false);
          setIsCommitting(false);
          sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId });
        }, 420);
        flightTimersRef.current.push(t);
        return;
      }

      // 2. When pressing Igualar / Apostar / Subir / All-In directly (no staged pile on table),
      //    launch representative chips from the player's chip tray straight into the pot.
      let chipsPaid = 0;
      if (actingPlayer) {
        if (action === 'CALL') {
          chipsPaid = Math.min(toCall, actingPlayer.stack);
        } else if (action === 'ALL_IN') {
          chipsPaid = actingPlayer.stack;
        } else if (action === 'BET' || action === 'RAISE') {
          chipsPaid = Math.max(0, (amount ?? 0) - actingPlayer.currentBet);
        }
      }

      const chipsToFly =
        roomState && chipsPaid > 0
          ? decomposeAmountToChips(chipsPaid, roomState.settings.chipValues, 6)
          : [];

      if (targetRect && targetRect.width > 0 && chipsToFly.length > 0) {
        const launchable = chipsToFly
          .map((chip, idx) => ({
            chip,
            idx,
            fromRect: originRects?.byTier[chip.tier] ?? originRects?.fallbackRect,
          }))
          .filter(
            (item): item is { chip: StagedChipItem; idx: number; fromRect: DOMRect } =>
              Boolean(item.fromRect && item.fromRect.width > 0)
          );

        if (launchable.length > 0) {
          setStagedChips([]);
          setIsCommitting(true);

          const toCenterX = targetRect.left + targetRect.width / 2;
          const toCenterY = targetRect.top + targetRect.height / 2;

          launchable.forEach(({ chip, fromRect }, seqIdx) => {
            const delay = seqIdx * POT_FLIGHT_STAGGER_MS;
            const spreadOffset = (seqIdx - (launchable.length - 1) / 2) * 8;
            const flightId = `pot_flt_${Date.now()}_${seqIdx}_${Math.random()
              .toString(36)
              .slice(2, 6)}`;

            const launchTimer = window.setTimeout(() => {
              soundFX.chipClick(chip.tier);
              const flight: FlyingChipFlight = {
                id: flightId,
                value: chip.value,
                tier: chip.tier,
                fromX: fromRect.left + fromRect.width / 2,
                fromY: fromRect.top + fromRect.height / 2,
                toX: toCenterX + spreadOffset,
                toY: toCenterY,
                duration: POT_FLIGHT_DURATION_S,
              };
              setFlyingChips((prev) => [...prev, flight]);

              const landTimer = window.setTimeout(() => {
                setFlyingChips((prev) => prev.filter((f) => f.id !== flightId));
              }, POT_FLIGHT_CLEANUP_MS);
              flightTimersRef.current.push(landTimer);
            }, delay);

            flightTimersRef.current.push(launchTimer);
          });

          const commitDelay =
            POT_COMMIT_BASE_MS + (launchable.length - 1) * POT_FLIGHT_STAGGER_MS;
          const commitTimer = window.setTimeout(() => {
            setIsCommitting(false);
            sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId });
          }, commitDelay);
          flightTimersRef.current.push(commitTimer);
          return;
        }
      }

      setStagedChips([]);
      sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId });
    },
    [
      isCommitting,
      clearFlightTimers,
      stagedChips,
      actingPlayer,
      toCall,
      roomState,
      sendMessage,
    ]
  );

  return (
    <div className="min-h-dvh flex flex-col bg-[#F6F7F9] dark:bg-[#0B0F14] text-slate-900 dark:text-slate-100">
      <FlyingChipsOverlay flights={flyingChips} />

      {/* Compact Top App Bar (<= 52px to stay well below mobile sticky cap) */}
      <header className="sticky top-0 z-30 h-13 px-3 sm:px-6 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-4">
        <button
          type="button"
          onClick={() => roomState && setActiveTab('table')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 text-left"
        >
          MesaChip
        </button>

        {/* Center unboxed room metadata when seated */}
        {roomState ? (
          <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
            <span className="font-mono-num font-bold text-slate-900 dark:text-white">
              <span className="hidden sm:inline">Mesa </span>
              {roomState.code}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num whitespace-nowrap">
              <span className="hidden sm:inline">Ciegas </span>
              {roomState.settings.smallBlind}/{roomState.settings.bigBlind}
            </span>
          </div>
        ) : (
          <div className="hidden sm:block text-xs text-slate-500 dark:text-slate-400">
            Fichas digitales para póker presencial
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {roomState && (
            <>
              <button
                type="button"
                onClick={() =>
                  setActiveTab((prev) => (prev === 'stats' ? 'table' : 'stats'))
                }
                className={`lg:hidden min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'stats'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                aria-label="Estadísticas de jugadores"
                title="Estadísticas"
              >
                <BarChart3 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setActiveTab((prev) => (prev === 'settings' ? 'table' : 'settings'))
                }
                className={`lg:hidden min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  activeTab === 'settings'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                aria-label="Ajustes de mesa"
                title="Ajustes"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={toggleSound}
            className={`${
              roomState ? 'hidden sm:flex' : 'flex'
            } min-w-[40px] min-h-[40px] rounded-xl items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors`}
            aria-label={soundEnabled ? 'Silenciar sonidos' : 'Activar sonidos'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className={`${
              roomState ? 'hidden sm:flex' : 'flex'
            } min-w-[40px] min-h-[40px] rounded-xl items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors`}
            aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          {roomState && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold flex items-center gap-1.5 ml-0.5 whitespace-nowrap shrink-0"
              aria-label="Invitar jugadores"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Invitar</span>
            </button>
          )}
        </div>
      </header>

      {/* Error Banner Toast */}
      {errorMsg && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-rose-600 text-white px-4 py-3 text-xs sm:text-sm font-medium shadow-lg flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={clearError}
            className="text-white/80 hover:text-white font-bold px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Content */}
      {!roomState ? (
        <main className="flex-1 flex items-center">
          <LobbyView
            initialRoomCode={initialMesaCode}
            initialName={savedName}
            authUser={authUser}
            authLoading={authLoading}
            connected={connected}
            connectionStatus={connectionStatus}
            onSignIn={signIn}
            onSignOut={signOut}
            onRetryConnection={retryConnection}
            onEnableLocalMode={enableLocalMode}
            onCreateRoom={createRoom}
            onJoinRoom={joinRoom}
          />
        </main>
      ) : (
        <div className="flex-1 flex flex-col">
          {/* Responsive Workspace: Mobile full-height table / Desktop 2-column */}
          <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left/Primary Column: Poker Table */}
            <section
              className={`lg:col-span-7 flex flex-col gap-4 ${
                activeTab === 'table' ? 'block' : 'hidden lg:flex'
              }`}
            >
              <PokerTableView
                room={roomState}
                yourPlayerId={playerId}
                stagedChips={stagedChips}
                stagedBetAmount={stagedChipsAddedSum}
                showStagingZone={showStagingZone}
                pushingToPot={pushingToPot}
                pileRef={pileRef}
                potRef={potRef}
                onPopStagedChip={handlePopStagedChip}
                onStartHand={() => sendMessage({ type: 'START_HAND' })}
                onAdvanceAllIn={() => sendMessage({ type: 'ADVANCE_ALLIN_STAGE' })}
                onAwardPots={(potWinners) =>
                  sendMessage({ type: 'AWARD_POTS', potWinners })
                }
                onOpenPlayers={() => setPlayersOpen(true)}
                onOpenInvite={() => setInviteOpen(true)}
              />

              {/* Desktop inline BettingDock right below the table */}
              <div className="hidden lg:block rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
                <BettingDock
                  room={roomState}
                  yourPlayerId={playerId}
                  stagedTotalBet={stagedTotalBet}
                  hasPressedChips={totalPressedAdded > 0}
                  isCommitting={isCommitting}
                  onTapChip={handleTapChip}
                  onSetStagedBet={handleSetStagedBet}
                  onResetStaged={handleResetStaged}
                  onCommitBet={handleCommitBet}
                  onAction={(action, amount, targetPlayerId) =>
                    sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId })
                  }
                  onUndo={() => sendMessage({ type: 'UNDO_ACTION' })}
                />
              </div>
            </section>

            {/* Right Column: Stats & Settings */}
            <aside
              className={`lg:col-span-5 flex flex-col gap-4 sm:gap-6 ${
                activeTab !== 'table' ? 'block' : 'hidden lg:flex'
              }`}
            >
              {/* Mobile back-to-table header button */}
              <div className="lg:hidden flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveTab('table')}
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 shadow-sm"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Volver a la mesa
                </button>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {activeTab === 'settings' ? 'Ajustes de mesa' : 'Estadísticas'}
                </span>
              </div>

              {/* Desktop sub-tabs between Stats and Settings */}
              <div className="hidden lg:grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => setActiveTab(activeTab === 'settings' ? 'stats' : activeTab)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    activeTab !== 'settings'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                  Estadísticas
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('settings')}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    activeTab === 'settings'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Ajustes de mesa
                </button>
              </div>

              {activeTab === 'settings' ? (
                <SettingsPanel
                  room={roomState}
                  yourPlayerId={playerId}
                  theme={theme}
                  soundEnabled={soundEnabled}
                  onToggleTheme={toggleTheme}
                  onToggleSound={toggleSound}
                  onUpdateSettings={(settings) =>
                    sendMessage({ type: 'UPDATE_SETTINGS', settings })
                  }
                  onLeaveRoom={leaveRoom}
                  onCloseRoom={closeRoom}
                />
              ) : (
                <PlayerStatsView
                  room={roomState}
                  yourPlayerId={playerId}
                  onSelectPlayer={(p) => setSelectedPlayerId(p.id)}
                />
              )}
            </aside>
          </main>

          {/* Mobile Sticky Thumb-Zone BettingDock */}
          {activeTab === 'table' && (
            <div className="lg:hidden sticky bottom-0 z-30">
              <BettingDock
                room={roomState}
                yourPlayerId={playerId}
                stagedTotalBet={stagedTotalBet}
                hasPressedChips={totalPressedAdded > 0}
                isCommitting={isCommitting}
                onTapChip={handleTapChip}
                onSetStagedBet={handleSetStagedBet}
                onResetStaged={handleResetStaged}
                onCommitBet={handleCommitBet}
                onAction={(action, amount, targetPlayerId) =>
                  sendMessage({ type: 'PLAYER_ACTION', action, amount, targetPlayerId })
                }
                onUndo={() => sendMessage({ type: 'UNDO_ACTION' })}
              />
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {playersOpen && roomState && (
        <PlayersListModal
          room={roomState}
          yourPlayerId={playerId}
          onClose={() => setPlayersOpen(false)}
          onSelectPlayer={(p) => setSelectedPlayerId(p.id)}
          onOpenInvite={() => setInviteOpen(true)}
        />
      )}

      {inviteOpen && roomState && (
        <InviteModal
          room={roomState}
          isHost={roomState.hostId === playerId}
          onClose={() => setInviteOpen(false)}
          onAddLocalGuest={(guestName) =>
            sendMessage({ type: 'ADD_LOCAL_GUEST', guestName })
          }
        />
      )}

      {selectedPlayer && roomState && (
        <PlayerDetailModal
          player={selectedPlayer}
          room={roomState}
          yourPlayerId={playerId}
          onClose={() => setSelectedPlayerId(null)}
          onRebuy={(targetPlayerId, amount) =>
            sendMessage({ type: 'REBUY_PLAYER', targetPlayerId, amount })
          }
          onToggleSitOut={(targetPlayerId) =>
            sendMessage({ type: 'TOGGLE_SIT_OUT', targetPlayerId })
          }
          onRemovePlayer={(targetPlayerId) =>
            sendMessage({ type: 'REMOVE_PLAYER', targetPlayerId })
          }
        />
      )}
    </div>
  );
}
