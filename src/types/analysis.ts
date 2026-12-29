export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export type AnalysisDepthPreset = 'fast' | 'standard' | 'deep';

export type BoardTheme = 'green' | 'walnut' | 'slate';

export interface EngineScore {
  type: 'cp' | 'mate';
  /** Normalized to White's perspective (+ favors White, - favors Black). */
  value: number;
}

export interface PvLine {
  multipv: number;
  depth: number;
  score: EngineScore;
  uciMoves: string[];
  sanMoves: string[];
}

export interface OpeningInfo {
  eco: string;
  name: string;
}

export interface ParsedMove {
  ply: number; // 1-indexed
  moveNumber: number; // 1, 1, 2, 2, ...
  color: PieceColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: PieceType;
  captured?: PieceType;
  promotion?: PieceType;
  flags: string;
  fenBefore: string;
  fenAfter: string;
  epdAfter: string;
  coreKeyAfter: string;
  isCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isDraw: boolean;
  legalMoveCountBefore: number;
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  /** White material minus Black material (in pawn units) after this move. */
  materialDiff: number;
}

export interface ParsedGame {
  pgn: string;
  headers: Record<string, string>;
  initialFen: string;
  result: string;
  whiteName: string;
  blackName: string;
  whiteElo?: number;
  blackElo?: number;
  moves: ParsedMove[];
}

export interface ParsedPgnPreview {
  index: number;
  pgn: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  date: string;
  event: string;
  opening?: string;
  moveCount: number;
}

export interface AnalyzedMove extends ParsedMove {
  evalBefore: EngineScore;
  evalAfter: EngineScore;
  /** 0–100 from the mover's perspective before playing the move. */
  winProbBefore: number;
  /** 0–100 from the mover's perspective after playing the move. */
  winProbAfter: number;
  /** 0–1 expected points lost by this move. */
  expectedPointsLost: number;
  /** 0–100 per-move accuracy. */
  moveAccuracy: number;
  /** Non-negative centipawn loss (capped for mate situations). */
  centipawnLoss: number;
  classification: MoveClassification;
  bestMoveUci: string;
  bestMoveSan: string;
  topLinesBefore: PvLine[];
  bestReplyLines: PvLine[];
  phase: GamePhase;
  opening?: OpeningInfo;
  isBook: boolean;
  coachTitle: string;
  coachComment: string;
  tacticalTags: string[];
}

export interface PhaseGrade {
  accuracy: number | null;
  grade: MoveClassification | null;
  moves: number;
}

export interface PlayerSummary {
  name: string;
  elo?: number;
  accuracy: number;
  estimatedRating: number;
  acpl: number;
  counts: Record<MoveClassification, number>;
  phases: Record<GamePhase, PhaseGrade>;
}

export interface KeyMoment {
  ply: number;
  title: string;
  reason: string;
  classification: MoveClassification;
  color: PieceColor;
  san: string;
}

export interface GameAnalysisResult {
  id: string;
  pgn: string;
  headers: Record<string, string>;
  initialFen: string;
  result: string;
  opening: OpeningInfo | null;
  moves: AnalyzedMove[];
  white: PlayerSummary;
  black: PlayerSummary;
  keyMoments: KeyMoment[];
  depth: number;
  analyzedAt: number;
  source?: 'pgn' | 'chesscom' | 'lichess' | 'sample';
  sourceUsername?: string;
}

export interface ImportedGameSummary {
  id: string;
  platform: 'chesscom' | 'lichess';
  url?: string;
  pgn: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  result: string;
  playerOutcome?: 'win' | 'loss' | 'draw';
  playerColor?: PieceColor;
  timeClass: string;
  date: string;
  opening?: string;
}

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export interface ClassificationMeta {
  key: MoveClassification;
  label: string;
  symbol: string;
  color: string;
  bgTint: string;
  description: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    key: 'brilliant',
    label: 'Brilliant',
    symbol: '!!',
    color: '#1bada6',
    bgTint: 'rgba(27, 173, 166, 0.16)',
    description: 'A daring piece sacrifice that maintains or strengthens your position.',
  },
  great: {
    key: 'great',
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bgTint: 'rgba(92, 139, 176, 0.16)',
    description: 'The only strong move in a critical position.',
  },
  best: {
    key: 'best',
    label: 'Best',
    symbol: '★',
    color: '#96bc4b',
    bgTint: 'rgba(150, 188, 75, 0.16)',
    description: 'The top move recommended by the engine.',
  },
  excellent: {
    key: 'excellent',
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bgTint: 'rgba(150, 188, 75, 0.12)',
    description: 'Almost as strong as the absolute best move.',
  },
  good: {
    key: 'good',
    label: 'Good',
    symbol: '✓',
    color: '#96af8b',
    bgTint: 'rgba(150, 175, 139, 0.12)',
    description: 'A solid move, though slightly stronger options existed.',
  },
  book: {
    key: 'book',
    label: 'Book',
    symbol: '📖',
    color: '#a88865',
    bgTint: 'rgba(168, 136, 101, 0.16)',
    description: 'An established opening theory move.',
  },
  inaccuracy: {
    key: 'inaccuracy',
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bgTint: 'rgba(247, 198, 49, 0.15)',
    description: 'A minor slip that gives away some advantage.',
  },
  mistake: {
    key: 'mistake',
    label: 'Mistake',
    symbol: '?',
    color: '#e58f2a',
    bgTint: 'rgba(229, 143, 42, 0.16)',
    description: 'A noticeable error that worsens your position.',
  },
  miss: {
    key: 'miss',
    label: 'Miss',
    symbol: '×',
    color: '#ff7769',
    bgTint: 'rgba(255, 119, 105, 0.16)',
    description: 'Missed a clear chance to win material, force mate, or punish an error.',
  },
  blunder: {
    key: 'blunder',
    label: 'Blunder',
    symbol: '??',
    color: '#ca3431',
    bgTint: 'rgba(202, 52, 49, 0.18)',
    description: 'A serious error that drastically swings the game.',
  },
};

export const DEPTH_PRESET_VALUES: Record<AnalysisDepthPreset, { label: string; depth: number; description: string }> = {
  fast: { label: 'Fast', depth: 12, description: 'Depth 12 · Quick scan (~5–10s)' },
  standard: { label: 'Standard', depth: 15, description: 'Depth 15 · Balanced accuracy (~12–25s)' },
  deep: { label: 'Deep', depth: 18, description: 'Depth 18 · High precision (~30–60s)' },
};
