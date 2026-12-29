import { Chess } from 'chess.js';
import type { EngineScore, PieceColor, PvLine } from '../types/analysis';
import { uciLineToSan } from '../utils/pgn';

export interface ParsedInfoLine {
  depth: number;
  multipv: number;
  score: EngineScore;
  uciMoves: string[];
  isBound: boolean;
}

/**
 * Pure UCI `info` line parser normalized to White's perspective.
 * Stockfish reports scores from the side-to-move perspective, so when turn === 'b'
 * we negate the value to maintain a consistent White-positive scale.
 */
export function parseUciInfoLine(line: string, turn: PieceColor): ParsedInfoLine | null {
  if (!line.startsWith('info ')) return null;
  if (!line.includes(' score ') || !line.includes(' pv ')) return null;

  const depthMatch = line.match(/\bdepth\s+(\d+)/);
  const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
  const scoreMatch = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  const pvMatch = line.match(/\bpv\s+(.+)$/);

  if (!depthMatch || !scoreMatch || !pvMatch) return null;

  const depth = Number.parseInt(depthMatch[1], 10);
  const multipv = multipvMatch ? Number.parseInt(multipvMatch[1], 10) : 1;
  const scoreType = scoreMatch[1] as 'cp' | 'mate';
  let rawValue = Number.parseInt(scoreMatch[2], 10);

  // Normalize to White's perspective
  if (turn === 'b') {
    rawValue = -rawValue;
  }

  // Avoid ±0 mate ambiguity if engine ever prints mate 0
  if (scoreType === 'mate' && rawValue === 0) {
    rawValue = turn === 'w' ? -1 : 1;
  }

  const isBound = line.includes(' upperbound') || line.includes(' lowerbound');
  const uciMoves = pvMatch[1].trim().split(/\s+/).filter(Boolean);

  return {
    depth,
    multipv,
    score: { type: scoreType, value: rawValue },
    uciMoves,
    isBound,
  };
}

export interface EvaluateOptions {
  depth: number;
  multiPv?: number;
  signal?: AbortSignal;
}

/**
 * Promise-based UCI client over a browser Web Worker running Stockfish WASM.
 */
export class StockfishClient {
  private worker: Worker | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners = new Set<(line: string) => void>();
  private currentMultiPv = 3;
  private busy = false;

  async init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const workerUrl = `${import.meta.env.BASE_URL}engine/stockfish.js`;
        const worker = new Worker(workerUrl);
        this.worker = worker;

        worker.onerror = (err) => {
          reject(new Error(`Stockfish worker error: ${err.message || `Failed to load ${workerUrl}`}`));
        };

        worker.onmessage = (event: MessageEvent) => {
          const text = typeof event.data === 'string' ? event.data : String(event.data ?? '');
          for (const sub of text.split(/\r?\n/)) {
            const trimmed = sub.trim();
            if (!trimmed) continue;
            for (const listener of this.listeners) {
              listener(trimmed);
            }
          }
        };

        const waitFor = (token: string, timeoutMs = 15000) =>
          new Promise<void>((res, rej) => {
            const timer = setTimeout(() => {
              this.listeners.delete(onLine);
              rej(new Error(`Timed out waiting for Stockfish "${token}"`));
            }, timeoutMs);
            const onLine = (line: string) => {
              if (line === token || line.startsWith(`${token} `)) {
                clearTimeout(timer);
                this.listeners.delete(onLine);
                res();
              }
            };
            this.listeners.add(onLine);
          });

        (async () => {
          const uciOk = waitFor('uciok');
          worker.postMessage('uci');
          await uciOk;

          worker.postMessage('setoption name MultiPV value 3');
          worker.postMessage('setoption name Hash value 32');
          this.currentMultiPv = 3;

          const readyOk = waitFor('readyok');
          worker.postMessage('isready');
          await readyOk;
          resolve();
        })().catch(reject);
      } catch (err) {
        reject(err);
      }
    });

    return this.readyPromise;
  }

  private async setMultiPv(count: number): Promise<void> {
    if (!this.worker || this.currentMultiPv === count) return;
    this.currentMultiPv = count;
    await new Promise<void>((resolve) => {
      const onLine = (line: string) => {
        if (line === 'readyok') {
          this.listeners.delete(onLine);
          resolve();
        }
      };
      this.listeners.add(onLine);
      this.worker!.postMessage(`setoption name MultiPV value ${count}`);
      this.worker!.postMessage('isready');
    });
  }

  async newGame(): Promise<void> {
    await this.init();
    if (!this.worker) return;
    await new Promise<void>((resolve) => {
      const onLine = (line: string) => {
        if (line === 'readyok') {
          this.listeners.delete(onLine);
          resolve();
        }
      };
      this.listeners.add(onLine);
      this.worker!.postMessage('ucinewgame');
      this.worker!.postMessage('isready');
    });
  }

  async evaluatePosition(fen: string, options: EvaluateOptions): Promise<PvLine[]> {
    const chess = new Chess(fen);
    const turn = chess.turn() as PieceColor;

    // Immediately resolve terminal positions without querying Stockfish
    if (chess.isGameOver()) {
      if (chess.isCheckmate()) {
        // Side to move is checkmated
        const score: EngineScore = { type: 'mate', value: turn === 'w' ? -1 : 1 };
        return [{ multipv: 1, depth: options.depth, score, uciMoves: [], sanMoves: [] }];
      }
      return [
        {
          multipv: 1,
          depth: options.depth,
          score: { type: 'cp', value: 0 },
          uciMoves: [],
          sanMoves: [],
        },
      ];
    }

    await this.init();
    if (options.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    // If a previous call was interrupted, wait cleanly until worker is idle
    if (this.busy && this.worker) {
      this.worker.postMessage('stop');
      await this.waitReady();
    }

    const legalCount = chess.moves().length;
    const requestedMultiPv = Math.min(options.multiPv ?? 3, Math.max(1, legalCount));
    await this.setMultiPv(requestedMultiPv);

    this.busy = true;

    return new Promise<PvLine[]>((resolve, reject) => {
      const linesByPv = new Map<number, ParsedInfoLine>();
      let settled = false;

      const cleanup = () => {
        this.listeners.delete(onLine);
        options.signal?.removeEventListener('abort', onAbort);
        this.busy = false;
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        this.worker?.postMessage('stop');
        cleanup();
        reject(new DOMException('Analysis aborted', 'AbortError'));
      };

      const onLine = (line: string) => {
        if (settled) return;

        if (line.startsWith('info ')) {
          const parsed = parseUciInfoLine(line, turn);
          if (parsed) {
            const existing = linesByPv.get(parsed.multipv);
            if (
              !existing ||
              parsed.depth > existing.depth ||
              (parsed.depth === existing.depth && (!parsed.isBound || existing.isBound))
            ) {
              linesByPv.set(parsed.multipv, parsed);
            }
          }
          return;
        }

        if (line.startsWith('bestmove ')) {
          settled = true;
          cleanup();
          const bestToken = line.split(/\s+/)[1];
          const sorted = Array.from(linesByPv.values())
            .sort((a, b) => a.multipv - b.multipv)
            .map<PvLine>((entry) => ({
              multipv: entry.multipv,
              depth: entry.depth,
              score: entry.score,
              uciMoves: entry.uciMoves,
              sanMoves: uciLineToSan(fen, entry.uciMoves.slice(0, 12)),
            }));

          if (sorted.length === 0 && bestToken && bestToken !== '(none)') {
            sorted.push({
              multipv: 1,
              depth: options.depth,
              score: { type: 'cp', value: 0 },
              uciMoves: [bestToken],
              sanMoves: uciLineToSan(fen, [bestToken]),
            });
          }

          resolve(sorted);
        }
      };

      options.signal?.addEventListener('abort', onAbort, { once: true });
      this.listeners.add(onLine);

      this.worker!.postMessage(`position fen ${fen}`);
      this.worker!.postMessage(`go depth ${options.depth}`);
    });
  }

  private waitReady(): Promise<void> {
    if (!this.worker) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const onLine = (line: string) => {
        if (line === 'readyok') {
          this.listeners.delete(onLine);
          resolve();
        }
      };
      this.listeners.add(onLine);
      this.worker!.postMessage('isready');
    });
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.listeners.clear();
    this.busy = false;
  }
}

let sharedClient: StockfishClient | null = null;

export function getStockfishClient(): StockfishClient {
  if (!sharedClient) {
    sharedClient = new StockfishClient();
  }
  return sharedClient;
}
