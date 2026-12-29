import React, { useEffect, useRef } from 'react';
import { BookOpen } from 'lucide-react';
import type { AnalyzedMove, OpeningInfo, ParsedMove } from '../../types/analysis';
import { scoreToDisplayEval } from '../../analysis/winProbability';
import { INACCURACY_SET } from '../../hooks/useRetryDrill';
import { ClassificationIcon } from '../board/ClassificationIcon';

interface MoveListProps {
  parsedMoves: ParsedMove[];
  analyzedByPly: Map<number, AnalyzedMove>;
  currentPly: number;
  reviewColor: 'w' | 'b';
  opening: OpeningInfo | null;
  onSelectPly: (ply: number) => void;
}

export const MoveList: React.FC<MoveListProps> = ({
  parsedMoves,
  analyzedByPly,
  currentPly,
  reviewColor,
  opening,
  onSelectPly,
}) => {
  const activeRowRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [currentPly]);

  // Group by moveNumber + color so custom Black-first FEN positions align in the Black column
  const rows: { num: number; white?: ParsedMove; black?: ParsedMove }[] = [];
  for (const m of parsedMoves) {
    const lastRow = rows[rows.length - 1];
    if (m.color === 'b' && lastRow && lastRow.num === m.moveNumber && !lastRow.black) {
      lastRow.black = m;
    } else if (m.color === 'w') {
      rows.push({ num: m.moveNumber, white: m });
    } else {
      rows.push({ num: m.moveNumber, black: m });
    }
  }

  const renderMoveCell = (pm?: ParsedMove, placeholder = false) => {
    if (!pm) {
      return (
        <div className="flex-1 px-2 py-1.5 text-xs font-mono text-stone-600 select-none">
          {placeholder ? '...' : ''}
        </div>
      );
    }
    const analyzed = analyzedByPly.get(pm.ply);
    const active = currentPly === pm.ply;

    return (
      <button
        ref={active ? activeRowRef : undefined}
        type="button"
        onClick={() => onSelectPly(pm.ply)}
        className={`flex-1 flex items-center justify-between gap-1 px-2 py-1.5 rounded text-left transition cursor-pointer ${
          active
            ? 'bg-[#81b64c]/25 text-white ring-1 ring-[#81b64c]/60'
            : 'hover:bg-white/6 text-stone-200'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {analyzed && (pm.color === reviewColor || !INACCURACY_SET.has(analyzed.classification)) ? (
            <ClassificationIcon classification={analyzed.classification} size="xs" />
          ) : (
            <span className="w-4 h-4 rounded-full bg-white/6 shrink-0" />
          )}
          <span className="font-mono text-[13px] font-semibold truncate">{pm.san}</span>
        </span>
        {analyzed && (
          <span className="text-[10px] font-mono text-stone-400 shrink-0">
            {scoreToDisplayEval(analyzed.evalAfter, {
              isCheckmate: analyzed.isCheckmate,
              mover: analyzed.color,
            })}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col min-h-0 flex-1 bg-[#22201d] rounded-xl border border-white/8 overflow-hidden">
      {/* ECO Opening Header */}
      {opening && (
        <div className="px-3 py-2 bg-[#2a2723] border-b border-white/8 flex items-center gap-2 shrink-0">
          <BookOpen className="w-3.5 h-3.5 text-[#a88865] shrink-0" />
          <span className="text-[11px] font-bold text-[#c9a984] shrink-0">{opening.eco}</span>
          <span className="text-xs text-stone-300 truncate" title={opening.name}>
            {opening.name}
          </span>
        </div>
      )}

      {/* Move Pairs Table */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {rows.length === 0 ? (
          <p className="text-xs text-stone-500 text-center py-6">No moves loaded.</p>
        ) : (
          rows.map((row) => (
            <div key={row.num} className="flex items-center gap-1">
              <span className="w-7 text-right pr-1 text-[11px] font-mono text-stone-500 select-none shrink-0">
                {row.num}.
              </span>
              {renderMoveCell(row.white, Boolean(row.black))}
              {renderMoveCell(row.black)}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
