import React from 'react';
import type { EngineScore, PieceColor } from '../../types/analysis';
import { scoreToDisplayEval, scoreToEvalBarPercent } from '../../analysis/winProbability';

interface EvalBarProps {
  score: EngineScore;
  orientation: 'white' | 'black';
  isCheckmate?: boolean;
  mover?: PieceColor;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  score,
  orientation,
  isCheckmate,
  mover,
}) => {
  const whitePct = scoreToEvalBarPercent(score);
  const whiteAdvantage = score.type === 'mate' ? score.value > 0 : score.value >= 0;
  const label = scoreToDisplayEval(score, { isCheckmate, mover });

  // When orientation is 'white', White fills from the bottom up.
  // When orientation is 'black', White fills from the top down.
  const labelAtTop =
    (orientation === 'white' && !whiteAdvantage) ||
    (orientation === 'black' && whiteAdvantage);

  return (
    <div
      className="relative w-7 sm:w-8 h-full rounded-[4px] overflow-hidden bg-[#3a3734] ring-1 ring-black/40 select-none shrink-0"
      title={`Evaluation: ${label}`}
    >
      {/* White advantage fill */}
      <div
        style={{
          height: `${whitePct}%`,
          top: orientation === 'black' ? 0 : 'auto',
          bottom: orientation === 'white' ? 0 : 'auto',
        }}
        className="absolute inset-x-0 bg-[#f0ece4] transition-[height] duration-300 ease-out"
      />

      {/* Crisp score text pinned to winning end */}
      <span
        className={`absolute inset-x-0 text-center text-[10px] font-extrabold tracking-tight leading-none px-0.5 ${
          labelAtTop ? 'top-1.5' : 'bottom-1.5'
        } ${whiteAdvantage ? 'text-[#24211e]' : 'text-[#f0ece4]'}`}
      >
        {label}
      </span>
    </div>
  );
};
