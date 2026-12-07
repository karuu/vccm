#!/usr/bin/env node
/**
 * Zero-dependency static server for local development and demos.
 *   npm start            → http://localhost:5173
 *   PORT=8080 npm start
 *
 * Serves only the public app files (index.html, favicon, src/, styles/) with security headers.
 * localhost counts as a secure context, which WebCrypto, IndexedDB keys and module workers need.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = [/^\/index\.html$/, /^\/favicon\.svg$/, /^\/src\/[\w\-/]+\.js$/, /^\/styles\/[\w-]+\.css$/];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };

const CSP = [
  "default-src 'self'", "script-src 'self'", "worker-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src https://fonts.gstatic.com",
  "img-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"
].join('; ');
const HEADERS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cache-Control': 'no-cache'
};

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS).end(); return; }
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400, HEADERS).end(); return; }
  if (urlPath === '/') urlPath = '/index.html';
  if (urlPath.includes('..') || !PUBLIC.some((re) => re.test(urlPath))) { res.writeHead(404, HEADERS).end('Not found'); return; }
  const file = path.join(ROOT, urlPath);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(404, HEADERS).end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, HEADERS).end('Not found'); return; }
    res.writeHead(200, Object.assign({ 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }, HEADERS));
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

server.listen(PORT, HOST, () => console.log('DentAttain running at http://localhost:' + PORT));
