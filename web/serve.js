// Tiny static server for the landing page. Node built-ins only.
//   node serve.js [port]    ->  http://127.0.0.1:8080
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = Number(process.argv[2] || 8080);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.exe': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.join(root, path.normalize(rel).replace(/^([\\/]\.\.[\\/])+/, ''));
  if (!file.startsWith(root)) { res.writeHead(403).end('forbidden'); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, {'content-type':'text/plain; charset=utf-8'}).end('404 ' + rel); return; }
    const ext = path.extname(file).toLowerCase();
    const head = { 'content-type': types[ext] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-cache' };
    if (ext === '.exe') head['content-disposition'] = 'attachment; filename="' + path.basename(file) + '"';
    res.writeHead(200, head);
    fs.createReadStream(file).pipe(res);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log('PURGE landing page  ->  http://127.0.0.1:' + port + '/');
  console.log('press Ctrl+C to stop');
});