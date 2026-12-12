import { Award, TrendingDown, TrendingUp } from 'lucide-react';
import type { Player, RoomState } from '../shared/pokerTypes';

interface PlayerStatsViewProps {
  room: RoomState;
  yourPlayerId: string;
  onSelectPlayer: (player: Player) => void;
}

function StackSparkline({ history, positive }: { history: number[]; positive: boolean }) {
  if (history.length < 2) {
    return (
      <div className="h-8 flex items-center text-[11px] text-slate-400 dark:text-slate-500">
        Sin manos registradas aún
      </div>
    );
  }

  const width = 140;
  const height = 32;
  const min = Math.min(...history);
  const max = Math.max(...history);
  const range = Math.max(1, max - min);

  const points = history
    .map((val, idx) => {
      const x = (idx / (history.length - 1)) * width;
      const y = height - 4 - ((val - min) / range) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`w-32 h-8 ${
        positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
      }`}
      fill="none"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function PlayerStatsView({
  room,
  yourPlayerId,
  onSelectPlayer,
}: PlayerStatsViewProps) {
  const playersByProfit = [...room.players].sort(
    (a, b) => b.stack - b.totalBuyIn - (a.stack - a.totalBuyIn)
  );

  const chipLeader = [...room.players].sort((a, b) => b.stack - a.stack)[0];
  const biggestWinner = [...room.players].sort(
    (a, b) => b.stats.biggestPotWon - a.stats.biggestPotWon
  )[0];

  return (
    <div className="flex flex-col gap-5 w-full">
      {/* Session Highlights */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Manos jugadas</p>
          <p className="font-display text-2xl font-bold text-slate-900 dark:text-white font-mono-num mt-0.5">
            {room.handNumber}
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Líder en fichas</p>
          <p className="text-sm font-bold text-slate-900 dark:text-white truncate mt-1">
            {chipLeader?.name ?? '—'}
          </p>
          <p className="font-mono-num text-xs text-emerald-700 dark:text-emerald-400">
            {chipLeader ? chipLeader.stack.toLocaleString('es-AR') : '0'}
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
          <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            Mayor pozo ganado
          </p>
          <p className="text-sm font-bold text-slate-900 dark:text-white truncate mt-1">
            {biggestWinner && biggestWinner.stats.biggestPotWon > 0
              ? `${biggestWinner.name} · ${biggestWinner.stats.biggestPotWon.toLocaleString('es-AR')}`
              : 'Sin pozos aún'}
          </p>
        </div>
      </div>

      {/* Detailed Per-Player Stat Cards */}
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Estadísticas por jugador
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Toca un jugador para recomprar
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {playersByProfit.map((player) => {
            const net = player.stack - player.totalBuyIn;
            const winRate =
              player.stats.handsPlayed > 0
                ? Math.round((player.stats.handsWon / player.stats.handsPlayed) * 100)
                : 0;
            const vpip =
              player.stats.handsPlayed > 0
                ? Math.round((player.stats.vpipCount / player.stats.handsPlayed) * 100)
                : 0;
            const pfr =
              player.stats.handsPlayed > 0
                ? Math.round((player.stats.pfrCount / player.stats.handsPlayed) * 100)
                : 0;

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onSelectPlayer(player)}
                className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ backgroundColor: player.avatarColor }}
                    >
                      {player.name.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {player.name}
                        </span>
                        {player.id === yourPlayerId && (
                          <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                            (Tú)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        Stack: {player.stack.toLocaleString('es-AR')} · Compra: {player.totalBuyIn.toLocaleString('es-AR')}
                      </p>
                    </div>
                  </div>

                  {/* Net Balance with explicit icon + +/- sign */}
                  <div
                    className={`flex items-center gap-1 font-mono-num text-sm font-bold shrink-0 ${
                      net >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {net >= 0 ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : (
                      <TrendingDown className="w-4 h-4" />
                    )}
                    <span>
                      {net > 0 ? `+${net.toLocaleString('es-AR')}` : net.toLocaleString('es-AR')}
                    </span>
                  </div>
                </div>

                {/* Sparkline */}
                <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Evolución de fichas
                  </span>
                  <StackSparkline history={player.stats.stackHistory} positive={net >= 0} />
                </div>

                {/* Clean 4-column Tabular Metrics */}
                <div className="grid grid-cols-4 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-center">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Manos</p>
                    <p className="font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {player.stats.handsWon}/{player.stats.handsPlayed}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Victorias</p>
                    <p className="font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {winRate}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">VPIP</p>
                    <p className="font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {vpip}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">PFR</p>
                    <p className="font-mono-num text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {pfr}%
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                  <span>Apostado: {player.stats.totalWagered.toLocaleString('es-AR')}</span>
                  <span>All-Ins: {player.stats.allInCount} · Retiros: {player.stats.foldCount}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Full Action History */}
      {room.history.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-2.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Historial de la mesa
          </h3>
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {room.history.slice(0, 30).map((ev) => (
              <div key={ev.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 dark:text-slate-300">{ev.message}</span>
                <span className="text-slate-400 dark:text-slate-500 font-mono-num shrink-0">
                  {ev.handNumber > 0 ? `#${ev.handNumber}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
