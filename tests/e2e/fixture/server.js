// tinynote: a small note server. Notes live in notes.json next to this file.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const PORT = Number(process.env.PORT) || 8080;
const FILE = new URL('./notes.json', import.meta.url);
const load = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : []);
const save = (notes) => writeFileSync(FILE, JSON.stringify(notes, null, 2));

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/notes') return json(res, 200, load());
  if (req.method === 'POST' && url.pathname === '/notes') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { text } = JSON.parse(body || '{}');
    if (!text) return json(res, 400, { error: 'text is required' });
    const notes = load();
    const note = { id: notes.length + 1, text, at: new Date().toISOString() };
    save([...notes, note]);
    return json(res, 201, note);
  }
  if (req.method === 'GET' && url.pathname === '/export') {
    res.writeHead(200, { 'content-type': 'text/markdown', 'content-disposition': 'attachment; filename="notes.md"' });
    return res.end(load().map((n) => `- ${n.text} (${n.at})`).join('\n') + '\n');
  }
  json(res, 404, { error: 'not found' });
});

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`port ${PORT} is in use: set PORT to another port`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, () => console.log(`tinynote listening on http://localhost:${PORT}`));
