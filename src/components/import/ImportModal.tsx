import React, { useRef, useState } from 'react';
import {
  FileText,
  Globe,
  Loader2,
  Play,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  DEPTH_PRESET_VALUES,
  type AnalysisDepthPreset,
  type ImportedGameSummary,
  type ParsedPgnPreview,
} from '../../types/analysis';
import { splitMultiGamePgn } from '../../utils/pgn';
import { SAMPLE_GAMES } from '../../data/sampleGames';
import { fetchChessComGames, fetchLichessGames } from '../../services/gameImporters';

type ImportTab = 'pgn' | 'chesscom' | 'lichess';

interface ImportModalProps {
  isOpen: boolean;
  canClose: boolean;
  depthPreset: AnalysisDepthPreset;
  onChangeDepthPreset: (preset: AnalysisDepthPreset) => void;
  onClose: () => void;
  onAnalyzePgn: (
    pgn: string,
    meta: { source: 'pgn' | 'chesscom' | 'lichess' | 'sample'; sourceUsername?: string }
  ) => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  canClose,
  depthPreset,
  onChangeDepthPreset,
  onClose,
  onAnalyzePgn,
}) => {
  const [tab, setTab] = useState<ImportTab>('pgn');
  const [pgnText, setPgnText] = useState('');
  const [pgnError, setPgnError] = useState<string | null>(null);
  const [multiGames, setMultiGames] = useState<ParsedPgnPreview[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Chess.com & Lichess search states
  const [username, setUsername] = useState('');
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteGames, setRemoteGames] = useState<ImportedGameSummary[]>([]);

  if (!isOpen) return null;

  const handleParseAndAnalyzePgn = (raw: string) => {
    setPgnError(null);
    const games = splitMultiGamePgn(raw);
    if (games.length === 0) {
      setPgnError('Could not find a valid chess game in that PGN. Check the move notation and try again.');
      setMultiGames([]);
      return;
    }
    if (games.length === 1) {
      setMultiGames([]);
      onAnalyzePgn(games[0].pgn, { source: 'pgn' });
      return;
    }
    setMultiGames(games);
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setPgnText(text);
    handleParseAndAnalyzePgn(text);
  };

  const handleFetchRemote = async (platform: 'chesscom' | 'lichess') => {
    setRemoteError(null);
    setRemoteGames([]);
    if (!username.trim()) {
      setRemoteError(`Enter a ${platform === 'chesscom' ? 'Chess.com' : 'Lichess'} username.`);
      return;
    }
    setLoadingRemote(true);
    try {
      const games =
        platform === 'chesscom'
          ? await fetchChessComGames(username)
          : await fetchLichessGames(username);
      setRemoteGames(games);
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : 'Failed to fetch games.');
    } finally {
      setLoadingRemote(false);
    }
  };

  const switchTab = (next: ImportTab) => {
    setTab(next);
    setRemoteError(null);
    setRemoteGames([]);
    setPgnError(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#262421] border border-white/12 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-[#201e1b] border-b border-white/8 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-stone-100 tracking-tight">
              Load a Chess Game
            </h2>
            <p className="text-xs text-stone-400 mt-0.5">
              Powered locally by Stockfish 19 WASM · Full move classification & Game Rating
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Source Tabs */}
        <div className="grid grid-cols-3 border-b border-white/8 bg-[#22201d] px-2 pt-2 gap-1">
          {[
            { id: 'pgn' as const, label: 'PGN / File', icon: FileText },
            { id: 'chesscom' as const, label: 'Chess.com', icon: Globe },
            { id: 'lichess' as const, label: 'Lichess', icon: Globe },
          ].map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => switchTab(id)}
                className={`flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold rounded-t-lg border-b-2 transition cursor-pointer ${
                  active
                    ? 'border-[#81b64c] text-white bg-[#262421]'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-5 space-y-4">
          {tab === 'pgn' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-300">
                  Paste PGN text or upload a .pgn file
                </label>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-semibold text-stone-200 transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#96bc4b]" />
                  Upload .pgn
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pgn,text/plain"
                  className="hidden"
                  onChange={(e) => handleFileChange(e.target.files?.[0])}
                />
              </div>

              <textarea
                value={pgnText}
                onChange={(e) => {
                  setPgnText(e.target.value);
                  setMultiGames([]);
                  setPgnError(null);
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileChange(e.dataTransfer.files?.[0]);
                }}
                rows={6}
                placeholder='[Event "Live Chess"]&#10;[White "Player1"]&#10;[Black "Player2"]&#10;&#10;1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...'
                className="w-full rounded-xl bg-[#1a1816] border border-white/10 focus:border-[#81b64c] focus:outline-none p-3 text-xs font-mono text-stone-100 placeholder:text-stone-600 resize-y"
              />

              {pgnError && (
                <p className="text-xs text-[#ff7769] bg-[#ca3431]/15 border border-[#ca3431]/40 rounded-lg px-3 py-2">
                  {pgnError}
                </p>
              )}

              {/* Multi-game selector */}
              {multiGames.length > 1 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#96bc4b]">
                    Found {multiGames.length} games in PGN — choose one to analyze:
                  </p>
                  <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                    {multiGames.map((g) => (
                      <button
                        key={g.index}
                        type="button"
                        onClick={() => onAnalyzePgn(g.pgn, { source: 'pgn' })}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#1d1b18] hover:bg-white/10 border border-white/8 text-left transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-stone-100 truncate">
                            {g.white} vs. {g.black}
                          </div>
                          <div className="text-[11px] text-stone-400 truncate">
                            {g.event} · {g.date} · {g.moveCount} moves
                          </div>
                        </div>
                        <span className="text-xs font-mono font-bold text-stone-300 shrink-0">
                          {g.result}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Engine Depth Selector + Analyze CTA */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-stone-400 mr-1">Depth:</span>
                  {(['fast', 'standard', 'deep'] as AnalysisDepthPreset[]).map((p) => {
                    const info = DEPTH_PRESET_VALUES[p];
                    const active = depthPreset === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        title={info.description}
                        onClick={() => onChangeDepthPreset(p)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                          active
                            ? 'bg-[#81b64c]/25 text-[#b4e380] border border-[#81b64c]/60'
                            : 'bg-white/6 text-stone-400 hover:text-stone-200 border border-transparent'
                        }`}
                      >
                        {info.label} ({info.depth})
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!pgnText.trim()}
                  onClick={() => handleParseAndAnalyzePgn(pgnText)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#81b64c] hover:bg-[#96bc4b] disabled:opacity-40 text-xs font-extrabold text-[#141311] shadow-lg transition cursor-pointer disabled:cursor-not-allowed"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Analyze Game
                </button>
              </div>
            </div>
          )}

          {(tab === 'chesscom' || tab === 'lichess') && (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleFetchRemote(tab);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-stone-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={
                      tab === 'chesscom'
                        ? 'Enter Chess.com username (e.g., Hikaru, MagnusCarlsen)'
                        : 'Enter Lichess username (e.g., DrNykterstein, EricRosen)'
                    }
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#1a1816] border border-white/10 focus:border-[#81b64c] focus:outline-none text-xs text-stone-100 placeholder:text-stone-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingRemote}
                  className="px-4 py-2.5 rounded-xl bg-[#81b64c] hover:bg-[#96bc4b] disabled:opacity-50 text-xs font-extrabold text-[#141311] transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  {loadingRemote && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Fetch Games
                </button>
              </form>

              {/* Engine Depth Selector */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-stone-400 mr-1">
                  Analysis Depth:
                </span>
                {(['fast', 'standard', 'deep'] as AnalysisDepthPreset[]).map((p) => {
                  const info = DEPTH_PRESET_VALUES[p];
                  const active = depthPreset === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      title={info.description}
                      onClick={() => onChangeDepthPreset(p)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        active
                          ? 'bg-[#81b64c]/25 text-[#b4e380] border border-[#81b64c]/60'
                          : 'bg-white/6 text-stone-400 hover:text-stone-200 border border-transparent'
                      }`}
                    >
                      {info.label} ({info.depth})
                    </button>
                  );
                })}
              </div>

              {remoteError && (
                <p className="text-xs text-[#ff7769] bg-[#ca3431]/15 border border-[#ca3431]/40 rounded-lg px-3 py-2">
                  {remoteError}
                </p>
              )}

              {remoteGames.length > 0 && (
                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                  {remoteGames.map((g) => {
                    const outcomeColor =
                      g.playerOutcome === 'win'
                        ? 'bg-[#81b64c]/20 text-[#96bc4b] border-[#81b64c]/40'
                        : g.playerOutcome === 'loss'
                        ? 'bg-[#ca3431]/20 text-[#ff7769] border-[#ca3431]/40'
                        : 'bg-white/8 text-stone-300 border-white/12';

                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() =>
                          onAnalyzePgn(g.pgn, {
                            source: tab,
                            sourceUsername: username.trim(),
                          })
                        }
                        className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#1d1b18] hover:bg-white/8 border border-white/8 text-left transition cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-stone-100">
                            <span className="truncate">
                              {g.white} {g.whiteElo ? `(${g.whiteElo})` : ''}
                            </span>
                            <span className="text-stone-500 font-normal">vs</span>
                            <span className="truncate">
                              {g.black} {g.blackElo ? `(${g.blackElo})` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-stone-400 mt-0.5 truncate">
                            <span className="capitalize">{g.timeClass}</span> · {g.date}
                            {g.opening ? ` · ${g.opening}` : ''}
                          </div>
                        </div>

                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded border uppercase shrink-0 ${outcomeColor}`}
                        >
                          {g.playerOutcome ?? g.result}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Built-in Sample Games Quick Strip */}
          <div className="pt-3 border-t border-white/8">
            <div className="flex items-center gap-1.5 mb-2">
              <Sparkles className="w-3.5 h-3.5 text-[#f7c631]" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                Or Try a Built-in Sample Game
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {SAMPLE_GAMES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => onAnalyzePgn(sample.pgn, { source: 'sample' })}
                  className="p-2.5 rounded-xl bg-[#1d1b18] hover:bg-white/8 border border-white/8 text-left transition cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-stone-100 group-hover:text-[#96bc4b] transition truncate">
                      {sample.title}
                    </span>
                  </div>
                  <p className="text-[10px] text-stone-400 mt-0.5 line-clamp-2">
                    {sample.subtitle}
                  </p>
                  <span className="inline-block mt-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/8 text-stone-300">
                    {sample.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
