import { AnimatePresence, motion } from 'motion/react';
import { CHIP_PALETTES, LuxuryChipSvg } from './PokerChip';

export interface FlyingChipFlight {
  id: string;
  value: number;
  tier: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  duration?: number;
}

interface FlyingChipsOverlayProps {
  flights: FlyingChipFlight[];
}

export function FlyingChipsOverlay({ flights }: FlyingChipsOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-50 pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      <AnimatePresence>
        {flights.map((flight) => {
          const palette = CHIP_PALETTES[flight.tier % CHIP_PALETTES.length];
          const midX = (flight.fromX + flight.toX) / 2;
          const arcLift = Math.min(flight.fromY, flight.toY) - 44;
          const duration = flight.duration ?? 0.3;

          return (
            <motion.div
              key={flight.id}
              initial={{
                x: flight.fromX - 21,
                y: flight.fromY - 21,
                scale: 1.05,
                opacity: 1,
                rotate: 0,
              }}
              animate={{
                x: [flight.fromX - 21, midX - 21, flight.toX - 19],
                y: [flight.fromY - 21, arcLift - 21, flight.toY - 12],
                scale: [1.05, 1.16, 0.84],
                rotate: [0, 14, 0],
                opacity: [1, 1, 0.96],
              }}
              exit={{ opacity: 0, scale: 0.7 }}
              transition={{
                duration,
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{
                boxShadow: `0 3px 0 ${palette.rim}, 0 8px 16px rgba(0, 0, 0, 0.28)`,
              }}
              className="absolute top-0 left-0 w-[42px] h-[42px] rounded-full"
            >
              <LuxuryChipSvg value={flight.value} tier={flight.tier} showLabel />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
