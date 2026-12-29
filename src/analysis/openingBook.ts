import type { OpeningInfo, ParsedMove } from '../types/analysis';

export interface OpeningBookPayload {
  source?: string;
  count?: number;
  byEpd: Record<string, OpeningInfo>;
  bookCoreKeys: string[];
}

export interface OpeningBookIndex {
  byEpd: Map<string, OpeningInfo>;
  bookCoreKeys: Set<string>;
}

const FALLBACK_OPENINGS: OpeningBookPayload = {
  byEpd: {
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq': { eco: 'B00', name: "King's Pawn Game" },
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq': { eco: 'C20', name: "King's Pawn Game" },
    'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq': { eco: 'C40', name: "King's Knight Opening" },
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq': { eco: 'C44', name: "King's Pawn Game" },
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq': { eco: 'C50', name: 'Italian Game' },
    'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq': { eco: 'C50', name: 'Italian Game: Giuoco Piano' },
    'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq': { eco: 'C60', name: 'Ruy Lopez' },
    'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq': { eco: 'B20', name: 'Sicilian Defense' },
    'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq': { eco: 'C00', name: 'French Defense' },
    'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq': { eco: 'B10', name: 'Caro-Kann Defense' },
    'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq': { eco: 'A40', name: "Queen's Pawn Game" },
    'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq': { eco: 'D00', name: "Queen's Pawn Game" },
    'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq': { eco: 'D06', name: "Queen's Gambit" },
    'rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq': { eco: 'C41', name: 'Philidor Defense' },
  },
  bookCoreKeys: [],
};

let cachedBookPromise: Promise<OpeningBookIndex> | null = null;

export function createOpeningBookIndex(payload: OpeningBookPayload): OpeningBookIndex {
  const byEpd = new Map<string, OpeningInfo>(Object.entries(payload.byEpd));
  const bookCoreKeys = new Set<string>(payload.bookCoreKeys);
  for (const key of byEpd.keys()) {
    const core = key.split(' ').slice(0, 3).join(' ');
    bookCoreKeys.add(core);
  }
  return { byEpd, bookCoreKeys };
}

export function loadOpeningBook(): Promise<OpeningBookIndex> {
  if (cachedBookPromise) return cachedBookPromise;

  cachedBookPromise = (async () => {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}openings/eco-book.json`);
      if (!res.ok) {
        cachedBookPromise = null;
        return createOpeningBookIndex(FALLBACK_OPENINGS);
      }
      const data = (await res.json()) as OpeningBookPayload;
      return createOpeningBookIndex(data);
    } catch {
      cachedBookPromise = null;
      return createOpeningBookIndex(FALLBACK_OPENINGS);
    }
  })();

  return cachedBookPromise;
}

export interface PlyOpeningMatch {
  isBookCandidate: boolean;
  opening?: OpeningInfo;
}

export interface GameOpeningAnnotation {
  gameOpening: OpeningInfo | null;
  plyMatches: PlyOpeningMatch[];
  lastBookPly: number;
}

const MAX_BOOK_PLY = 24;

/**
 * Walks all plies of a game and annotates opening names & book-move eligibility.
 * Once a game leaves the opening book tree, subsequent moves are not flagged as Book,
 * though a transposition into a named opening within the first 16 plies still updates
 * the recognized game opening name.
 */
export function annotateGameOpenings(
  moves: ParsedMove[],
  book: OpeningBookIndex
): GameOpeningAnnotation {
  let stillInBook = true;
  let lastMatchedOpening: OpeningInfo | undefined;
  let lastBookPly = 0;
  const plyMatches: PlyOpeningMatch[] = [];

  for (const move of moves) {
    const exact = book.byEpd.get(move.epdAfter) ?? book.byEpd.get(move.coreKeyAfter);
    const inTree = Boolean(exact) || book.bookCoreKeys.has(move.coreKeyAfter);

    if (exact && move.ply <= MAX_BOOK_PLY) {
      lastMatchedOpening = exact;
    }

    let isBookCandidate = false;
    if (stillInBook && move.ply <= MAX_BOOK_PLY && inTree) {
      isBookCandidate = true;
      lastBookPly = move.ply;
    } else if (move.ply <= MAX_BOOK_PLY) {
      stillInBook = false;
    }

    plyMatches.push({
      isBookCandidate,
      opening: exact ?? (isBookCandidate ? lastMatchedOpening : undefined),
    });
  }

  return {
    gameOpening: lastMatchedOpening ?? null,
    plyMatches,
    lastBookPly,
  };
}
