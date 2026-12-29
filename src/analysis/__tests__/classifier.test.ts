import { describe, expect, it } from 'vitest';
import { parseSingleGame } from '../../utils/pgn';
import { classifyMove, detectPieceSacrifice } from '../classifier';
import type { EngineScore, PvLine } from '../../types/analysis';

function makePv(multipv: number, uci: string, score: EngineScore, san = uci): PvLine {
  return {
    multipv,
    depth: 15,
    score,
    uciMoves: [uci],
    sanMoves: [san],
  };
}

describe('classifier', () => {
  it('classifies opening book moves as book when in book and not a blunder', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5');
    const move = game.moves[4]; // 3. Bc4
    const res = classifyMove({
      move,
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: 20 },
      topLinesBefore: [makePv(1, 'f1b5', { type: 'cp', value: 30 }, 'Bb5')],
      bestReplyLines: [],
      isBookCandidate: true,
    });
    expect(res.classification).toBe('book');
    expect(res.isBook).toBe(true);
  });

  it('classifies Morphy 10. Nxb5 knight sacrifice as Brilliant (!!) and NOT simple trades', () => {
    const opera = parseSingleGame(
      '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5'
    );
    const nxb5 = opera.moves[18]; // 10. Nxb5 (captures pawn=1, leaves knight=3 capturable by cxb5)
    expect(nxb5.san).toBe('Nxb5');
    expect(detectPieceSacrifice(nxb5, opera.moves[17])).toBe(true);

    const brilliantRes = classifyMove({
      move: nxb5,
      evalBefore: { type: 'cp', value: 320 },
      evalAfter: { type: 'cp', value: 340 },
      topLinesBefore: [
        makePv(1, 'c3b5', { type: 'cp', value: 340 }, 'Nxb5'),
        makePv(2, 'c4e2', { type: 'cp', value: 120 }, 'Be2'),
      ],
      bestReplyLines: [makePv(1, 'c6b5', { type: 'cp', value: 340 }, 'cxb5')],
      isBookCandidate: false,
      previousMove: opera.moves[17],
    });
    expect(brilliantRes.classification).toBe('brilliant');
    expect(brilliantRes.isSacrifice).toBe(true);

    // Simple recapture 5. Qxf3 should NOT be detected as a sacrifice
    const qxf3 = opera.moves[8];
    expect(qxf3.san).toBe('Qxf3');
    expect(detectPieceSacrifice(qxf3, opera.moves[7])).toBe(false);

    // Equal minor-piece trade 4... Bxf3 (bishop takes knight) should NOT be a sacrifice
    const bxf3 = opera.moves[7];
    expect(bxf3.san).toBe('Bxf3');
    expect(detectPieceSacrifice(bxf3, opera.moves[6])).toBe(false);

    // Already-trapped undefended rook on a1 ignored by a quiet knight move Nf3 is NOT a new sacrifice
    const trappedRookGame = parseSingleGame(`[SetUp "1"]
[FEN "6k1/5pbp/8/8/8/8/5PPP/R5NK w - - 0 1"]

1. Nf3 Bxa1`);
    expect(detectPieceSacrifice(trappedRookGame.moves[0])).toBe(false);
  });

  it('classifies Morphy 16. Qb8+!! unique mating queen sacrifice as Brilliant and 17. Rd8# checkmate as Best', () => {
    const fullOpera = parseSingleGame(
      '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#'
    );
    const qb8 = fullOpera.moves[30]; // 16. Qb8+
    const rd8 = fullOpera.moves[32]; // 17. Rd8#
    expect(qb8.san).toBe('Qb8+');
    expect(rd8.san).toBe('Rd8#');

    const qb8Res = classifyMove({
      move: qb8,
      evalBefore: { type: 'mate', value: 2 },
      evalAfter: { type: 'mate', value: 1 },
      topLinesBefore: [
        makePv(1, 'b3b8', { type: 'mate', value: 2 }, 'Qb8+'),
        makePv(2, 'd1d7', { type: 'cp', value: 450 }, 'Rxd7'),
      ],
      bestReplyLines: [makePv(1, 'd7b8', { type: 'mate', value: 1 }, 'Nxb8')],
      isBookCandidate: false,
      previousMove: fullOpera.moves[29],
    });
    expect(qb8Res.classification).toBe('brilliant');

    const rd8Res = classifyMove({
      move: rd8,
      evalBefore: { type: 'mate', value: 1 },
      evalAfter: { type: 'mate', value: 1 },
      topLinesBefore: [
        makePv(1, 'd1d8', { type: 'mate', value: 1 }, 'Rd8#'),
        makePv(2, 'd1d2', { type: 'cp', value: -500 }, 'Rd2'),
      ],
      bestReplyLines: [],
      isBookCandidate: false,
      previousMove: fullOpera.moves[31],
    });
    expect(rd8Res.classification).toBe('best');
  });

  it('classifies a unique saving/winning move with >=15% MultiPV gap as Great (!)', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5');
    const move = game.moves[7]; // 4... d5 (only good defense against Nxf7)
    const res = classifyMove({
      move,
      evalBefore: { type: 'cp', value: 20 },
      evalAfter: { type: 'cp', value: 15 },
      topLinesBefore: [
        makePv(1, 'd7d5', { type: 'cp', value: 15 }, 'd5'),
        makePv(2, 'f8c5', { type: 'cp', value: 350 }, 'Bc5'), // huge drop for Black
      ],
      bestReplyLines: [],
      isBookCandidate: false,
      previousMove: game.moves[6],
    });
    expect(res.classification).toBe('great');
    expect(res.isOnlyMove).toBe(true);
  });

  it('distinguishes Best, Excellent, Good, Inaccuracy, Mistake, and Blunder along Expected Points thresholds', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6');
    const move = game.moves[4]; // 3. Bc4

    const run = (cpBefore: number, cpAfter: number, bestUci = 'f1b5') =>
      classifyMove({
        move,
        evalBefore: { type: 'cp', value: cpBefore },
        evalAfter: { type: 'cp', value: cpAfter },
        topLinesBefore: [
          makePv(1, bestUci, { type: 'cp', value: cpBefore }),
          makePv(2, 'd2d4', { type: 'cp', value: cpBefore - 15 }),
        ],
        bestReplyLines: [],
        isBookCandidate: false,
      }).classification;

    expect(run(30, 30, 'f1c4')).toBe('best');
    expect(run(30, 15, 'f1b5')).toBe('excellent'); // ~1.4% EP loss
    expect(run(30, -15, 'f1b5')).toBe('good'); // ~4.1% EP loss
    expect(run(30, -60, 'f1b5')).toBe('inaccuracy'); // ~8.2% EP loss
    expect(run(30, -140, 'f1b5')).toBe('mistake'); // ~15.4% EP loss
    expect(run(30, -350, 'f1b5')).toBe('blunder'); // ~31% EP loss
  });

  it('classifies squandered winning chance without becoming lost as Miss (×)', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6');
    const move = game.moves[4]; // 3. Bc4

    // White was completely winning (+350 cp ~ 78.4% win), played passive move dropping to 0.0 (50% win)
    const missWin = classifyMove({
      move,
      evalBefore: { type: 'cp', value: 350 },
      evalAfter: { type: 'cp', value: 10 },
      topLinesBefore: [makePv(1, 'f3g5', { type: 'cp', value: 350 }, 'Ng5')],
      bestReplyLines: [],
      isBookCandidate: false,
      previousMoveClassification: 'blunder',
    });
    expect(missWin.classification).toBe('miss');

    // Missed forced mate while staying equal -> Miss
    const missMate = classifyMove({
      move,
      evalBefore: { type: 'mate', value: 2 },
      evalAfter: { type: 'cp', value: 40 },
      topLinesBefore: [makePv(1, 'c4f7', { type: 'mate', value: 2 }, 'Bxf7+')],
      bestReplyLines: [],
      isBookCandidate: false,
    });
    expect(missMate.classification).toBe('miss');
    expect(missMate.tacticalTags).toContain('missed_mate');

    // Turning winning (+350) into losing (-300, winProbAfter < 38) -> Blunder, NOT Miss
    const blunderInstead = classifyMove({
      move,
      evalBefore: { type: 'cp', value: 350 },
      evalAfter: { type: 'cp', value: -300 },
      topLinesBefore: [makePv(1, 'f3g5', { type: 'cp', value: 350 }, 'Ng5')],
      bestReplyLines: [],
      isBookCandidate: false,
    });
    expect(blunderInstead.classification).toBe('blunder');
  });

  it('classifies walking into forced checkmate as Blunder', () => {
    const game = parseSingleGame('1. f3 e5 2. g4 Qh4#');
    const g4 = game.moves[2];
    const res = classifyMove({
      move: g4,
      evalBefore: { type: 'cp', value: -60 },
      evalAfter: { type: 'mate', value: -1 },
      topLinesBefore: [makePv(1, 'e2e4', { type: 'cp', value: -60 }, 'e4')],
      bestReplyLines: [makePv(1, 'd8h4', { type: 'mate', value: -1 }, 'Qh4#')],
      isBookCandidate: false,
    });
    expect(res.classification).toBe('blunder');
    expect(res.tacticalTags).toContain('allowed_mate');
  });
});
