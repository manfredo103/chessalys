import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sfPkgDir = path.join(rootDir, 'node_modules', 'stockfish');
const outDir = path.join(rootDir, 'public', 'engine');

function collectFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

function main() {
  if (!fs.existsSync(sfPkgDir)) {
    console.error('stockfish package not found in node_modules/stockfish. Run npm install first.');
    process.exit(1);
  }

  const allFiles = collectFiles(sfPkgDir);
  const wasmFiles = allFiles.filter((f) => f.endsWith('.wasm'));
  const jsFiles = allFiles.filter((f) => f.endsWith('.js'));

  // Prefer lite-single build (no COOP/COEP SharedArrayBuffer required, ~6-7MB or ~1.7MB lite)
  const findPair = (predicate) => {
    const js = jsFiles.find((f) => predicate(path.basename(f)));
    if (!js) return null;
    const base = js.slice(0, -3);
    const wasm = wasmFiles.find((f) => f.startsWith(base)) ?? wasmFiles.find((f) => predicate(path.basename(f)));
    if (!wasm) return null;
    return { js, wasm };
  };

  const pair =
    findPair((n) => n.includes('lite-single') && !n.includes('.min.')) ||
    findPair((n) => n.includes('lite-single')) ||
    findPair((n) => n.includes('single') && !n.includes('asm')) ||
    findPair((n) => n.startsWith('stockfish') && !n.includes('asm'));

  if (!pair) {
    console.error('Could not locate a Stockfish JS+WASM pair in node_modules/stockfish.');
    console.error('Found JS:', jsFiles.map((f) => path.relative(sfPkgDir, f)));
    console.error('Found WASM:', wasmFiles.map((f) => path.relative(sfPkgDir, f)));
    process.exit(1);
  }

  fs.mkdirSync(outDir, { recursive: true });

  // Copy with deterministic names AND inspect how the loader locates .wasm
  const targetJs = path.join(outDir, 'stockfish.js');
  const targetWasm = path.join(outDir, 'stockfish.wasm');
  fs.copyFileSync(pair.js, targetJs);
  fs.copyFileSync(pair.wasm, targetWasm);

  // Also keep original wasm basename symlink/copy if loader references its original basename
  const origWasmName = path.basename(pair.wasm);
  if (origWasmName !== 'stockfish.wasm') {
    const jsContent = fs.readFileSync(targetJs, 'utf8');
    if (jsContent.includes(origWasmName)) {
      fs.writeFileSync(targetJs, jsContent.replaceAll(origWasmName, 'stockfish.wasm'), 'utf8');
    }
  }

  // Write manifest metadata
  fs.writeFileSync(
    path.join(outDir, 'manifest.json'),
    JSON.stringify(
      {
        sourceJs: path.basename(pair.js),
        sourceWasm: path.basename(pair.wasm),
        js: '/engine/stockfish.js',
        wasm: '/engine/stockfish.wasm',
      },
      null,
      2
    ),
    'utf8'
  );

  console.log(`Copied Stockfish engine: ${path.basename(pair.js)} + ${path.basename(pair.wasm)} -> public/engine/`);
}

main();
