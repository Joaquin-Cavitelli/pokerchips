import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { HandStage } from '../shared/pokerTypes';
import { soundFX } from '../utils/sound';

interface JokerCommunityCardsProps {
  stage: HandStage;
  handNumber: number;
}

const STAGE_LABEL: Record<HandStage, string> = {
  WAITING: 'Esperando mano',
  PREFLOP: 'Preflop · 3 cartas boca abajo',
  FLOP: 'Flop · 3 cartas boca arriba',
  TURN: 'Turn · 4 cartas boca arriba',
  RIVER: 'River · 5 cartas boca arriba',
  SHOWDOWN: 'Showdown · Cartas descubiertas',
};

function JokerLogoSvg() {
  return (
    <svg
      viewBox="0 0 64 72"
      className="w-7 h-8 sm:w-9 sm:h-10 text-emerald-700 dark:text-emerald-400"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Minimalist Jester Crown / Joker Emblem */}
      <path
        d="M32 10L24 27L11 19L16 41H48L53 19L40 27L32 10Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.12"
      />
      {/* Jester Bells */}
      <circle cx="10" cy="17" r="3" fill="currentColor" />
      <circle cx="32" cy="8" r="3.4" fill="currentColor" />
      <circle cx="54" cy="17" r="3" fill="currentColor" />
      {/* Base Collar */}
      <rect x="15" y="45" width="34" height="5" rx="2.5" fill="currentColor" />
      {/* Diamond Star Accent */}
      <path
        d="M32 54L36 60L32 66L28 60L32 54Z"
        fill="currentColor"
        fillOpacity="0.85"
      />
    </svg>
  );
}

interface SingleCardProps {
  index: number;
  dealt: boolean;
  faceUp: boolean;
  handNumber: number;
}

function StageCard({ index, dealt, faceUp, handNumber }: SingleCardProps) {
  if (!dealt) {
    return (
      <div
        className="w-[50px] h-[72px] sm:w-[62px] sm:h-[88px] rounded-xl border border-dashed border-slate-300/80 dark:border-slate-700/70 bg-slate-100/40 dark:bg-slate-900/30 flex items-center justify-center transition-colors"
        aria-hidden="true"
      >
        <div className="w-2 h-2 rounded-full bg-slate-300/60 dark:bg-slate-700/60" />
      </div>
    );
  }

  return (
    <motion.div
      key={`hand-${handNumber}-card-${index}`}
      initial={{ opacity: 0, y: -18, scale: 0.86 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: 0.28,
        delay: index < 3 ? index * 0.06 : 0.04,
        ease: [0.16, 1, 0.3, 1],
      }}
      className="card-perspective w-[50px] h-[72px] sm:w-[62px] sm:h-[88px]"
    >
      <motion.div
        className="relative w-full h-full card-preserve-3d"
        initial={false}
        animate={{ rotateY: faceUp ? 180 : 0 }}
        transition={{
          duration: 0.42,
          delay: faceUp && index < 3 ? index * 0.08 : 0,
          ease: [0.22, 1, 0.36, 1],
        }}
      >
        {/* CARD BACK (Boca abajo) */}
        <div className="absolute inset-0 card-backface-hidden rounded-xl bg-slate-800 dark:bg-slate-900 border border-slate-700 dark:border-slate-700 shadow-sm p-1 flex items-center justify-center">
          <div className="w-full h-full rounded-lg border border-slate-600/60 bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:6px_6px] flex items-center justify-center">
            <div className="w-4 h-4 rotate-45 border border-slate-400/50 rounded-[2px]" />
          </div>
        </div>

        {/* CARD FACE (Boca arriba - Joker Logo only, no text/suit/number) */}
        <div
          style={{ transform: 'rotateY(180deg)' }}
          className="absolute inset-0 card-backface-hidden rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 shadow-sm flex items-center justify-center select-none"
        >
          <JokerLogoSvg />
        </div>
      </motion.div>
    </motion.div>
  );
}

export function JokerCommunityCards({ stage, handNumber }: JokerCommunityCardsProps) {
  const prevStageRef = useRef<HandStage>(stage);

  useEffect(() => {
    if (prevStageRef.current !== stage && stage !== 'WAITING') {
      soundFX.cardFlip();
    }
    prevStageRef.current = stage;
  }, [stage]);

  // Card visibility logic matching physical Texas Hold'em stages:
  // PREFLOP: 3 flop cards dealt face-down (boca abajo), Turn & River slots outlined
  // FLOP: 3 flop cards flip face-up (Joker logo)
  // TURN: 4th card dealt & flipped face-up
  // RIVER / SHOWDOWN: 5th card dealt & flipped face-up
  const cards = [0, 1, 2, 3, 4].map((idx) => {
    let dealt = false;
    let faceUp = false;

    if (stage === 'PREFLOP') {
      dealt = idx < 3;
      faceUp = false;
    } else if (stage === 'FLOP') {
      dealt = idx < 3;
      faceUp = idx < 3;
    } else if (stage === 'TURN') {
      dealt = idx < 4;
      faceUp = idx < 4;
    } else if (stage === 'RIVER' || stage === 'SHOWDOWN') {
      dealt = true;
      faceUp = true;
    }

    return { idx, dealt, faceUp };
  });

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center justify-center gap-1.5 sm:gap-2.5">
        {cards.map((c) => (
          <StageCard
            key={c.idx}
            index={c.idx}
            dealt={c.dealt}
            faceUp={c.faceUp}
            handNumber={handNumber}
          />
        ))}
      </div>
      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tracking-tight">
        {STAGE_LABEL[stage]}
      </p>
    </div>
  );
}
