import { motion } from 'motion/react';
import type React from 'react';

export interface ChipPalette {
  base: string;
  rim: string;
  edgeSpot: string;
  edgeAccent: string;
  medallionBg: string;
  medallionRing: string;
  medallionText: string;
}

export const CHIP_PALETTES: ChipPalette[] = [
  // Tier 0 (5): Ruby Crimson & Ivory
  {
    base: '#B91C1C',
    rim: '#7F1D1D',
    edgeSpot: '#FAF8F4',
    edgeAccent: '#D4AF37',
    medallionBg: '#FAF8F4',
    medallionRing: '#D4AF37',
    medallionText: '#991B1B',
  },
  // Tier 1 (25): Imperial Emerald & Champagne
  {
    base: '#047857',
    rim: '#064E3B',
    edgeSpot: '#FAF8F4',
    edgeAccent: '#D4AF37',
    medallionBg: '#FAF8F4',
    medallionRing: '#D4AF37',
    medallionText: '#065F46',
  },
  // Tier 2 (50): Royal Sapphire & Silver
  {
    base: '#1D4ED8',
    rim: '#1E3A8A',
    edgeSpot: '#F8FAFC',
    edgeAccent: '#93C5FD',
    medallionBg: '#FAF8F4',
    medallionRing: '#94A3B8',
    medallionText: '#1E3A8A',
  },
  // Tier 3 (100): Obsidian Charcoal & Gold
  {
    base: '#1E293B',
    rim: '#090D16',
    edgeSpot: '#EAB308',
    edgeAccent: '#FEF08A',
    medallionBg: '#0F172A',
    medallionRing: '#D4AF37',
    medallionText: '#FDE68A',
  },
  // Tier 4 (500): Burnished Amber Gold
  {
    base: '#B45309',
    rim: '#78350F',
    edgeSpot: '#FFFBEB',
    edgeAccent: '#F59E0B',
    medallionBg: '#FFFBEB',
    medallionRing: '#D97706',
    medallionText: '#78350F',
  },
];

export function formatCompactChip(val: number): string {
  if (val >= 1000) {
    const k = val / 1000;
    return Number.isInteger(k) ? `${k}K` : `${k.toFixed(1)}K`;
  }
  return String(val);
}

export interface StagedChipItem {
  id: string;
  value: number;
  tier: number;
}

export function decomposeAmountToChips(
  amount: number,
  chipValues: number[],
  maxChips = 24
): StagedChipItem[] {
  if (amount <= 0 || chipValues.length === 0) return [];
  const indexed = chipValues
    .map((val, tier) => ({ val, tier }))
    .sort((a, b) => b.val - a.val);

  const result: StagedChipItem[] = [];
  let remaining = Math.floor(amount);

  for (const { val, tier } of indexed) {
    if (val <= 0) continue;
    while (remaining >= val && result.length < maxChips) {
      remaining -= val;
      result.push({
        id: `dec_${tier}_${result.length}`,
        value: val,
        tier,
      });
    }
  }

  if (remaining > 0 && result.length === 0) {
    const smallest = indexed[indexed.length - 1];
    result.push({
      id: `dec_min_0`,
      value: smallest.val,
      tier: smallest.tier,
    });
  }

  return result.reverse();
}

export function LuxuryChipSvg({
  value,
  tier,
  showLabel = true,
  className = 'w-full h-full',
}: {
  value: number;
  tier: number;
  showLabel?: boolean;
  className?: string;
}) {
  const p = CHIP_PALETTES[tier % CHIP_PALETTES.length];
  const label = formatCompactChip(value);
  const fontSize = label.length >= 4 ? '14' : label.length === 3 ? '16' : '18';

  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      {/* Base clay disc */}
      <circle cx="50" cy="50" r="48" fill={p.base} stroke={p.rim} strokeWidth="2.5" />

      {/* 6 authentic radial edge-spot inlays */}
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <g key={angle} transform={`rotate(${angle} 50 50)`}>
          <rect
            x="43"
            y="2.5"
            width="14"
            height="12.5"
            rx="2"
            fill={p.edgeSpot}
          />
          <rect
            x="47.5"
            y="2.5"
            width="5"
            height="12.5"
            fill={p.edgeAccent}
            opacity="0.85"
          />
        </g>
      ))}

      {/* Subtle milled clay mold ring */}
      <circle
        cx="50"
        cy="50"
        r="34"
        fill="none"
        stroke={p.edgeSpot}
        strokeWidth="1.2"
        strokeDasharray="2.5 3.5"
        opacity="0.5"
      />

      {/* Center luxury medallion inlay */}
      <circle
        cx="50"
        cy="50"
        r="28.5"
        fill={p.medallionBg}
        stroke={p.medallionRing}
        strokeWidth="2.2"
      />
      <circle
        cx="50"
        cy="50"
        r="24.5"
        fill="none"
        stroke={p.medallionRing}
        strokeWidth="0.7"
        opacity="0.55"
      />

      {/* Top-left subtle studio specular sheen */}
      <ellipse
        cx="40"
        cy="34"
        rx="24"
        ry="14"
        transform="rotate(-22 40 34)"
        fill="#ffffff"
        opacity="0.14"
      />

      {showLabel && (
        <text
          x="50"
          y="50"
          textAnchor="middle"
          dominantBaseline="central"
          fill={p.medallionText}
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontWeight="700"
          fontSize={fontSize}
          letterSpacing="-0.5"
        >
          {label}
        </text>
      )}
    </svg>
  );
}

interface PokerChipProps {
  value: number;
  tier: number;
  disabled?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  size?: 'sm' | 'md';
}

export function PokerChip({
  value,
  tier,
  disabled = false,
  onClick,
  size = 'md',
}: PokerChipProps) {
  const palette = CHIP_PALETTES[tier % CHIP_PALETTES.length];
  const dims = size === 'sm' ? 'w-11 h-11' : 'w-14 h-14';

  return (
    <motion.button
      type="button"
      disabled={disabled}
      onClick={onClick}
      whileTap={disabled ? undefined : { scale: 0.9, y: 2 }}
      transition={{ duration: 0.1 }}
      style={{
        boxShadow: `0 3px 0 ${palette.rim}, 0 6px 12px rgba(15, 23, 42, 0.22)`,
      }}
      className={`relative ${dims} rounded-full select-none shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900`}
      aria-label={`Agregar ficha de ${value}`}
    >
      <LuxuryChipSvg value={value} tier={tier} showLabel />
    </motion.button>
  );
}

interface StackedChipDiscProps {
  value: number;
  tier: number;
  showLabel?: boolean;
}

export function StackedChipDisc({ value, tier, showLabel = false }: StackedChipDiscProps) {
  const p = CHIP_PALETTES[tier % CHIP_PALETTES.length];
  const label = formatCompactChip(value);
  const fontSize = label.length >= 4 ? '12' : label.length === 3 ? '13.5' : '15';

  return (
    <svg
      viewBox="0 0 100 66"
      className="w-10 h-[26px] select-none overflow-visible drop-shadow-[0_2px_3px_rgba(0,0,0,0.28)]"
      aria-hidden="true"
    >
      {/* 3D Clay Cylinder Side Wall (visible thickness at bottom/front) */}
      <path
        d="M 4 27 A 46 23 0 0 0 96 27 L 96 39 A 46 23 0 0 1 4 39 Z"
        fill={p.rim}
      />
      {/* Side edge-spot inlays along the front rim */}
      <path
        d="M 16 42.5 L 24 46 L 24 58 L 16 54.5 Z"
        fill={p.edgeSpot}
        opacity="0.92"
      />
      <rect x="45.5" y="49.5" width="9" height="12.5" rx="0.8" fill={p.edgeSpot} opacity="0.95" />
      <path
        d="M 76 46 L 84 42.5 L 84 54.5 L 76 58 Z"
        fill={p.edgeSpot}
        opacity="0.92"
      />

      {/* Top True Ellipse Face */}
      <ellipse
        cx="50"
        cy="27"
        rx="46"
        ry="23"
        fill={p.base}
        stroke={p.rim}
        strokeWidth="1.5"
      />

      {/* Radial Top Edge-Spots (matching true ellipse geometry) */}
      <rect x="44" y="4.5" width="12" height="6" rx="1.2" fill={p.edgeSpot} />
      <rect x="44" y="43.5" width="12" height="6" rx="1.2" fill={p.edgeSpot} />
      <ellipse cx="12.5" cy="18.5" rx="5.5" ry="3" transform="rotate(-24 12.5 18.5)" fill={p.edgeSpot} />
      <ellipse cx="87.5" cy="18.5" rx="5.5" ry="3" transform="rotate(24 87.5 18.5)" fill={p.edgeSpot} />
      <ellipse cx="12.5" cy="35.5" rx="5.5" ry="3" transform="rotate(24 12.5 35.5)" fill={p.edgeSpot} />
      <ellipse cx="87.5" cy="35.5" rx="5.5" ry="3" transform="rotate(-24 87.5 35.5)" fill={p.edgeSpot} />

      {/* Inner Milled Ring */}
      <ellipse
        cx="50"
        cy="27"
        rx="34"
        ry="16.5"
        fill="none"
        stroke={p.edgeSpot}
        strokeWidth="1"
        strokeDasharray="2.5 3"
        opacity="0.45"
      />

      {/* Center Luxury Medallion */}
      <ellipse
        cx="50"
        cy="27"
        rx="26"
        ry="12.5"
        fill={p.medallionBg}
        stroke={p.medallionRing}
        strokeWidth="1.8"
      />

      {showLabel && (
        <text
          x="50"
          y="27"
          textAnchor="middle"
          dominantBaseline="central"
          fill={p.medallionText}
          fontFamily="JetBrains Mono, ui-monospace, monospace"
          fontWeight="700"
          fontSize={fontSize}
        >
          {label}
        </text>
      )}
    </svg>
  );
}
