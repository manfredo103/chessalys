import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../../App';
import { CoachCard } from '../review/CoachCard';
import type { AnalyzedMove } from '../../types/analysis';

const MOCK_BLACK_BLUNDER: AnalyzedMove = {
  ply: 10,
  moveNumber: 5,
  color: 'b',
  san: 'Qe7',
  uci: 'd8e7',
  from: 'd8',
  to: 'e7',
  piece: 'q',
  flags: 'n',
  fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1',
  fenAfter: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 1 2',
  epdAfter: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',
  coreKeyAfter: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq',
  isCheck: false,
  isCheckmate: false,
  isStalemate: false,
  isDraw: false,
  legalMoveCountBefore: 20,
  capturedByWhite: [],
  capturedByBlack: [],
  materialDiff: 0,
  evalBefore: { type: 'cp', value: 10 },
  evalAfter: { type: 'cp', value: 420 },
  winProbBefore: 49,
  winProbAfter: 18,
  expectedPointsLost: 0.31,
  moveAccuracy: 22,
  centipawnLoss: 410,
  classification: 'blunder',
  bestMoveUci: 'g8f6',
  bestMoveSan: 'Nf6',
  topLinesBefore: [
    { multipv: 1, depth: 15, score: { type: 'cp', value: 10 }, uciMoves: ['g8f6'], sanMoves: ['Nf6'] },
  ],
  bestReplyLines: [],
  phase: 'opening',
  isBook: false,
  coachTitle: 'Qe7 is a Blunder',
  coachComment: 'This severely damages your position. Nf6 was much stronger.',
  tacticalTags: [],
};

describe('App UI smoke test', () => {
  it('renders Chessalys header, import modal, sample games, and interactive chessboard', () => {
    render(<App />);
    expect(screen.getByText('Chessalys')).toBeInTheDocument();
    expect(screen.getByText('Load a Chess Game')).toBeInTheDocument();
    expect(screen.getByText('The Opera Game (1858)')).toBeInTheDocument();
    expect(screen.getByText("Kasparov's Immortal (1999)")).toBeInTheDocument();
    expect(screen.getByText('Club-Level Tactical Rollercoaster')).toBeInTheDocument();
  });

  it('does not address opponent blunders in CoachCard when reviewing as White', () => {
    render(
      <CoachCard
        move={MOCK_BLACK_BLUNDER}
        reviewColor="w"
        hasNextMove={true}
        isAnalyzing={false}
        pvPreview={null}
        onStartPvPreview={vi.fn()}
        onStepPvPreview={vi.fn()}
        onExitPvPreview={vi.fn()}
        onRetrySingleMove={vi.fn()}
        onNextMove={vi.fn()}
      />
    );
    expect(screen.getByText(/Opponent played/i)).toBeInTheDocument();
    expect(screen.queryByText(/Blunder/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Retry Move/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Show Best Line/i)).not.toBeInTheDocument();
  });

  it('shows full Coach blunder review when reviewing as Black', () => {
    render(
      <CoachCard
        move={MOCK_BLACK_BLUNDER}
        reviewColor="b"
        hasNextMove={true}
        isAnalyzing={false}
        pvPreview={null}
        onStartPvPreview={vi.fn()}
        onStepPvPreview={vi.fn()}
        onExitPvPreview={vi.fn()}
        onRetrySingleMove={vi.fn()}
        onNextMove={vi.fn()}
      />
    );
    expect(screen.getByText('Qe7 is a Blunder')).toBeInTheDocument();
    expect(screen.getByText('Show Best Line')).toBeInTheDocument();
    expect(screen.getByText('Retry Move')).toBeInTheDocument();
  });
});
