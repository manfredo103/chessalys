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
  status?: string;
  winner?: 'white' | 'black';
  createdAt?: number;
  pgn?: string;
  opening?: { eco?: string; name?: string };
  players: {
    white?: { user?: { name?: string }; rating?: number };
    black?: { user?: { name?: string }; rating?: number };
  };
}

function formatDateFromSeconds(sec?: number): string {
  if (!sec) return '—';
  const d = new Date(sec * 1000);
  return d.toISOString().slice(0, 10);
}

function formatDateFromMs(ms?: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return d.toISOString().slice(0, 10);
}

function chessComResultToStandard(whiteRes?: string, blackRes?: string): string {
  if (whiteRes === 'win') return '1-0';
  if (blackRes === 'win') return '0-1';
  return '1/2-1/2';
}

function extractOpeningFromPgn(pgn: string): string | undefined {
  const ecoUrl = pgn.match(/\[ECOUrl\s+"https:\/\/www\.chess\.com\/openings\/([^"]+)"\]/);
  if (ecoUrl) {
    return ecoUrl[1].replace(/-/g, ' ').replace(/\.\.\..*$/, '').trim();
  }
  const opening = pgn.match(/\[Opening\s+"([^"]+)"\]/);
  if (opening) return opening[1];
  return undefined;
}

export function normalizeChessComGames(
  games: ChessComRawGame[],
  username: string,
  limit = 25
): ImportedGameSummary[] {
  const lower = username.trim().toLowerCase();
  return games
    .filter((g) => g.pgn && (!g.rules || g.rules === 'chess'))
    .sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0))
    .slice(0, limit)
    .map((g, idx) => {
      const whiteName = g.white.username || 'White';
      const blackName = g.black.username || 'Black';
      const result = chessComResultToStandard(g.white.result, g.black.result);
      const isWhite = whiteName.toLowerCase() === lower;
      const isBlack = blackName.toLowerCase() === lower;
      const playerColor: PieceColor | undefined = isWhite ? 'w' : isBlack ? 'b' : undefined;

      let playerOutcome: 'win' | 'loss' | 'draw' | undefined;
      if (playerColor) {
        if (result === '1/2-1/2') playerOutcome = 'draw';
        else if ((result === '1-0' && playerColor === 'w') || (result === '0-1' && playerColor === 'b')) {
          playerOutcome = 'win';
        } else {
          playerOutcome = 'loss';
        }
      }

      return {
        id: g.url || `chesscom-${g.end_time ?? idx}`,
        platform: 'chesscom',
        url: g.url,
        pgn: g.pgn!,
        white: whiteName,
        black: blackName,
        whiteElo: g.white.rating,
        blackElo: g.black.rating,
        result,
        playerOutcome,
        playerColor,
        timeClass: g.time_class || 'standard',
        date: formatDateFromSeconds(g.end_time),
        opening: extractOpeningFromPgn(g.pgn!),
      };
    });
}

export function parseLichessNdjson(
  ndjson: string,
  username: string,
  limit = 25
): ImportedGameSummary[] {
  const lower = username.trim().toLowerCase();
  const lines = ndjson
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ImportedGameSummary[] = [];
  for (const line of lines) {
    if (results.length >= limit) break;
    let raw: LichessRawGame;
    try {
      raw = JSON.parse(line) as LichessRawGame;
    } catch {
      continue;
    }
    if (!raw.pgn) continue;

    const whiteName = raw.players?.white?.user?.name || 'Anonymous';
    const blackName = raw.players?.black?.user?.name || 'Anonymous';
    const result =
      raw.winner === 'white' ? '1-0' : raw.winner === 'black' ? '0-1' : '1/2-1/2';

    const isWhite = whiteName.toLowerCase() === lower;
    const isBlack = blackName.toLowerCase() === lower;
    const playerColor: PieceColor | undefined = isWhite ? 'w' : isBlack ? 'b' : undefined;

    let playerOutcome: 'win' | 'loss' | 'draw' | undefined;
    if (playerColor) {
      if (result === '1/2-1/2') playerOutcome = 'draw';
      else if ((result === '1-0' && playerColor === 'w') || (result === '0-1' && playerColor === 'b')) {
        playerOutcome = 'win';
      } else {
        playerOutcome = 'loss';
      }
    }

    results.push({
      id: raw.id,
      platform: 'lichess',
      url: `https://lichess.org/${raw.id}`,
      pgn: raw.pgn,
      white: whiteName,
      black: blackName,
      whiteElo: raw.players?.white?.rating,
      blackElo: raw.players?.black?.rating,
      result,
      playerOutcome,
      playerColor,
      timeClass: raw.speed || raw.perf || 'standard',
      date: formatDateFromMs(raw.createdAt),
      opening: raw.opening?.name,
    });
  }

  return results;
}

async function fetchWithProxyFallback(
  proxyUrl: string,
  directUrl: string,
  init?: RequestInit
): Promise<Response> {
  try {
    const res = await fetch(proxyUrl, init);
    // In static preview builds without Vite proxy, proxy path may return 404 HTML
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 && contentType.includes('text/html')) {
      return fetch(directUrl, init);
    }
    return res;
  } catch {
    return fetch(directUrl, init);
  }
}

export async function fetchChessComGames(
  username: string,
  limit = 25
): Promise<ImportedGameSummary[]> {
  const cleanUser = username.trim().toLowerCase();
  if (!cleanUser) throw new Error('Please enter a Chess.com username.');

  const archivesRes = await fetchWithProxyFallback(
    `/api/chesscom/player/${encodeURIComponent(cleanUser)}/games/archives`,
    `https://api.chess.com/pub/player/${encodeURIComponent(cleanUser)}/games/archives`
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
  if (archives.length === 0) {
    throw new Error(`No public games found for Chess.com player "${username}".`);
  }

  // Fetch up to the 2 most recent months until we have enough games
  const collected: ChessComRawGame[] = [];
  const recentArchives = archives.slice(-2).reverse();

  for (const archiveUrl of recentArchives) {
    const relativePath = archiveUrl.replace(/^https:\/\/api\.chess\.com\/pub/, '');
    const monthRes = await fetchWithProxyFallback(
      `/api/chesscom${relativePath}`,
      archiveUrl
    );
    if (!monthRes.ok) continue;
    const monthData = (await monthRes.json()) as { games?: ChessComRawGame[] };
    if (Array.isArray(monthData.games)) {
      collected.push(...monthData.games);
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

  const res = await fetchWithProxyFallback(
    `/api/lichess/games/user/${encodeURIComponent(cleanUser)}?${query}`,
    `https://lichess.org/api/games/user/${encodeURIComponent(cleanUser)}?${query}`,
    { headers }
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

  const text = await res.text();
  const games = parseLichessNdjson(text, cleanUser, limit);
  if (games.length === 0) {
    throw new Error(`No recent public games found for Lichess player "${username}".`);
  }
  return games;
}
