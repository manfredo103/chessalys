import type { ImportedGameSummary, PieceColor } from '../types/analysis';

interface ChessComPlayer {
  username: string;
  rating?: number;
  result?: string;
}

interface ChessComRawGame {
  url?: string;
  pgn?: string;
  time_class?: string;
  rules?: string;
  end_time?: number;
  white: ChessComPlayer;
  black: ChessComPlayer;
}

interface LichessRawGame {
  id: string;
  perf?: string;
  speed?: string;
  winner?: 'white' | 'black';
  createdAt?: number;
  pgn?: string;
  opening?: { eco?: string; name?: string };
  players: {
    white?: { user?: { name?: string }; rating?: number };
    black?: { user?: { name?: string }; rating?: number };
  };
}

function formatIsoDate(ms?: number): string {
  return ms ? new Date(ms).toISOString().slice(0, 10) : '—';
}

function resolvePlayerOutcome(
  whiteName: string,
  blackName: string,
  result: string,
  username: string
): { playerColor?: PieceColor; playerOutcome?: 'win' | 'loss' | 'draw' } {
  const lower = username.trim().toLowerCase();
  const playerColor: PieceColor | undefined =
    whiteName.toLowerCase() === lower
      ? 'w'
      : blackName.toLowerCase() === lower
      ? 'b'
      : undefined;

  if (!playerColor) return {};
  if (result === '1/2-1/2') return { playerColor, playerOutcome: 'draw' };
  const won =
    (result === '1-0' && playerColor === 'w') ||
    (result === '0-1' && playerColor === 'b');
  return { playerColor, playerOutcome: won ? 'win' : 'loss' };
}

function extractOpeningFromPgn(pgn: string): string | undefined {
  const ecoUrl = pgn.match(/\[ECOUrl\s+"https:\/\/www\.chess\.com\/openings\/([^"]+)"\]/);
  if (ecoUrl) {
    return ecoUrl[1].replace(/-/g, ' ').replace(/\.\.\..*$/, '').trim();
  }
  return pgn.match(/\[Opening\s+"([^"]+)"\]/)?.[1];
}

export function normalizeChessComGames(
  games: ChessComRawGame[],
  username: string,
  limit = 25
): ImportedGameSummary[] {
  return games
    .filter((g) => g.pgn && (!g.rules || g.rules === 'chess'))
    .sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0))
    .slice(0, limit)
    .map((g, idx) => {
      const white = g.white.username || 'White';
      const black = g.black.username || 'Black';
      const result =
        g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : '1/2-1/2';
      return {
        id: g.url || `chesscom-${g.end_time ?? idx}`,
        platform: 'chesscom',
        url: g.url,
        pgn: g.pgn!,
        white,
        black,
        whiteElo: g.white.rating,
        blackElo: g.black.rating,
        result,
        ...resolvePlayerOutcome(white, black, result, username),
        timeClass: g.time_class || 'standard',
        date: formatIsoDate(g.end_time ? g.end_time * 1000 : undefined),
        opening: extractOpeningFromPgn(g.pgn!),
      };
    });
}

export function parseLichessNdjson(
  ndjson: string,
  username: string,
  limit = 25
): ImportedGameSummary[] {
  const results: ImportedGameSummary[] = [];
  for (const line of ndjson.split(/\r?\n/)) {
    if (results.length >= limit) break;
    const trimmed = line.trim();
    if (!trimmed) continue;
    let raw: LichessRawGame;
    try {
      raw = JSON.parse(trimmed) as LichessRawGame;
    } catch {
      continue;
    }
    if (!raw.pgn) continue;

    const white = raw.players?.white?.user?.name || 'Anonymous';
    const black = raw.players?.black?.user?.name || 'Anonymous';
    const result =
      raw.winner === 'white' ? '1-0' : raw.winner === 'black' ? '0-1' : '1/2-1/2';

    results.push({
      id: raw.id,
      platform: 'lichess',
      url: `https://lichess.org/${raw.id}`,
      pgn: raw.pgn,
      white,
      black,
      whiteElo: raw.players?.white?.rating,
      blackElo: raw.players?.black?.rating,
      result,
      ...resolvePlayerOutcome(white, black, result, username),
      timeClass: raw.speed || raw.perf || 'standard',
      date: formatIsoDate(raw.createdAt),
      opening: raw.opening?.name,
    });
  }

  return results;
}

/**
 * Uses the Vite dev-server proxy only during local development; in static
 * production builds (e.g. GitHub Pages) calls the public API directly to avoid
 * guaranteed 404 round-trips.
 */
async function fetchApi(
  proxyUrl: string,
  directUrl: string,
  init?: RequestInit
): Promise<Response> {
  if (!import.meta.env.DEV) {
    return fetch(directUrl, init);
  }
  try {
    const res = await fetch(proxyUrl, init);
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 && contentType.includes('text/html')) {
      return fetch(directUrl, init);
    }
    return res;
  } catch {
    return fetch(directUrl, init);
  }
}

function currentUtcArchiveUrl(cleanUser: string, now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/${year}/${month}`;
}

export async function fetchChessComGames(
  username: string,
  limit = 25,
  now = new Date()
): Promise<ImportedGameSummary[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) throw new Error('Please enter a Chess.com username.');

  const archivesRes = await fetchApi(
    `/api/chesscom/player/${encodeURIComponent(cleanUser)}/games/archives`,
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`,
    { cache: 'no-cache' }
  );

  if (archivesRes.status === 404) {
    throw new Error(`Chess.com player "${username}" was not found.`);
  }
  if (archivesRes.status === 429) {
    throw new Error('Chess.com rate limit reached. Please try again in a moment.');
  }
  if (!archivesRes.ok) {
    throw new Error(`Chess.com API error (${archivesRes.status}).`);
  }

  const data = (await archivesRes.json()) as { archives?: string[] };
  const archives = data.archives ?? [];

  // Always probe the current UTC month first in case /games/archives CDN lags on a month rollover
  const currentMonthUrl = currentUtcArchiveUrl(cleanUser, now);
  const recentListed = archives.slice(-3).reverse();
  const targets: { url: string; isProbedCurrent: boolean; revalidate: boolean }[] = [];

  if (!recentListed.includes(currentMonthUrl)) {
    targets.push({ url: currentMonthUrl, isProbedCurrent: true, revalidate: true });
  }
  recentListed.forEach((url, idx) => {
    targets.push({
      url,
      isProbedCurrent: false,
      revalidate: idx === 0 || url === currentMonthUrl,
    });
  });

  if (targets.length === 0) {
    throw new Error(`No public games found for Chess.com player "${username}".`);
  }

  const collected: ChessComRawGame[] = [];
  for (const target of targets) {
    const relativePath = target.url.replace(/^https:\/\/api\.chess\.com\/pub/, '');
    const monthRes = await fetchApi(`/api/chesscom${relativePath}`, target.url, {
      cache: target.revalidate ? 'no-cache' : 'default',
    });

    if (monthRes.status === 429) {
      throw new Error('Chess.com rate limit reached. Please try again in a moment.');
    }
    if (monthRes.status === 404 && target.isProbedCurrent) {
      // No games played yet in the brand-new UTC month
      continue;
    }
    if (!monthRes.ok) {
      if (target.revalidate) {
        throw new Error(`Chess.com API error (${monthRes.status}) while loading recent games.`);
      }
      continue;
    }

    const monthData = (await monthRes.json()) as { games?: ChessComRawGame[] };
    if (Array.isArray(monthData.games)) {
      const standardGames = monthData.games.filter(
        (g) => Boolean(g.pgn) && (!g.rules || g.rules === 'chess')
      );
      collected.push(...standardGames);
    }
    if (collected.length >= limit) break;
  }

  const normalized = normalizeChessComGames(collected, cleanUser, limit);
  if (normalized.length === 0) {
    throw new Error(`No standard chess games with PGN found for "${username}".`);
  }
  return normalized;
}

export async function fetchLichessGames(
  username: string,
  limit = 25
): Promise<ImportedGameSummary[]> {
  const cleanUser = username.trim();
  if (!cleanUser) throw new Error('Please enter a Lichess username.');

  const query = `max=${limit}&pgnInJson=true&opening=true&clocks=false&evals=false`;
  const headers = { Accept: 'application/x-ndjson' };

  const res = await fetchApi(
    `/api/lichess/games/user/${encodeURIComponent(cleanUser)}?${query}`,
    `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?${query}`,
    { headers, cache: 'no-cache' }
  );

  if (res.status === 404) {
    throw new Error(`Lichess player "${username}" was not found.`);
  }
  if (res.status === 429) {
    throw new Error('Lichess rate limit reached. Please wait a moment and try again.');
  }
  if (!res.ok) {
    throw new Error(`Lichess API error (${res.status}).`);
  }

  const games = parseLichessNdjson(await res.text(), cleanUser, limit);
  if (games.length === 0) {
    throw new Error(`No recent public games found for Lichess player "${username}".`);
  }
  return games;
}
