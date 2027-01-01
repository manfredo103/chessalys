import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchChessComGames,
  normalizeChessComGames,
  parseLichessNdjson,
} from '../gameImporters';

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

  it('probes current UTC month on rollover, uses cache: no-cache, and filters variants before limit', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/games/archives')) {
        expect(init?.cache).toBe('no-cache');
        return new Response(
          JSON.stringify({
            archives: ['https://api.chess.com/pub/player/alice/games/2026/12'],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/games/2027/01')) {
        expect(init?.cache).toBe('no-cache');
        // 3 non-standard chess960 games + 1 brand-new standard game
        return new Response(
          JSON.stringify({
            games: [
              { url: 'v1', pgn: '1. e4 e5', rules: 'chess960', end_time: 1800000010, white: { username: 'Alice', result: 'win' }, black: { username: 'Bob' } },
              { url: 'v2', pgn: '1. e4 e5', rules: 'chess960', end_time: 1800000020, white: { username: 'Alice', result: 'win' }, black: { username: 'Bob' } },
              { url: 'g-new', pgn: '1. e4 e5 1-0', rules: 'chess', end_time: 1800000030, white: { username: 'Alice', result: 'win' }, black: { username: 'Bob' } },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/games/2026/12')) {
        return new Response(
          JSON.stringify({
            games: [
              { url: 'g-old', pgn: '1. d4 d5 1-0', rules: 'chess', end_time: 1799000000, white: { username: 'Alice', result: 'win' }, black: { username: 'Bob' } },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const games = await fetchChessComGames('Alice', 2, new Date('2027-01-01T12:00:00Z'));
    expect(games.map((g) => g.id)).toEqual(['g-new', 'g-old']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('surfaces a 429 rate limit on the latest month instead of silently returning stale older games', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/games/archives')) {
        return new Response(
          JSON.stringify({
            archives: [
              'https://api.chess.com/pub/player/alice/games/2026/12',
              'https://api.chess.com/pub/player/alice/games/2027/01',
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/games/2027/01')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      return new Response(JSON.stringify({ games: [] }), { status: 200 });
    });

    await expect(
      fetchChessComGames('Alice', 10, new Date('2027-01-01T12:00:00Z'))
    ).rejects.toThrow(/rate limit/i);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
