import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from '../../App';
import { CoachCard } from '../review/CoachCard';
import { GameReportPanel } from '../review/GameReportPanel';
import { MoveList } from '../review/MoveList';
import { parseSingleGame } from '../../utils/pgn';
import type { AnalyzedMove, GameAnalysisResult } from '../../types/analysis';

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

  it('disables clicking opponent blunder counts in GameReportPanel', () => {
    const emptyCounts = {
      brilliant: 0, great: 0, best: 1, excellent: 0, good: 0, book: 0,
      inaccuracy: 0, mistake: 0, miss: 0, blunder: 0,
    };
    const emptyPhases = {
      opening: { accuracy: 90, grade: 'best' as const, moves: 1 },
      middlegame: { accuracy: null, grade: null, moves: 0 },
      endgame: { accuracy: null, grade: null, moves: 0 },
    };
    const mockAnalysis: GameAnalysisResult = {
      id: 'g-1',
      pgn: '1. e4 e5',
      headers: {},
      initialFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      result: '1-0',
      opening: null,
      moves: [MOCK_BLACK_BLUNDER],
      white: { name: 'White', accuracy: 92, estimatedRating: 2100, acpl: 15, counts: { ...emptyCounts }, phases: emptyPhases },
      black: { name: 'Black', accuracy: 45, estimatedRating: 700, acpl: 140, counts: { ...emptyCounts, blunder: 1 }, phases: emptyPhases },
      depth: 15,
      analyzedAt: Date.now(),
    };

    const onJump = vi.fn();
    render(
      <GameReportPanel
        analysis={mockAnalysis}
        reviewColor="w"
        onJumpToPly={onJump}
        onStartRetryDrill={vi.fn()}
      />
    );

    const blunderRow = screen.getByText('Blunder').closest('div')!.parentElement!;
    const buttons = blunderRow.querySelectorAll('button');
    // Black's blunder count button (index 1) must be disabled when reviewing as White
    expect(buttons[1]).toBeDisabled();
  });

  it('aligns Black-first custom FEN moves in the Black column of MoveList', () => {
    const parsed = parseSingleGame(`[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 15"]

15... e5 16. Nf3`);
    render(
      <MoveList
        parsedMoves={parsed.moves}
        analyzedByPly={new Map()}
        currentPly={0}
        reviewColor="w"
        opening={null}
        onSelectPly={vi.fn()}
      />
    );
    expect(screen.getByText('15.')).toBeInTheDocument();
    expect(screen.getByText('...')).toBeInTheDocument();
    expect(screen.getByText('e5')).toBeInTheDocument();
    expect(screen.getByText('16.')).toBeInTheDocument();
    expect(screen.getByText('Nf3')).toBeInTheDocument();
  });
});
