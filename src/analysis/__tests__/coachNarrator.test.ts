import { describe, expect, it } from 'vitest';
import { parseSingleGame } from '../../utils/pgn';
import { generateCoachNarrative } from '../coachNarrator';

describe('coachNarrator', () => {
  it('explains book moves with opening ECO name', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Bc4');
    const out = generateCoachNarrative({
      move: game.moves[4],
      classification: 'book',
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: 25 },
      topLinesBefore: [],
      bestReplyLines: [],
      opening: { eco: 'C50', name: 'Italian Game' },
      tacticalTags: ['book'],
    });
    expect(out.coachTitle).toContain('Book');
    expect(out.coachComment).toContain('C50 Italian Game');
  });

  it('explains walking into forced checkmate on blunders', () => {
    const game = parseSingleGame('1. f3 e5 2. g4 Qh4#');
    const out = generateCoachNarrative({
      move: game.moves[2],
      classification: 'blunder',
      evalBefore: { type: 'cp', value: -50 },
      evalAfter: { type: 'mate', value: -1 },
      topLinesBefore: [
        { multipv: 1, depth: 15, score: { type: 'cp', value: -50 }, uciMoves: ['e2e4'], sanMoves: ['e4'] },
      ],
      bestReplyLines: [
        { multipv: 1, depth: 15, score: { type: 'mate', value: -1 }, uciMoves: ['d8h4'], sanMoves: ['Qh4#'] },
      ],
      tacticalTags: ['allowed_mate'],
    });
    expect(out.coachTitle).toContain('Blunder');
    expect(out.coachComment).toContain('forced checkmate in 1');
    expect(out.coachComment).toContain('Qh4#');
  });

  it('explains missed forced checkmate on Miss', () => {
    const game = parseSingleGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Nc3');
    const out = generateCoachNarrative({
      move: game.moves[6], // 4. Nc3 instead of 4. Qxf7#
      classification: 'miss',
      evalBefore: { type: 'mate', value: 1 },
      evalAfter: { type: 'cp', value: 20 },
      topLinesBefore: [
        { multipv: 1, depth: 15, score: { type: 'mate', value: 1 }, uciMoves: ['h5f7'], sanMoves: ['Qxf7#'] },
      ],
      bestReplyLines: [],
      tacticalTags: ['missed_mate'],
    });
    expect(out.coachTitle).toContain('Miss');
    expect(out.coachComment).toContain('Qxf7#');
  });

  it('detects hanging piece blunder commentary when opponent PV wins the hanging piece', () => {
    const game = parseSingleGame('1. e4 e5 2. Nf3 Nc6 3. Nxe5');
    // 3. Nxe5 hangs the knight to Nxe5
    const out = generateCoachNarrative({
      move: game.moves[4],
      classification: 'blunder',
      evalBefore: { type: 'cp', value: 25 },
      evalAfter: { type: 'cp', value: -340 },
      topLinesBefore: [
        { multipv: 1, depth: 15, score: { type: 'cp', value: 25 }, uciMoves: ['f1b5'], sanMoves: ['Bb5'] },
      ],
      bestReplyLines: [
        { multipv: 1, depth: 15, score: { type: 'cp', value: -340 }, uciMoves: ['c6e5'], sanMoves: ['Nxe5'] },
      ],
      tacticalTags: [],
    });
    expect(out.coachComment).toContain('knight on e5');
    expect(out.coachComment).toContain('Bb5');
    expect(out.extraTags).toContain('hanging_piece');
  });
});
