/** Zero-dependency static server for the built game. `npm start`.
 *  Unity 6 quirk: its loader asks for plain names (.js/.wasm/.data) and
 *  gunzips the body itself, so the *.gz files on disk are served under the
 *  plain names with Content-Encoding: gzip. */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist');
const port = Number(process.env.PORT ?? 4173);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

function typeFor(file) {
  const lower = String(file).toLowerCase();
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) return 'text/javascript; charset=utf-8';
  if (lower.endsWith('.wasm')) return 'application/wasm';
  if (lower.endsWith('.data') || lower.endsWith('.mem')) return 'application/octet-stream';
  return TYPES[extname(lower)] || 'application/octet-stream';
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  let path = normalize(decodeURIComponent(url.pathname));
  if (path === '/' || path === '.') path = '/index.html';
  // A marker tools/play.mjs pings to find out whether a server is already up.
  if (url.pathname === '/__ping') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    res.end('baba-yaga');
    return;
  }
  const file = join(root, path);
  try {
    // Unity 6's loader asks for plain names (.js/.wasm/.data) and gunzips the
    // body itself, so serve the *.gz file on disk under the plain name with
    // Content-Encoding: gzip — checked before the stat fallback runs.
    let body = null;
    let gzipped = false;
    if (path.toLowerCase().endsWith(".gz")) {
      try {
        body = await readFile(file);
        gzipped = true;
      } catch {
        body = null;
      }
    } else {
      try {
        body = await readFile(file + '.gz');
        gzipped = true;
      } catch {
        body = null;
      }
    }
    if (body === null) {
      const s = await stat(file);
      if (s.isDirectory()) {
        const index = await readFile(join(file, 'index.html'));
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-length': String(index.length),
          'cache-control': 'no-cache',
        });
        res.end(index);
        return;
      }
      body = await readFile(file);
    }
    const lower = file.toLowerCase();
    res.writeHead(200, {
      'content-type': typeFor(lower),
      'content-length': String(body.length),
      'cache-control': 'no-cache',
      ...(gzipped ? { 'content-encoding': 'gzip' } : {}),
    });
    res.end(body);
  } catch {
    // The Unity build owns /unity/ and answers for itself — a miss there is
    // a real 404, so the title screen can tell whether it exists yet.
    if (path.startsWith('/unity/')) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('no unity build yet');
      return;
    }
    try {
      const body = await readFile(join(root, 'index.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('run `npm run build` first');
    }
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`port ${port} is already taken — set PORT or pass --port=NNNN`);
    process.exit(1);
  }
  throw err;
});

server.listen(port, () => {
  console.log(`baba yaga -> http://localhost:${port}`);
});