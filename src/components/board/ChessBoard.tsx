import React, { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { BoardTheme, MoveClassification, PieceColor, PieceType } from '../../types/analysis';
import { CLASSIFICATION_META } from '../../types/analysis';
import { PieceSvg } from './pieceSvgs';
import { ClassificationIcon } from './ClassificationIcon';

export interface BoardArrow {
  from: string;
  to: string;
  color: string;
  opacity?: number;
}

export interface SquareBadge {
  square: string;
  classification: MoveClassification;
}

interface ChessBoardProps {
  fen: string;
  orientation: 'white' | 'black';
  theme: BoardTheme;
  lastMove?: { from: string; to: string } | null;
  arrows?: BoardArrow[];
  badge?: SquareBadge | null;
  interactive?: boolean;
  allowedColor?: PieceColor;
  hintSquare?: string | null;
  onAttemptMove?: (from: string, to: string, promotion?: PieceType) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const THEME_PALETTES: Record<
  BoardTheme,
  { light: string; dark: string; lightHighlight: string; darkHighlight: string; coordLight: string; coordDark: string }
> = {
  green: {
    light: '#eeeed2',
    dark: '#769656',
    lightHighlight: '#f5f682',
    darkHighlight: '#b9ca43',
    coordLight: '#769656',
    coordDark: '#eeeed2',
  },
  walnut: {
    light: '#f0d9b5',
    dark: '#b58863',
    lightHighlight: '#f7ec74',
    darkHighlight: '#dac34b',
    coordLight: '#b58863',
    coordDark: '#f0d9b5',
  },
  slate: {
    light: '#dee3e6',
    dark: '#8ca2ad',
    lightHighlight: '#c6e5f5',
    darkHighlight: '#7db9d9',
    coordLight: '#6b808c',
    coordDark: '#dee3e6',
  },
};

function squareToGrid(square: string, orientation: 'white' | 'black'): { col: number; row: number } {
  const fileIdx = square.charCodeAt(0) - 97; // 0..7
  const rankIdx = Number.parseInt(square[1], 10) - 1; // 0..7 (0 = rank 1)
  if (orientation === 'white') {
    return { col: fileIdx, row: 7 - rankIdx };
  }
  return { col: 7 - fileIdx, row: rankIdx };
}

function squareCenterSvg(square: string, orientation: 'white' | 'black'): { x: number; y: number } {
  const { col, row } = squareToGrid(square, orientation);
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

function isKnightDelta(from: string, to: string): boolean {
  const df = Math.abs(from.charCodeAt(0) - to.charCodeAt(0));
  const dr = Math.abs(Number(from[1]) - Number(to[1]));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

function renderArrowShape(arrow: BoardArrow, orientation: 'white' | 'black', idx: number) {
  const start = squareCenterSvg(arrow.from, orientation);
  const end = squareCenterSvg(arrow.to, orientation);
  const opacity = arrow.opacity ?? 0.84;

  // Knight L-shaped arrow
  if (isKnightDelta(arrow.from, arrow.to)) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    // Bend along the longer axis first
    const corner =
      Math.abs(dx) > Math.abs(dy)
        ? { x: end.x, y: start.y }
        : { x: start.x, y: end.y };

    const segDx = end.x - corner.x;
    const segDy = end.y - corner.y;
    const segLen = Math.hypot(segDx, segDy) || 1;
    const ux = segDx / segLen;
    const uy = segDy / segLen;
    const tipX = end.x - ux * 12;
    const tipY = end.y - uy * 12;
    const shaftEndX = tipX - ux * 26;
    const shaftEndY = tipY - uy * 26;
    const perpX = -uy;
    const perpY = ux;

    const headPoints = `${tipX},${tipY} ${shaftEndX + perpX * 22},${shaftEndY + perpY * 22} ${shaftEndX - perpX * 22},${shaftEndY - perpY * 22}`;

    return (
      <g key={`${arrow.from}-${arrow.to}-${idx}`} opacity={opacity}>
        <polyline
          points={`${start.x},${start.y} ${corner.x},${corner.y} ${shaftEndX},${shaftEndY}`}
          fill="none"
          stroke={arrow.color}
          strokeWidth="17"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polygon points={headPoints} fill={arrow.color} />
      </g>
    );
  }

  // Straight arrow
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;
  const ux = dx / len;
  const uy = dy / len;

  const startX = start.x + ux * 16;
  const startY = start.y + uy * 16;
  const tipX = end.x - ux * 10;
  const tipY = end.y - uy * 10;
  const shaftEndX = tipX - ux * 28;
  const shaftEndY = tipY - uy * 28;
  const perpX = -uy;
  const perpY = ux;

  const headPoints = `${tipX},${tipY} ${shaftEndX + perpX * 23},${shaftEndY + perpY * 23} ${shaftEndX - perpX * 23},${shaftEndY - perpY * 23}`;

  return (
    <g key={`${arrow.from}-${arrow.to}-${idx}`} opacity={opacity}>
      <line
        x1={startX}
        y1={startY}
        x2={shaftEndX}
        y2={shaftEndY}
        stroke={arrow.color}
        strokeWidth="17"
        strokeLinecap="round"
      />
      <polygon points={headPoints} fill={arrow.color} />
    </g>
  );
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  theme,
  lastMove,
  arrows = [],
  badge,
  interactive = false,
  allowedColor,
  hintSquare,
  onAttemptMove,
}) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{
    from: string;
    color: PieceColor;
    type: PieceType;
    x: number;
    y: number;
  } | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string;
    to: string;
    color: PieceColor;
  } | null>(null);
  const [userArrows, setUserArrows] = useState<BoardArrow[]>([]);
  const [rightDragStart, setRightDragStart] = useState<string | null>(null);

  const palette = THEME_PALETTES[theme];

  const { chess, pieces, checkedKingSquare } = useMemo(() => {
    const c = new Chess(fen);
    const map = new Map<string, { color: PieceColor; type: PieceType }>();
    let checkSq: string | null = null;
    const isInCheck = c.isCheck();
    const turn = c.turn();

    const boardMatrix = c.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const cell = boardMatrix[r][f];
        if (!cell) continue;
        map.set(cell.square, { color: cell.color as PieceColor, type: cell.type as PieceType });
        if (isInCheck && cell.type === 'k' && cell.color === turn) {
          checkSq = cell.square;
        }
      }
    }
    return { chess: c, pieces: map, checkedKingSquare: checkSq };
  }, [fen]);

  // Reset user selections & user annotations whenever FEN changes
  const prevFenRef = useRef(fen);
  if (prevFenRef.current !== fen) {
    prevFenRef.current = fen;
    if (selectedSquare !== null) setSelectedSquare(null);
    if (pendingPromotion !== null) setPendingPromotion(null);
    if (userArrows.length > 0) setUserArrows([]);
  }

  const legalDestinations = useMemo(() => {
    if (!interactive || !selectedSquare) return new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    const moves = chess.moves({
      square: selectedSquare as Parameters<Chess['moves']>[0]['square'],
      verbose: true,
    });
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    for (const m of moves) {
      map.set(m.to, {
        isCapture: Boolean(m.captured),
        isPromotion: Boolean(m.promotion),
      });
    }
    return map;
  }, [chess, interactive, selectedSquare]);

  const displayedFiles = orientation === 'white' ? FILES : [...FILES].reverse();
  const displayedRanks = orientation === 'white' ? RANKS : [...RANKS].reverse();

  const pointToSquare = (clientX: number, clientY: number): string | null => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return `${displayedFiles[col]}${displayedRanks[row]}`;
  };

  const tryCommitMove = (from: string, to: string) => {
    if (!interactive || !onAttemptMove) return false;
    const matching = chess
      .moves({ square: from as Parameters<Chess['moves']>[0]['square'], verbose: true })
      .filter((m) => m.to === to);

    if (matching.length === 0) return false;

    const needsPromotion = matching.some((m) => Boolean(m.promotion));
    if (needsPromotion) {
      const piece = pieces.get(from);
      if (piece) {
        setPendingPromotion({ from, to, color: piece.color });
      }
      setSelectedSquare(null);
      return true;
    }

    setSelectedSquare(null);
    onAttemptMove(from, to);
    return true;
  };

  const handleSquareClick = (sq: string) => {
    setUserArrows([]);
    if (!interactive) return;

    const piece = pieces.get(sq);
    const activeTurn = allowedColor ?? (chess.turn() as PieceColor);

    if (selectedSquare && selectedSquare !== sq) {
      if (tryCommitMove(selectedSquare, sq)) {
        return;
      }
    }

    if (piece && piece.color === activeTurn && piece.color === chess.turn()) {
      setSelectedSquare((prev) => (prev === sq ? null : sq));
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent, sq: string) => {
    // Right-click arrow annotation start
    if (e.button === 2) {
      setRightDragStart(sq);
      return;
    }
    if (e.button !== 0 || !interactive) return;

    const piece = pieces.get(sq);
    const activeTurn = allowedColor ?? (chess.turn() as PieceColor);
    if (!piece || piece.color !== activeTurn || piece.color !== chess.turn()) {
      return;
    }

    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSelectedSquare(sq);
    setDragState({
      from: sq,
      color: piece.color,
      type: piece.type,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handleBoardPointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setDragState((prev) =>
      prev ? { ...prev, x: e.clientX - rect.left, y: e.clientY - rect.top } : null
    );
  };

  const handleBoardPointerUp = (e: React.PointerEvent) => {
    if (e.button === 2 && rightDragStart) {
      const target = pointToSquare(e.clientX, e.clientY);
      if (target && target !== rightDragStart) {
        setUserArrows((prev) => {
          const exists = prev.some((a) => a.from === rightDragStart && a.to === target);
          if (exists) {
            return prev.filter((a) => !(a.from === rightDragStart && a.to === target));
          }
          return [...prev, { from: rightDragStart, to: target, color: '#f59e0b', opacity: 0.8 }];
        });
      }
      setRightDragStart(null);
      return;
    }

    if (!dragState) return;
    const dropSquare = pointToSquare(e.clientX, e.clientY);
    const fromSq = dragState.from;
    setDragState(null);
    if (dropSquare && dropSquare !== fromSq) {
      tryCommitMove(fromSq, dropSquare);
    }
  };

  const allArrows = useMemo(() => [...arrows, ...userArrows], [arrows, userArrows]);

  // Badge pixel coordinates as percentages so it overlaps top-right corner of destination square cleanly
  const badgePos = useMemo(() => {
    if (!badge) return null;
    const { col, row } = squareToGrid(badge.square, orientation);
    return {
      leftPct: (col + 1) * 12.5,
      topPct: row * 12.5,
      meta: CLASSIFICATION_META[badge.classification],
    };
  }, [badge, orientation]);

  return (
    <div
      ref={boardRef}
      onPointerMove={handleBoardPointerMove}
      onPointerUp={handleBoardPointerUp}
      onContextMenu={(e) => e.preventDefault()}
      className="relative aspect-square w-full select-none rounded-[4px] overflow-visible shadow-2xl ring-1 ring-black/40 touch-none"
    >
      {/* 8x8 Squares Grid */}
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full rounded-[4px] overflow-hidden">
        {displayedRanks.map((rank, rowIdx) =>
          displayedFiles.map((file, colIdx) => {
            const sq = `${file}${rank}`;
            const isLight = (file.charCodeAt(0) - 97 + Number(rank)) % 2 !== 0;
            const isLast = lastMove?.from === sq || lastMove?.to === sq;
            const isSelected = selectedSquare === sq;
            const isHint = hintSquare === sq;
            const legalInfo = legalDestinations.get(sq);
            const piece = pieces.get(sq);
            const isDraggingThis = dragState?.from === sq;
            const isCheckedKing = checkedKingSquare === sq;

            let bgColor = isLight ? palette.light : palette.dark;
            if (isLast || isSelected) {
              bgColor = isLight ? palette.lightHighlight : palette.darkHighlight;
            }

            return (
              <div
                key={sq}
                data-square={sq}
                onClick={() => handleSquareClick(sq)}
                onPointerDown={(e) => handlePointerDown(e, sq)}
                style={{ backgroundColor: bgColor }}
                className={`relative flex items-center justify-center ${
                  interactive ? 'cursor-pointer' : ''
                } ${isHint ? 'animate-hint-pulse' : ''}`}
              >
                {/* King in check crimson radial glow */}
                {isCheckedKing && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(235,40,40,0.92) 0%, rgba(220,30,30,0.6) 45%, rgba(200,20,20,0) 76%)',
                    }}
                  />
                )}

                {/* Rank coordinate on leftmost column */}
                {colIdx === 0 && (
                  <span
                    style={{ color: isLight ? palette.coordLight : palette.coordDark }}
                    className="pointer-events-none absolute top-[2px] left-[3px] text-[10px] sm:text-[11px] font-bold leading-none"
                  >
                    {rank}
                  </span>
                )}

                {/* File coordinate on bottom row */}
                {rowIdx === 7 && (
                  <span
                    style={{ color: isLight ? palette.coordLight : palette.coordDark }}
                    className="pointer-events-none absolute bottom-[2px] right-[3px] text-[10px] sm:text-[11px] font-bold leading-none"
                  >
                    {file}
                  </span>
                )}

                {/* Legal move target hint dot or capture ring */}
                {legalInfo && !legalInfo.isCapture && (
                  <span className="pointer-events-none absolute w-[28%] h-[28%] rounded-full bg-black/22" />
                )}
                {legalInfo && legalInfo.isCapture && (
                  <span className="pointer-events-none absolute inset-[6%] rounded-full border-[5px] border-black/22" />
                )}

                {/* Piece SVG */}
                {piece && (
                  <div
                    className={`w-[88%] h-[88%] transition-transform duration-100 ${
                      isDraggingThis ? 'opacity-25 scale-90' : 'opacity-100'
                    }`}
                  >
                    <PieceSvg color={piece.color} type={piece.type} />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* SVG Arrow Layer */}
      {allArrows.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="pointer-events-none absolute inset-0 w-full h-full z-10"
        >
          {allArrows.map((arrow, i) => renderArrowShape(arrow, orientation, i))}
        </svg>
      )}

      {/* Chess.com-style Destination Square Classification Badge */}
      {badge && badgePos && (
        <div
          key={`${badge.square}-${badge.classification}`}
          title={`${badgePos.meta.label}: ${badgePos.meta.description}`}
          style={{
            left: `${Math.min(97.5, badgePos.leftPct)}%`,
            top: `${Math.max(2.5, badgePos.topPct)}%`,
          }}
          className="pointer-events-none absolute z-20 -translate-x-[68%] -translate-y-[32%] w-[5.4%] min-w-[22px] max-w-[30px] aspect-square drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)] animate-badge-pop"
        >
          <ClassificationIcon classification={badge.classification} size="board" />
        </div>
      )}

      {/* Dragging Ghost Piece */}
      {dragState && (
        <div
          style={{
            left: dragState.x,
            top: dragState.y,
          }}
          className="pointer-events-none absolute z-30 w-[13%] aspect-square -translate-x-1/2 -translate-y-1/2 drop-shadow-xl"
        >
          <PieceSvg color={dragState.color} type={dragState.type} />
        </div>
      )}

      {/* Pawn Promotion Picker Dialog (for Retry Mistakes) */}
      {pendingPromotion && (
        <div className="absolute inset-0 z-40 bg-black/55 backdrop-blur-[1px] flex items-center justify-center rounded-[4px]">
          <div className="bg-[#262421] border border-white/15 rounded-xl p-3 shadow-2xl">
            <p className="text-xs font-semibold text-stone-300 text-center mb-2">
              Promote pawn to:
            </p>
            <div className="flex gap-2">
              {(['q', 'r', 'b', 'n'] as PieceType[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    const { from, to } = pendingPromotion;
                    setPendingPromotion(null);
                    onAttemptMove?.(from, to, p);
                  }}
                  className="w-14 h-14 p-1.5 rounded-lg bg-[#35322e] hover:bg-[#4a4640] border border-white/10 transition cursor-pointer"
                >
                  <PieceSvg color={pendingPromotion.color} type={p} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
