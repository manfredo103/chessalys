import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outFile = path.join(rootDir, 'public', 'openings', 'eco-book.json');

const VOLUMES = ['a', 'b', 'c', 'd', 'e'];
const BASE_URL = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';

function fenToEpd(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

function fenToCoreKey(fen) {
  return fen.split(' ').slice(0, 3).join(' ');
}

async function fetchVolume(vol) {
  const url = `${BASE_URL}/${vol}.tsv`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  return res.text();
}

function parseTsv(tsv) {
  const lines = tsv.trim().split(/\r?\n/);
  const entries = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const [eco, name, pgn] = parts;
    entries.push({ eco: eco.trim(), name: name.trim(), pgn: pgn.trim() });
  }
  return entries;
}

async function main() {
  const byEpd = {};
  const bookCoreKeys = new Set();
  let totalEntries = 0;
  let skipped = 0;

  for (const vol of VOLUMES) {
    console.log(`Fetching Lichess CC0 opening volume ${vol.toUpperCase()}...`);
    const tsv = await fetchVolume(vol);
    const entries = parseTsv(tsv);

    for (const entry of entries) {
      const chess = new Chess();
      // Strip move numbers (e.g. "1." "2.") and play SAN tokens
      const tokens = entry.pgn
        .replace(/\d+\.(\.\.)?/g, '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);

      let valid = true;
      for (const san of tokens) {
        try {
          const move = chess.move(san);
          if (!move) {
            valid = false;
            break;
          }
          bookCoreKeys.add(fenToCoreKey(chess.fen()));
        } catch {
          valid = false;
          break;
        }
      }

      if (!valid) {
        skipped++;
        continue;
      }

      const epd = fenToEpd(chess.fen());
      const coreKey = fenToCoreKey(chess.fen());
      const value = { eco: entry.eco, name: entry.name };
      // Prefer first or shorter/more standard entry when exact same EPD appears
      if (!byEpd[epd]) {
        byEpd[epd] = value;
      }
      if (!byEpd[coreKey]) {
        byEpd[coreKey] = value;
      }
      totalEntries++;
    }
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const payload = {
    source: 'lichess-org/chess-openings (CC0)',
    count: totalEntries,
    byEpd,
    bookCoreKeys: Array.from(bookCoreKeys),
  };

  fs.writeFileSync(outFile, JSON.stringify(payload), 'utf8');
  const sizeKb = Math.round(fs.statSync(outFile).size / 1024);
  console.log(
    `Built offline ECO book: ${totalEntries} openings (${skipped} skipped), ${bookCoreKeys.size} book positions (${sizeKb} KB) -> public/openings/eco-book.json`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
