import { Chess } from 'chess.js';
import type { ParsedGame, ParsedMove, ParsedPgnPreview, PieceType } from '../types/analysis';

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CAPTURE_SORT_ORDER: Record<PieceType, number> = {
  q: 0,
  r: 1,
  b: 2,
  n: 3,
  p: 4,
  k: 5,
};

export function fenToEpd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function fenToCoreKey(fen: string): string {
  return fen.split(' ').slice(0, 3).join(' ');
}

export function parseElo(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 100 || n > 4000) return undefined;
  return n;
}

export function computeMaterialDiff(chess: Chess): number {
  let diff = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      const val = PIECE_VALUES[sq.type as PieceType];
      diff += sq.color === 'w' ? val : -val;
    }
  }
  return diff;
}

export function parsePgnHeaders(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const regex = /^\s*\[([A-Za-z0-9_]+)\s+"((?:\\.|[^"\\])*)"\]\s*$/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pgn)) !== null) {
    headers[match[1]] = match[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return headers;
}

/**
 * Splits a raw PGN string containing 1 or more games into individual PGN chunks.
 */
export function splitMultiGamePgn(rawPgn: string): ParsedPgnPreview[] {
  const cleaned = rawPgn.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Split whenever a new [Event "..."] header block starts after previous moves/content
  const chunks: string[] = [];
  const lines = cleaned.split('\n');
  let current: string[] = [];
  let seenMoveText = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isHeaderLine = /^\[[A-Za-z0-9_]+\s+"/.test(trimmed);

    if (isHeaderLine && seenMoveText) {
      const joined = current.join('\n').trim();
      if (joined) chunks.push(joined);
      current = [line];
      seenMoveText = false;
    } else {
      current.push(line);
      if (trimmed && !isHeaderLine) {
        seenMoveText = true;
      }
    }
  }

  const last = current.join('\n').trim();
  if (last) chunks.push(last);

  const previews: ParsedPgnPreview[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    try {
      const parsed = parseSingleGame(chunk);
      if (parsed.moves.length === 0) continue;
      previews.push({
        index: previews.length,
        pgn: chunk,
        white: parsed.whiteName,
        black: parsed.blackName,
        whiteElo: parsed.whiteElo,
        blackElo: parsed.blackElo,
        result: parsed.result,
        date: parsed.headers.Date || parsed.headers.UTCDate || '—',
        event: parsed.headers.Event || 'Casual Game',
        opening: parsed.headers.Opening || parsed.headers.ECO,
        moveCount: Math.ceil(parsed.moves.length / 2),
      });
    } catch {
      // Skip unparseable fragments cleanly
    }
  }

  return previews;
}

function sanitizePgnForChessJs(rawPgn: string): string {
  // Strip BOM and normalize newlines; chess.js v1 handles comments and clocks,
  // but stripping nested RAV variations `(...)` ensures clean mainline loading.
  let text = rawPgn.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();

  // Remove brace comments `{...}` that occasionally contain tricky characters
  // while keeping header tags intact.
  const lines = text.split('\n');
  const headerLines: string[] = [];
  const moveLines: string[] = [];
  let inHeaders = true;

  for (const line of lines) {
    if (inHeaders && /^\s*\[[A-Za-z0-9_]+\s+".*"\]\s*$/.test(line)) {
      headerLines.push(line.trim());
    } else if (inHeaders && line.trim() === '') {
      if (headerLines.length > 0) inHeaders = false;
    } else {
      inHeaders = false;
      moveLines.push(line);
    }
  }

  // Strip `;` rest-of-line comments BEFORE joining lines so comments never eat later moves
  let body = moveLines.map((l) => l.replace(/;.*$/, '')).join(' ');
  // Remove brace comments
  body = body.replace(/\{[^}]*\}/g, ' ');
  // Remove recursive variation parentheses iteratively
  let prev = '';
  while (prev !== body) {
    prev = body;
    body = body.replace(/\([^()]*\)/g, ' ');
  }
  // Remove numeric annotation glyphs like $1, $2
  body = body.replace(/\$\d+/g, ' ');
  // Normalize unicode castling/minus characters if pasted from web pages
  body = body.replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
  body = body.replace(/\s+/g, ' ').trim();

  return headerLines.length > 0 ? `${headerLines.join('\n')}\n\n${body}` : body;
}

export function parseSingleGame(rawPgn: string): ParsedGame {
  const headers = parsePgnHeaders(rawPgn);
  const sanitized = sanitizePgnForChessJs(rawPgn);

  const loader = new Chess();
  loader.loadPgn(sanitized);

  const verboseMoves = loader.history({ verbose: true });
  const initialFen =
    headers.FEN || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const replay = new Chess(initialFen);
  const startMoveNumRaw = Number.parseInt(initialFen.split(' ')[5] ?? '1', 10);
  let currentMoveNumber =
    Number.isFinite(startMoveNumRaw) && startMoveNumRaw > 0 ? startMoveNumRaw : 1;
  const moves: ParsedMove[] = [];
  const capturedByWhite: PieceType[] = [];
  const capturedByBlack: PieceType[] = [];

  for (let i = 0; i < verboseMoves.length; i++) {
    const v = verboseMoves[i];
    const fenBefore = replay.fen();
    const legalMoveCountBefore = replay.moves().length;
    const moveNumber = currentMoveNumber;

    const played = replay.move({
      from: v.from,
      to: v.to,
      promotion: v.promotion,
    });

    if (!played) {
      throw new Error(`Illegal move at ply ${i + 1}: ${v.san}`);
    }

    if (played.color === 'b') {
      currentMoveNumber++;
    }

    if (played.captured) {
      const cap = played.captured as PieceType;
      if (played.color === 'w') {
        capturedByWhite.push(cap);
        capturedByWhite.sort((a, b) => CAPTURE_SORT_ORDER[a] - CAPTURE_SORT_ORDER[b]);
      } else {
        capturedByBlack.push(cap);
        capturedByBlack.sort((a, b) => CAPTURE_SORT_ORDER[a] - CAPTURE_SORT_ORDER[b]);
      }
    }

    const fenAfter = replay.fen();
    const uci = `${played.from}${played.to}${played.promotion ?? ''}`;
    const ply = i + 1;

    moves.push({
      ply,
      moveNumber,
      color: played.color,
      san: played.san,
      uci,
      from: played.from,
      to: played.to,
      piece: played.piece as PieceType,
      captured: played.captured as PieceType | undefined,
      promotion: played.promotion as PieceType | undefined,
      flags: played.flags,
      fenBefore,
      fenAfter,
      epdAfter: fenToEpd(fenAfter),
      coreKeyAfter: fenToCoreKey(fenAfter),
      isCheck: replay.isCheck(),
      isCheckmate: replay.isCheckmate(),
      legalMoveCountBefore,
      capturedByWhite: [...capturedByWhite],
      capturedByBlack: [...capturedByBlack],
      materialDiff: computeMaterialDiff(replay),
    });
  }

  let result = headers.Result || '*';
  if (result === '*' && replay.isCheckmate()) {
    result = replay.turn() === 'w' ? '0-1' : '1-0';
  } else if (result === '*' && (replay.isStalemate() || replay.isDraw())) {
    result = '1/2-1/2';
  }

  return {
    pgn: rawPgn.trim(),
    headers,
    initialFen,
    result,
    whiteName: headers.White && headers.White !== '?' ? headers.White : 'White',
    blackName: headers.Black && headers.Black !== '?' ? headers.Black : 'Black',
    whiteElo: parseElo(headers.WhiteElo),
    blackElo: parseElo(headers.BlackElo),
    moves,
  };
}

/**
 * Converts a sequence of UCI moves starting from a FEN into SAN strings.
 */
export function uciLineToSan(fen: string, uciMoves: string[]): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of uciMoves) {
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? uci[4] : undefined;
    try {
      const m = chess.move({ from, to, promotion });
      if (!m) break;
      sans.push(m.san);
    } catch {
      break;
    }
  }
  return sans;
}
