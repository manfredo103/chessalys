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

  if (turn === 'b') {
    rawValue = -rawValue;
  }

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

export type WorkerLike = Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>;

/**
 * Serialized Promise-based UCI client over a Web Worker running Stockfish WASM.
 * Every engine command runs through a single queue so aborted searches finish
 * draining their stale `bestmove` before the next search begins.
 */
export class StockfishClient {
  private worker: WorkerLike | null = null;
  private readyPromise: Promise<void> | null = null;
  private listeners = new Set<(line: string) => void>();
  private currentMultiPv = 3;
  private queue: Promise<void> = Promise.resolve();
  private createWorker: () => WorkerLike;

  constructor(createWorker?: () => WorkerLike) {
    this.createWorker =
      createWorker ?? (() => new Worker(`${import.meta.env.BASE_URL}engine/stockfish.js`));
  }

  private waitFor(token: string, timeoutMs?: number): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onLine = (line: string) => {
        if (line === token || line.startsWith(`${token} `)) {
          if (timer) clearTimeout(timer);
          this.listeners.delete(onLine);
          resolve(line);
        }
      };
      if (timeoutMs !== undefined) {
        timer = setTimeout(() => {
          this.listeners.delete(onLine);
          reject(new Error(`Timed out waiting for Stockfish "${token}"`));
        }, timeoutMs);
      }
      this.listeners.add(onLine);
    });
  }

  async init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = new Promise<void>((resolve, reject) => {
      try {
        const worker = this.createWorker();
        this.worker = worker;

        worker.onerror = (err) => {
          reject(new Error(`Stockfish worker error: ${err?.message || 'Failed to load engine worker'}`));
        };

        worker.onmessage = (event: MessageEvent) => {
          const text = typeof event.data === 'string' ? event.data : String(event.data ?? '');
          for (const sub of text.split(/\r?\n/)) {
            const trimmed = sub.trim();
            if (!trimmed) continue;
            for (const listener of [...this.listeners]) {
              listener(trimmed);
            }
          }
        };

        (async () => {
          const uciOk = this.waitFor('uciok', 15000);
          worker.postMessage('uci');
          await uciOk;

          worker.postMessage('setoption name MultiPV value 3');
          worker.postMessage('setoption name Hash value 32');
          this.currentMultiPv = 3;

          const readyOk = this.waitFor('readyok', 15000);
          worker.postMessage('isready');
          await readyOk;
          resolve();
        })().catch(reject);
      } catch (err) {
        reject(err);
      }
    }).catch((err) => {
      // Reset failed worker so future attempts can retry cleanly
      this.terminate();
      throw err;
    });

    return this.readyPromise;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  private async setMultiPv(count: number): Promise<void> {
    if (!this.worker || this.currentMultiPv === count) return;
    this.currentMultiPv = count;
    const ready = this.waitFor('readyok', 10000);
    this.worker.postMessage(`setoption name MultiPV value ${count}`);
    this.worker.postMessage('isready');
    await ready;
  }

  async newGame(signal?: AbortSignal): Promise<void> {
    return this.enqueue(async () => {
      if (signal?.aborted) {
        throw new DOMException('Analysis aborted', 'AbortError');
      }
      await this.init();
      if (!this.worker || signal?.aborted) return;
      const ready = this.waitFor('readyok', 10000);
      this.worker.postMessage('ucinewgame');
      this.worker.postMessage('isready');
      await ready;
    });
  }

  async evaluatePosition(fen: string, options: EvaluateOptions): Promise<PvLine[]> {
    const chess = new Chess(fen);
    const turn = chess.turn() as PieceColor;

    // Immediately resolve terminal positions without queuing on the worker
    if (chess.isGameOver()) {
      if (chess.isCheckmate()) {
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

    if (options.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }

    // Hold the queue lock until the engine finishes or drains `bestmove` + `readyok` after `stop`
    let releaseQueue!: () => void;
    const prevQueue = this.queue;
    this.queue = new Promise<void>((res) => {
      releaseQueue = res;
    });

    await prevQueue;

    try {
      if (options.signal?.aborted) {
        releaseQueue();
        throw new DOMException('Analysis aborted', 'AbortError');
      }

      await this.init();
      if (options.signal?.aborted) {
        releaseQueue();
        throw new DOMException('Analysis aborted', 'AbortError');
      }

      const legalCount = chess.moves().length;
      const requestedMultiPv = Math.min(options.multiPv ?? 3, Math.max(1, legalCount));
      await this.setMultiPv(requestedMultiPv);

      if (options.signal?.aborted) {
        releaseQueue();
        throw new DOMException('Analysis aborted', 'AbortError');
      }

      return await new Promise<PvLine[]>((resolve, reject) => {
        const linesByPv = new Map<number, ParsedInfoLine>();
        let settled = false;

        const drainAndRelease = () => {
          const worker = this.worker;
          if (!worker) {
            releaseQueue();
            return;
          }
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(fallbackTimer);
            this.listeners.delete(onDrain);
            releaseQueue();
          };
          const fallbackTimer = setTimeout(finish, 5000);
          // Wait for Stockfish to emit the stopped search's `bestmove`, then confirm idle via `isready`
          const onDrain = (line: string) => {
            if (line.startsWith('bestmove ')) {
              this.listeners.delete(onDrain);
              this.waitFor('readyok', 5000)
                .catch(() => {})
                .finally(finish);
              worker.postMessage('isready');
            }
          };
          this.listeners.add(onDrain);
          worker.postMessage('stop');
        };

        const onAbort = () => {
          if (settled) return;
          settled = true;
          this.listeners.delete(onLine);
          options.signal?.removeEventListener('abort', onAbort);
          drainAndRelease();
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
            this.listeners.delete(onLine);
            options.signal?.removeEventListener('abort', onAbort);
            releaseQueue();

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
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') {
        releaseQueue();
      }
      throw err;
    }
  }

  terminate(): void {
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.listeners.clear();
    this.queue = Promise.resolve();
  }
}

let sharedClient: StockfishClient | null = null;

export function getStockfishClient(): StockfishClient {
  if (!sharedClient) {
    sharedClient = new StockfishClient();
  }
  return sharedClient;
}
