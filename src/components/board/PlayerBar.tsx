import React from 'react';
import type { PieceColor, PieceType } from '../../types/analysis';
import { PieceSvg } from './pieceSvgs';

interface PlayerBarProps {
  name: string;
  color: PieceColor;
  elo?: number;
  capturedPieces: PieceType[];
  materialAdvantage: number; // positive if this player is ahead
  accuracy?: number;
  estimatedRating?: number;
  isActiveTurn?: boolean;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({
  name,
  color,
  elo,
  capturedPieces,
  materialAdvantage,
  accuracy,
  estimatedRating,
  isActiveTurn,
}) => {
  const capturedColor: PieceColor = color === 'w' ? 'b' : 'w';

  return (
    <div className="flex items-center justify-between gap-2 px-1 py-1.5 min-h-[38px]">
      <div className="flex items-center gap-2.5 min-w-0">
        {/* Piece swatch */}
        <div
          className={`w-6 h-6 rounded-[5px] flex items-center justify-center shrink-0 ring-1 ${
            color === 'w'
              ? 'bg-[#f0ece4] ring-black/25'
              : 'bg-[#46423d] ring-white/20'
          } ${isActiveTurn ? 'ring-2 ring-[#81b64c]' : ''}`}
        >
          <PieceSvg color={color} type="k" lightOutlineOnBlack className="w-5 h-5" />
        </div>

        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="font-semibold text-sm text-stone-100 truncate">{name}</span>
          {elo && <span className="text-xs text-stone-400 font-medium">({elo})</span>}
        </div>

        {/* Captured enemy pieces + net material lead */}
        {(capturedPieces.length > 0 || materialAdvantage > 0) && (
          <div className="flex items-center ml-1 px-1.5 py-0.5 rounded-md bg-[#44403b] border border-white/12 shadow-inner">
            <div className="flex items-center -space-x-1">
              {capturedPieces.map((p, idx) => (
                <div key={`${p}-${idx}`} className="w-[18px] h-[18px]">
                  <PieceSvg color={capturedColor} type={p} lightOutlineOnBlack />
                </div>
              ))}
            </div>
            {materialAdvantage > 0 && (
              <span className="ml-1.5 text-[11px] font-bold text-stone-200">
                +{materialAdvantage}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Accuracy & Est. Rating badges when analysis is complete */}
      {accuracy !== undefined && (
        <div className="flex items-center gap-1.5 shrink-0">
          {estimatedRating !== undefined && (
            <span
              title="Estimated Game Rating"
              className="text-[11px] font-bold px-2 py-0.5 rounded bg-white/8 text-stone-300 border border-white/10"
            >
              ~{estimatedRating}
            </span>
          )}
          <span
            title="Game Accuracy"
            className={`text-xs font-extrabold px-2 py-0.5 rounded ${
              color === 'w'
                ? 'bg-[#f0ece4] text-[#1e1c1a]'
                : 'bg-[#3b3834] text-[#f0ece4] border border-white/15'
            }`}
          >
            {accuracy.toFixed(1)}%
          </span>
        </div>
      )}
    </div>
  );
};
