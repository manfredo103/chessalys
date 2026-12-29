import { describe, expect, it } from 'vitest';
import { normalizeChessComGames, parseLichessNdjson } from '../gameImporters';

describe('gameImporters', () => {
  it('normalizes Chess.com monthly archive games sorted newest-first with outcomes', () => {
    const normalized = normalizeChessComGames(
      [
        {
          url: 'https://www.chess.com/game/live/1',
          pgn: '[ECOUrl "https://www.chess.com/openings/Italian-Game"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 1-0',
          time_class: 'rapid',
          rules: 'chess',
          end_time: 1700000100,
          white: { username: 'Hikaru', rating: 3200, result: 'win' },
          black: { username: 'Opponent1', rating: 3000, result: 'resigned' },
        },
        {
          url: 'https://www.chess.com/game/live/2',
          pgn: '1. d4 d5 0-1',
          time_class: 'blitz',
          rules: 'chess',
          end_time: 1700000500,
          white: { username: 'Opponent2', rating: 2950, result: 'checkmated' },
          black: { username: 'Hikaru', rating: 3205, result: 'win' },
        },
        {
          url: 'https://www.chess.com/game/live/3',
          pgn: '1. e4 e5',
          time_class: 'blitz',
          rules: 'chess960', // should be filtered out
          end_time: 1700000900,
          white: { username: 'Hikaru', result: 'win' },
          black: { username: 'Opponent3', result: 'resigned' },
        },
      ],
      'hikaru'
    );

    expect(normalized).toHaveLength(2);
    expect(normalized[0].id).toBe('https://www.chess.com/game/live/2');
    expect(normalized[0].playerOutcome).toBe('win');
    expect(normalized[0].playerColor).toBe('b');
    expect(normalized[1].opening).toBe('Italian Game');
    expect(normalized[1].result).toBe('1-0');
  });

  it('parses Lichess NDJSON game stream cleanly', () => {
    const ndjson = [
      JSON.stringify({
        id: 'abc12345',
        speed: 'rapid',
        winner: 'black',
        createdAt: 1710000000000,
        pgn: '1. e4 c5 2. Nf3 d6 0-1',
        opening: { eco: 'B50', name: 'Sicilian Defense' },
        players: {
          white: { user: { name: 'DrNykterstein' }, rating: 3100 },
          black: { user: { name: 'Rival' }, rating: 3050 },
        },
      }),
      'invalid-json-line-ignored',
    ].join('\n');

    const games = parseLichessNdjson(ndjson, 'DrNykterstein');
    expect(games).toHaveLength(1);
    expect(games[0].platform).toBe('lichess');
    expect(games[0].result).toBe('0-1');
    expect(games[0].playerOutcome).toBe('loss');
    expect(games[0].opening).toBe('Sicilian Defense');
  });
});
