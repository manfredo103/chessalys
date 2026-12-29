import { describe, expect, it } from 'vitest';
import { StockfishClient, type WorkerLike } from '../stockfishClient';

class FakeStockfishWorker implements WorkerLike {
  onmessage: ((this: Worker, ev: MessageEvent) => unknown) | null = null;
  onerror: ((this: AbstractWorker, ev: ErrorEvent) => unknown) | null = null;
  commands: string[] = [];
  terminated = false;
  private onCommand: (cmd: string, worker: FakeStockfishWorker) => void;

  constructor(onCommand: (cmd: string, worker: FakeStockfishWorker) => void) {
    this.onCommand = onCommand;
  }

  emit(line: string) {
    if (this.terminated) return;
    this.onmessage?.call(this as unknown as Worker, { data: line } as MessageEvent);
  }

  emitError(message: string) {
    this.onerror?.call(this as unknown as Worker, { message } as ErrorEvent);
  }

  postMessage(message: unknown): void {
    const cmd = String(message);
    this.commands.push(cmd);
    this.onCommand(cmd, this);
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe('StockfishClient', () => {
  it('resolves terminal checkmate and stalemate positions immediately without spawning a worker', async () => {
    let spawned = 0;
    const client = new StockfishClient(() => {
      spawned++;
      return new FakeStockfishWorker(() => {});
    });

    // Fool's mate: White is checkmated
    const mateLines = await client.evaluatePosition(
      'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3',
      { depth: 12 }
    );
    expect(mateLines[0].score).toEqual({ type: 'mate', value: -1 });

    // Stalemate position (Black to move, no legal moves, not in check)
    const staleLines = await client.evaluatePosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', {
      depth: 12,
    });
    expect(staleLines[0].score).toEqual({ type: 'cp', value: 0 });
    expect(spawned).toBe(0);
  });

  it('recovers cleanly if the first worker fails during init()', async () => {
    let attempt = 0;
    const client = new StockfishClient(() => {
      attempt++;
      return new FakeStockfishWorker((cmd, w) => {
        if (attempt === 1 && cmd === 'uci') {
          queueMicrotask(() => w.emitError('network failure'));
          return;
        }
        if (cmd === 'uci') queueMicrotask(() => w.emit('uciok'));
        if (cmd === 'isready') queueMicrotask(() => w.emit('readyok'));
      });
    });

    await expect(client.init()).rejects.toThrow('network failure');
    await expect(client.init()).resolves.toBeUndefined();
    expect(attempt).toBe(2);
  });

  it('drains stale bestmove after abort before running the next queued search', async () => {
    const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const afterE4Fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

    let searchCount = 0;
    let stopEmitted = false;

    const client = new StockfishClient(() =>
      new FakeStockfishWorker((cmd, w) => {
        if (cmd === 'uci') queueMicrotask(() => w.emit('uciok'));
        else if (cmd === 'isready') queueMicrotask(() => w.emit('readyok'));
        else if (cmd.startsWith('go ')) {
          searchCount++;
          if (searchCount === 1) {
            // Search 1 stalls until aborted via `stop`
            queueMicrotask(() => w.emit('info depth 6 multipv 1 score cp 999 pv a2a3'));
          } else if (searchCount === 2) {
            // Search 2 should only start AFTER search 1 drained its stale bestmove
            expect(stopEmitted).toBe(true);
            queueMicrotask(() => {
              w.emit('info depth 10 multipv 1 score cp -35 pv c7c5');
              w.emit('bestmove c7c5');
            });
          }
        } else if (cmd === 'stop') {
          stopEmitted = true;
          // Delayed stale bestmove from aborted search 1
          setTimeout(() => w.emit('bestmove a2a3'), 15);
        }
      })
    );

    const ac = new AbortController();
    const firstPromise = client.evaluatePosition(startFen, {
      depth: 12,
      multiPv: 1,
      signal: ac.signal,
    });

    // Wait a tick for search 1 to start, then abort and immediately queue search 2
    await new Promise((r) => setTimeout(r, 5));
    ac.abort();
    const secondPromise = client.evaluatePosition(afterE4Fen, { depth: 10, multiPv: 1 });

    await expect(firstPromise).rejects.toThrow('Analysis aborted');
    const secondLines = await secondPromise;

    // Must receive search 2's genuine score (-35 negated for Black -> +35 White) and move c7c5, NOT a2a3
    expect(secondLines[0].uciMoves[0]).toBe('c7c5');
    expect(secondLines[0].score).toEqual({ type: 'cp', value: 35 });
  });
});
