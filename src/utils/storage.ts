import type { AnalysisDepthPreset, BoardTheme, GameAnalysisResult } from '../types/analysis';

const HISTORY_KEY = 'chessalys_recent_analyses_v1';
const SETTINGS_KEY = 'chessalys_settings_v1';
const MAX_HISTORY = 12;

export interface AppSettings {
  depthPreset: AnalysisDepthPreset;
  boardTheme: BoardTheme;
  soundEnabled: boolean;
  showBestArrow: boolean;
  showBadges: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  depthPreset: 'standard',
  boardTheme: 'green',
  soundEnabled: true,
  showBestArrow: true,
  showBadges: true,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadAnalysisHistory(): GameAnalysisResult[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GameAnalysisResult[]) : [];
  } catch {
    return [];
  }
}

export function saveAnalysisToHistory(result: GameAnalysisResult): GameAnalysisResult[] {
  const existing = loadAnalysisHistory().filter(
    (g) => !(g.pgn === result.pgn && g.depth === result.depth)
  );
  const next = [result, ...existing].slice(0, MAX_HISTORY);

  // If payload exceeds localStorage quota, trim oldest entries gracefully
  let trimmed = next;
  while (trimmed.length > 0) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      trimmed = trimmed.slice(0, -1);
    }
  }
  return [];
}

export function deleteAnalysisFromHistory(id: string): GameAnalysisResult[] {
  const next = loadAnalysisHistory().filter((g) => g.id !== id);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
