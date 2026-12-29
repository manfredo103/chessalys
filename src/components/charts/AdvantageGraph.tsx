import React, { useMemo, useRef, useState } from 'react';
import {
  CLASSIFICATION_META,
  type AnalyzedMove,
  type MoveClassification,
} from '../../types/analysis';
import { scoreToDisplayEval, scoreToWhiteWinProb } from '../../analysis/winProbability';
import { INACCURACY_SET } from '../../hooks/useRetryDrill';

interface AdvantageGraphProps {
  moves: AnalyzedMove[];
  totalExpectedPlies: number;
  currentPly: number;
  reviewColor: 'w' | 'b';
  onSelectPly: (ply: number) => void;
}

const NOTABLE_DOTS = new Set<MoveClassification>([
  'brilliant',
  'great',
  'mistake',
  'miss',
  'blunder',
]);

export const AdvantageGraph: React.FC<AdvantageGraphProps> = ({
  moves,
  totalExpectedPlies,
  currentPly,
  reviewColor,
  onSelectPly,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoveredPly, setHoveredPly] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const width = 400;
  const height = 92;
  const totalSlots = Math.max(1, totalExpectedPlies, moves.length);

  const points = useMemo(() => {
    // Point 0 = initial balanced position (50%)
    const pts: { ply: number; x: number; y: number; whiteWin: number; move?: AnalyzedMove }[] = [
      { ply: 0, x: 0, y: height / 2, whiteWin: 50 },
    ];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const whiteWin = scoreToWhiteWinProb(m.evalAfter);
      const x = ((i + 1) / totalSlots) * width;
      const y = height - (whiteWin / 100) * height;
      pts.push({ ply: m.ply, x, y, whiteWin, move: m });
    }
    return pts;
  }, [moves, totalSlots]);

  const { linePath, whiteAreaPath } = useMemo(() => {
    if (points.length === 0) return { linePath: '', whiteAreaPath: '' };
    const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const last = points[points.length - 1];
    const area = `${line} L${last.x.toFixed(1)},${height} L0,${height} Z`;
    return { linePath: line, whiteAreaPath: area };
  }, [points]);

  const clientXToPly = (clientX: number): number => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const maxClickable = moves.length;
    return Math.min(maxClickable, Math.round(ratio * totalSlots));
  };

  const activePoint = points[Math.min(currentPly, points.length - 1)] ?? points[0];
  const hoveredPoint = hoveredPly !== null ? points[hoveredPly] : null;

  return (
    <div className="relative bg-[#1b1917] rounded-lg border border-white/8 overflow-hidden select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-[84px] block cursor-pointer"
        onPointerDown={(e) => {
          setDragging(true);
          onSelectPly(clientXToPly(e.clientX));
        }}
        onPointerMove={(e) => {
          const ply = clientXToPly(e.clientX);
          setHoveredPly(ply);
          if (dragging) onSelectPly(ply);
        }}
        onPointerUp={() => setDragging(false)}
        onPointerLeave={() => {
          setDragging(false);
          setHoveredPly(null);
        }}
      >
        {/* Dark background (Black advantage region) */}
        <rect x="0" y="0" width={width} height={height} fill="#2a2724" />

        {/* White advantage filled area below the curve */}
        {whiteAreaPath && <path d={whiteAreaPath} fill="#e7e3db" />}

        {/* Equal 0.0 midline */}
        <line
          x1="0"
          y1={height / 2}
          x2={width}
          y2={height / 2}
          stroke="rgba(128,128,128,0.45)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Crisp evaluation boundary line */}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#81b64c"
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {/* Active ply vertical cursor */}
        {activePoint && (
          <line
            x1={activePoint.x}
            y1="0"
            x2={activePoint.x}
            y2={height}
            stroke="#81b64c"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {/* Hover guide */}
        {hoveredPoint && hoveredPoint.ply !== currentPly && (
          <line
            x1={hoveredPoint.x}
            y1="0"
            x2={hoveredPoint.x}
            y2={height}
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {/* Notable move dots positioned accurately in HTML so circles never stretch horizontally */}
      <div className="pointer-events-none absolute inset-0">
        {points.map((p) => {
          if (!p.move || p.move.color !== reviewColor || !NOTABLE_DOTS.has(p.move.classification)) {
            return null;
          }
          const color = CLASSIFICATION_META[p.move.classification].color;
          const leftPct = (p.x / width) * 100;
          const topPct = (p.y / height) * 100;
          const isCurrent = p.ply === currentPly;
          return (
            <span
              key={p.ply}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                backgroundColor: color,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-black/70 transition-transform ${
                isCurrent ? 'w-2.5 h-2.5 scale-125' : 'w-1.5 h-1.5'
              }`}
            />
          );
        })}
      </div>

      {/* Hover Tooltip */}
      {hoveredPoint && hoveredPoint.move && (
        <div
          style={{
            left: `${Math.max(14, Math.min(86, (hoveredPoint.x / width) * 100))}%`,
          }}
          className="pointer-events-none absolute top-1.5 -translate-x-1/2 z-20 px-2 py-0.5 rounded bg-[#151311]/95 border border-white/15 text-[11px] font-semibold text-stone-100 whitespace-nowrap shadow-lg flex items-center gap-1.5"
        >
          <span className="text-stone-400">
            {hoveredPoint.move.moveNumber}
            {hoveredPoint.move.color === 'w' ? '.' : '...'}
          </span>
          <span>{hoveredPoint.move.san}</span>
          <span
            style={
              hoveredPoint.move.color === reviewColor ||
              !INACCURACY_SET.has(hoveredPoint.move.classification)
                ? { color: CLASSIFICATION_META[hoveredPoint.move.classification].color }
                : undefined
            }
            className="font-bold text-stone-300"
          >
            {scoreToDisplayEval(hoveredPoint.move.evalAfter, {
              isCheckmate: hoveredPoint.move.isCheckmate,
              mover: hoveredPoint.move.color,
            })}
          </span>
        </div>
      )}
    </div>
  );
};
