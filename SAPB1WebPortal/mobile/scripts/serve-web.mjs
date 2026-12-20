// Serves an `expo export --platform web` folder with single-page fallback, for layout checks: node scripts/serve-web.mjs <dir> [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const [dir, port = '8099'] = process.argv.slice(2);
if (!dir) { console.error('usage: node scripts/serve-web.mjs <export-dir> [port]'); process.exit(1); }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.css': 'text/css', '.ico': 'image/x-icon' };
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  for (const f of [join(dir, path), join(dir, 'index.html')]) {
    try { const body = await readFile(f); res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream' }); return res.end(body); } catch { /* try the next */ }
  }
  res.writeHead(404).end();
}).listen(Number(port), '127.0.0.1', () => console.log(`serving ${dir} on http://127.0.0.1:${port}`));
