import type {
  AnalyzedMove,
  EngineScore,
  GameAnalysisResult,
  MoveClassification,
  ParsedGame,
  PvLine,
} from '../types/analysis';
import { getStockfishClient, type StockfishClient } from '../engine/stockfishClient';
import {
  annotateGameOpenings,
  loadOpeningBook,
  type OpeningBookIndex,
} from './openingBook';
import { classifyMove } from './classifier';
import { buildPlayerSummary, detectGamePhases, findKeyMoments } from './metrics';
import { generateCoachNarrative } from './coachNarrator';

export interface AnalyzeGameOptions {
  depth: number;
  source?: GameAnalysisResult['source'];
  sourceUsername?: string;
  signal?: AbortSignal;
  client?: StockfishClient;
  onProgress?: (progress: {
    completedPlies: number;
    totalPlies: number;
    latestMove?: AnalyzedMove;
  }) => void;
}

const DEFAULT_START_SCORE: EngineScore = { type: 'cp', value: 20 };

function primaryScore(lines: PvLine[], fallback: EngineScore = DEFAULT_START_SCORE): EngineScore {
  return lines[0]?.score ?? fallback;
}

/**
 * Pure assembly function: given a parsed game, an array of MultiPV evaluations for
 * positions [0..N] (initialFen + after each ply), and an opening book index,
 * produces the complete GameAnalysisResult.
 */
export function assembleGameAnalysis(
  parsed: ParsedGame,
  positionLines: PvLine[][],
  book: OpeningBookIndex,
  meta: {
    depth: number;
    source?: GameAnalysisResult['source'];
    sourceUsername?: string;
  }
): GameAnalysisResult {
  const openingAnn = annotateGameOpenings(parsed.moves, book);
  const phases = detectGamePhases(parsed.moves, openingAnn.lastBookPly);
  const analyzedMoves: AnalyzedMove[] = [];

  for (let i = 0; i < parsed.moves.length; i++) {
    const move = parsed.moves[i];
    const topLinesBefore = positionLines[i] ?? [];
    const bestReplyLines = positionLines[i + 1] ?? [];
    const evalBefore = primaryScore(topLinesBefore);
    const evalAfter = move.isCheckmate
      ? { type: 'mate' as const, value: move.color === 'w' ? 1 : -1 }
      : primaryScore(bestReplyLines, evalBefore);

    const prevMove = i > 0 ? parsed.moves[i - 1] : undefined;
    const prevClass: MoveClassification | undefined =
      i > 0 ? analyzedMoves[i - 1].classification : undefined;

    const plyOpen = openingAnn.plyMatches[i];

    const cls = classifyMove({
      move,
      evalBefore,
      evalAfter,
      topLinesBefore,
      bestReplyLines,
      isBookCandidate: Boolean(plyOpen?.isBookCandidate),
      previousMove: prevMove,
      previousMoveClassification: prevClass,
    });

    const narrative = generateCoachNarrative({
      move,
      classification: cls.classification,
      evalBefore,
      evalAfter,
      topLinesBefore,
      bestReplyLines,
      opening: plyOpen?.opening ?? openingAnn.gameOpening ?? undefined,
      tacticalTags: cls.tacticalTags,
      previousMoveClassification: prevClass,
    });

    const bestMoveUci = topLinesBefore[0]?.uciMoves[0] ?? move.uci;
    const bestMoveSan = topLinesBefore[0]?.sanMoves[0] ?? move.san;

    analyzedMoves.push({
      ...move,
      evalBefore,
      evalAfter,
      winProbBefore: cls.winProbBefore,
      winProbAfter: cls.winProbAfter,
      expectedPointsLost: cls.expectedPointsLost,
      moveAccuracy: cls.moveAccuracy,
      centipawnLoss: cls.centipawnLoss,
      classification: cls.classification,
      bestMoveUci,
      bestMoveSan,
      topLinesBefore,
      bestReplyLines,
      phase: phases[i] ?? 'middlegame',
      opening: plyOpen?.opening,
      isBook: cls.isBook,
      coachTitle: narrative.coachTitle,
      coachComment: narrative.coachComment,
      tacticalTags: [...cls.tacticalTags, ...narrative.extraTags],
    });
  }

  const white = buildPlayerSummary(parsed.whiteName, parsed.whiteElo, analyzedMoves, 'w');
  const black = buildPlayerSummary(parsed.blackName, parsed.blackElo, analyzedMoves, 'b');
  const keyMoments = findKeyMoments(analyzedMoves);

  return {
    id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    pgn: parsed.pgn,
    headers: parsed.headers,
    initialFen: parsed.initialFen,
    result: parsed.result,
    opening: openingAnn.gameOpening,
    moves: analyzedMoves,
    white,
    black,
    keyMoments,
    depth: meta.depth,
    analyzedAt: Date.now(),
    source: meta.source,
    sourceUsername: meta.sourceUsername,
  };
}

/**
 * Streams full-game Stockfish WASM analysis ply-by-ply, updating callers live
 * as each move completes. Only evaluates N+1 positions for an N-ply game.
 */
export async function analyzeGame(
  parsed: ParsedGame,
  options: AnalyzeGameOptions
): Promise<GameAnalysisResult> {
  const { depth, signal, onProgress, source, sourceUsername } = options;
  const client = options.client ?? getStockfishClient();
  const book = await loadOpeningBook();
  const openingAnn = annotateGameOpenings(parsed.moves, book);
  const phases = detectGamePhases(parsed.moves, openingAnn.lastBookPly);

  await client.newGame();
  if (signal?.aborted) {
    throw new DOMException('Analysis aborted', 'AbortError');
  }

  const totalPlies = parsed.moves.length;
  const positionLines: PvLine[][] = [];
  const analyzedMoves: AnalyzedMove[] = [];

  // Position 0: initial FEN (fast depth on standard starting position)
  const isStandardStart = parsed.initialFen.startsWith(
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq'
  );
  const initDepth = isStandardStart ? Math.min(depth, 10) : depth;
  const pos0Lines = await client.evaluatePosition(parsed.initialFen, {
    depth: initDepth,
    multiPv: 3,
    signal,
  });
  positionLines.push(pos0Lines);
  onProgress?.({ completedPlies: 0, totalPlies });

  // Evaluate positions 1..N
  for (let i = 0; i < totalPlies; i++) {
    if (signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    const move = parsed.moves[i];
    const nextPlyIsBook = Boolean(openingAnn.plyMatches[i + 1]?.isBookCandidate);
    const curPlyIsBook = Boolean(openingAnn.plyMatches[i]?.isBookCandidate);
    const targetDepth =
      curPlyIsBook && nextPlyIsBook ? Math.min(depth, 12) : depth;

    const replyLines = await client.evaluatePosition(move.fenAfter, {
      depth: targetDepth,
      multiPv: 3,
      signal,
    });
    positionLines.push(replyLines);

    const topLinesBefore = positionLines[i];
    const evalBefore = primaryScore(topLinesBefore);
    const evalAfter = move.isCheckmate
      ? { type: 'mate' as const, value: move.color === 'w' ? 1 : -1 }
      : primaryScore(replyLines, evalBefore);

    const prevMove = i > 0 ? parsed.moves[i - 1] : undefined;
    const prevClass = i > 0 ? analyzedMoves[i - 1].classification : undefined;
    const plyOpen = openingAnn.plyMatches[i];

    const cls = classifyMove({
      move,
      evalBefore,
      evalAfter,
      topLinesBefore,
      bestReplyLines: replyLines,
      isBookCandidate: Boolean(plyOpen?.isBookCandidate),
      previousMove: prevMove,
      previousMoveClassification: prevClass,
    });

    const narrative = generateCoachNarrative({
      move,
      classification: cls.classification,
      evalBefore,
      evalAfter,
      topLinesBefore,
      bestReplyLines: replyLines,
      opening: plyOpen?.opening ?? openingAnn.gameOpening ?? undefined,
      tacticalTags: cls.tacticalTags,
      previousMoveClassification: prevClass,
    });

    const analyzedMove: AnalyzedMove = {
      ...move,
      evalBefore,
      evalAfter,
      winProbBefore: cls.winProbBefore,
      winProbAfter: cls.winProbAfter,
      expectedPointsLost: cls.expectedPointsLost,
      moveAccuracy: cls.moveAccuracy,
      centipawnLoss: cls.centipawnLoss,
      classification: cls.classification,
      bestMoveUci: topLinesBefore[0]?.uciMoves[0] ?? move.uci,
      bestMoveSan: topLinesBefore[0]?.sanMoves[0] ?? move.san,
      topLinesBefore,
      bestReplyLines: replyLines,
      phase: phases[i] ?? 'middlegame',
      opening: plyOpen?.opening,
      isBook: cls.isBook,
      coachTitle: narrative.coachTitle,
      coachComment: narrative.coachComment,
      tacticalTags: [...cls.tacticalTags, ...narrative.extraTags],
    };

    analyzedMoves.push(analyzedMove);
    onProgress?.({
      completedPlies: i + 1,
      totalPlies,
      latestMove: analyzedMove,
    });
  }

  const white = buildPlayerSummary(parsed.whiteName, parsed.whiteElo, analyzedMoves, 'w');
  const black = buildPlayerSummary(parsed.blackName, parsed.blackElo, analyzedMoves, 'b');
  const keyMoments = findKeyMoments(analyzedMoves);

  return {
    id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    pgn: parsed.pgn,
    headers: parsed.headers,
    initialFen: parsed.initialFen,
    result: parsed.result,
    opening: openingAnn.gameOpening,
    moves: analyzedMoves,
    white,
    black,
    keyMoments,
    depth,
    analyzedAt: Date.now(),
    source,
    sourceUsername,
  };
}
