import { describe, expect, it } from 'vitest';
import { parseSingleGame, splitMultiGamePgn, uciLineToSan } from '../pgn';
import { SAMPLE_GAMES } from '../../data/sampleGames';
import { parseUciInfoLine } from '../../engine/stockfishClient';

describe('pgn utilities & sample games', () => {
  it('parses all built-in sample games cleanly without illegal moves', () => {
    for (const sample of SAMPLE_GAMES) {
      const parsed = parseSingleGame(sample.pgn);
      expect(parsed.moves.length).toBeGreaterThan(15);
      expect(parsed.whiteName).not.toBe('');
      expect(parsed.blackName).not.toBe('');
    }
  });

  it('handles Chess.com clock annotations, comments, and variations', () => {
    const pgn = `[Event "Live Chess"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1520"]
[BlackElo "1490"]
[Result "1-0"]

1. e4 {[%clk 0:09:59.9]} 1... e5 {[%clk 0:09:58.1]} 2. Nf3 (2. d4 exd4) Nc6 3. Bb5 a6 1-0`;

    const parsed = parseSingleGame(pgn);
    expect(parsed.whiteName).toBe('Alice');
    expect(parsed.whiteElo).toBe(1520);
    expect(parsed.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
  });

  it('strips semicolon rest-of-line comments without deleting subsequent moves', () => {
    const pgn = `1. e4 e5 ; King's pawn opening
2. Nf3 Nc6 ; Develop knights
3. Bc4 Bc5`;
    const parsed = parseSingleGame(pgn);
    expect(parsed.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
  });

  it('preserves starting move number on custom Black-to-move FEN games', () => {
    const pgn = `[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 15"]

15... e5 16. Nf3 Nc6`;
    const parsed = parseSingleGame(pgn);
    expect(parsed.moves.map((m) => ({ moveNumber: m.moveNumber, color: m.color, san: m.san }))).toEqual([
      { moveNumber: 15, color: 'b', san: 'e5' },
      { moveNumber: 16, color: 'w', san: 'Nf3' },
      { moveNumber: 16, color: 'b', san: 'Nc6' },
    ]);
  });

  it('splits multi-game PGN files into individual selectable games', () => {
    const combined = `${SAMPLE_GAMES[0].pgn}\n\n${SAMPLE_GAMES[2].pgn}`;
    const previews = splitMultiGamePgn(combined);
    expect(previews).toHaveLength(2);
    expect(previews[0].white).toBe('Paul Morphy');
    expect(previews[1].white).toBe('ClubPlayer_W');
  });

  it('converts UCI lines to SAN correctly', () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    expect(uciLineToSan(startFen, ['e2e4', 'e7e5', 'g1f3', 'b8c6'])).toEqual([
      'e4',
      'e5',
      'Nf3',
      'Nc6',
    ]);
  });

  it('parses Stockfish UCI info lines and normalizes Black-to-move scores to White perspective', () => {
    const whiteTurn = parseUciInfoLine(
      'info depth 16 seldepth 22 multipv 1 score cp 142 nodes 50000 pv e2e4 e7e5',
      'w'
    );
    expect(whiteTurn?.score).toEqual({ type: 'cp', value: 142 });
    expect(whiteTurn?.multipv).toBe(1);
    expect(whiteTurn?.uciMoves).toEqual(['e2e4', 'e7e5']);

    // When Black is to move, Stockfish "+200" means Black is ahead -> "-200" from White's POV
    const blackTurn = parseUciInfoLine(
      'info depth 15 multipv 2 score cp 200 pv d7d5 e4d5',
      'b'
    );
    expect(blackTurn?.score).toEqual({ type: 'cp', value: -200 });
    expect(blackTurn?.multipv).toBe(2);

    const blackMate = parseUciInfoLine(
      'info depth 14 multipv 1 score mate 2 pv d8h4',
      'b'
    );
    expect(blackMate?.score).toEqual({ type: 'mate', value: -2 });
  });
});
