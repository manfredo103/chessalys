import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  applyExploreMove,
  type ExploreAnchor,
  type ExploreVariationState,
} from '../useExploreVariation';
import { computeBoardDisplay } from '../../utils/boardDisplay';
import { ExploreCard } from '../../components/review/ExploreCard';

const START_ANCHOR: ExploreAnchor = {
  anchorPly: 2,
  baseFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  startMoveNumber: 2,
  startTurn: 'w',
  capturedByWhite: [],
  capturedByBlack: [],
  materialDiff: 0,
  anchorLastMove: { from: 'e7', to: 'e5' },
};

describe('Explore Variation', () => {
  it('applies hypothetical moves, tracks captures/move numbers, rejects illegal moves, and branches cleanly when stepped back', () => {
    // 2. d4
    const s1 = applyExploreMove(START_ANCHOR, [], 0, 'd2', 'd4');
    expect(s1).not.toBeNull();
    expect(s1!.played.san).toBe('d4');
    expect(s1!.played.moveNumber).toBe(2);
    expect(s1!.played.color).toBe('w');

    // 2... exd4 (Black captures White pawn)
    const s2 = applyExploreMove(START_ANCHOR, s1!.moves, s1!.nextStepIndex, 'e5', 'd4');
    expect(s2).not.toBeNull();
    expect(s2!.played.san).toBe('exd4');
    expect(s2!.played.moveNumber).toBe(2);
    expect(s2!.played.capturedByBlack).toEqual(['p']);
    expect(s2!.played.materialDiff).toBe(-1);

    // Illegal move returns null
    expect(applyExploreMove(START_ANCHOR, s2!.moves, s2!.nextStepIndex, 'a1', 'a8')).toBeNull();

    // Step back to after 2. d4 (stepIndex = 1) and branch with 2... Nc6
    const branched = applyExploreMove(START_ANCHOR, s2!.moves, 1, 'b8', 'c6');
    expect(branched).not.toBeNull();
    expect(branched!.moves.map((m) => m.san)).toEqual(['d4', 'Nc6']);
    expect(branched!.nextStepIndex).toBe(2);
    expect(branched!.played.capturedByBlack).toEqual([]);
  });

  it('projects live recommendation arrows, eval score, and board interactivity in Explore mode', () => {
    const s1 = applyExploreMove(START_ANCHOR, [], 0, 'f2', 'f4')!;
    const variation: ExploreVariationState = {
      ...START_ANCHOR,
      moves: s1.moves,
      stepIndex: 1,
      isEvaluating: false,
      evalError: null,
      lines: [
        {
          multipv: 1,
          depth: 14,
          score: { type: 'cp', value: -55 },
          uciMoves: ['e5f4', 'g1f3'],
          sanMoves: ['exf4', 'Nf3'],
        },
        {
          multipv: 2,
          depth: 14,
          score: { type: 'cp', value: -10 },
          uciMoves: ['d7d5', 'e4d5'],
          sanMoves: ['d5', 'exd5'],
        },
      ],
    };

    const display = computeBoardDisplay({
      activeTab: 'review',
      parsedGame: null,
      currentPly: 2,
      activeMoves: [],
      analyzedByPly: new Map(),
      reviewColor: 'w',
      showBestArrow: true,
      showBadges: true,
      canExplore: true,
      exploreVariation: variation,
      pvPreview: null,
      retryDrill: null,
      activeRetryMove: null,
      retryBoardFen: null,
      retryLastMove: null,
    });

    expect(display.fen).toBe(s1.played.fenAfter);
    expect(display.interactive).toBe(true);
    expect(display.evalScore).toEqual({ type: 'cp', value: -55 });
    expect(display.arrows).toHaveLength(2);
    // Top move arrow is emerald green on top of secondary sky-blue arrow
    expect(display.arrows[1]).toMatchObject({ from: 'e5', to: 'f4', color: '#81b64c' });
    expect(display.arrows[0]).toMatchObject({ from: 'd7', to: 'd5', color: '#38bdf8' });
  });

  it('renders ExploreCard recommendations and lets users click a suggested move to play it', () => {
    const s1 = applyExploreMove(START_ANCHOR, [], 0, 'f2', 'f4')!;
    const variation: ExploreVariationState = {
      ...START_ANCHOR,
      moves: s1.moves,
      stepIndex: 1,
      isEvaluating: false,
      evalError: null,
      lines: [
        {
          multipv: 1,
          depth: 14,
          score: { type: 'cp', value: -60 },
          uciMoves: ['e5f4', 'g1f3', 'g7g5'],
          sanMoves: ['exf4', 'Nf3', 'g5'],
        },
      ],
    };

    const onPlayRecommended = vi.fn();
    const onStepTo = vi.fn();
    const onExit = vi.fn();

    render(
      <ExploreCard
        variation={variation}
        currentFen={s1.played.fenAfter}
        onStepTo={onStepTo}
        onPlayRecommended={onPlayRecommended}
        onExit={onExit}
      />
    );

    expect(screen.getByText('Exploring Variation')).toBeInTheDocument();
    expect(screen.getByText('Recommended for Black')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('Play exf4'));
    expect(onPlayRecommended).toHaveBeenCalledWith('e5f4');

    fireEvent.click(screen.getByText('Return'));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});
