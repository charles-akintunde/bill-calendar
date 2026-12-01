import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const host = '127.0.0.1';
const port = Number(process.env.PORT ?? 4179);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

const PUBLIC_FILES = /^(index\.html|styles\.css|src[\\/][\w.-]+\.js)$/;

const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, `http://${host}`);
  const relative = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname)).replace(/^[\\/]+/, '');

  if (!PUBLIC_FILES.test(relative) || relative.split(sep).includes('..')) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }

  try {
    const body = await readFile(join(root, relative));
    response.writeHead(200, { 'content-type': TYPES[extname(relative)], 'cache-control': 'no-store' }).end(body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

server.listen(port, host, () => {
  console.log(`Bill Calendar at http://${host}:${port}`);
});
