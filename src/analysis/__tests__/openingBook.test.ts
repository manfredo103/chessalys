import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseSingleGame } from '../../utils/pgn';
import {
  annotateGameOpenings,
  createOpeningBookIndex,
  loadOpeningBook,
} from '../openingBook';

describe('openingBook', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('marks consecutive book moves and stops marking Book once the game leaves theory', () => {
    // 1. e4 e5 2. a3 (out of book) 2... Nc6 3. Nf3 (transposes back into a book core position)
    const game = parseSingleGame('1. e4 e5 2. a3 Nc6 3. Nf3');
    const book = createOpeningBookIndex({
      byEpd: {
        [game.moves[0].epdAfter]: { eco: 'B00', name: "King's Pawn" },
        [game.moves[1].epdAfter]: { eco: 'C20', name: "King's Pawn Game" },
        // Deliberately include ply 5 in book to confirm re-entry does NOT re-enable isBookCandidate
        [game.moves[4].epdAfter]: { eco: 'C40', name: 'Weird Transposition' },
      },
      bookCoreKeys: [],
    });

    const ann = annotateGameOpenings(game.moves, book);
    expect(ann.plyMatches[0].isBookCandidate).toBe(true);
    expect(ann.plyMatches[1].isBookCandidate).toBe(true);
    expect(ann.plyMatches[2].isBookCandidate).toBe(false); // 2. a3 left book
    expect(ann.plyMatches[4].isBookCandidate).toBe(false); // stays out of book after leaving
    expect(ann.lastBookPly).toBe(2);
  });

  it('retries fetching eco-book.json after a transient network failure instead of caching fallback forever', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            byEpd: {
              'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq': {
                eco: 'B00',
                name: 'Fetched Book Entry',
              },
            },
            bookCoreKeys: [],
          }),
          { status: 200 }
        )
      );

    const fallbackBook = await loadOpeningBook();
    expect(fallbackBook.byEpd.get('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq')?.name).toBe(
      "King's Pawn Game"
    );

    const retriedBook = await loadOpeningBook();
    expect(retriedBook.byEpd.get('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq')?.name).toBe(
      'Fetched Book Entry'
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
