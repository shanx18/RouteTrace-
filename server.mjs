import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRateLimiter, probeUrlChain } from './probe.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');
const PORT = Number.parseInt(process.env.PORT ?? '8080', 10) || 8080;
const HOST = '0.0.0.0';
const MAX_PROBE_BODY_BYTES = 4096;
const probeRateLimiter = createRateLimiter({ max: 15, windowMs: 60_000 });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.wasm': 'application/wasm',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendText(res, statusCode, body, extraHeaders = {}) {
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
    ...extraHeaders,
  });
  res.end(body);
}

function sendFile(res, method, filePath, cacheControl) {
  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Cache-Control': cacheControl,
    });

    if (method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error');
        return;
      }
      res.end();
    });
    stream.pipe(res);
  });
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function handleProbeRequest(req, res) {
  const clientIp = req.socket?.remoteAddress || 'unknown';
  const rate = probeRateLimiter.check(clientIp);
  if (!rate.allowed) {
    sendJson(
      res,
      429,
      { error: 'Rate limit exceeded. Try again shortly.' },
      { 'Retry-After': String(rate.retryAfterSeconds) },
    );
    return;
  }

  let totalBytes = 0;
  let aborted = false;
  const chunks = [];

  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_PROBE_BODY_BYTES) {
      aborted = true;
      req.pause();
      const closeReq = () => req.destroy();
      res.once('finish', closeReq);
      res.once('close', closeReq);
      sendJson(
        res,
        413,
        { error: 'Request body too large (max 4 KB).' },
        { Connection: 'close' },
      );
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', async () => {
    if (aborted) return;
    let parsedBody;
    try {
      const raw = Buffer.concat(chunks).toString('utf8');
      parsedBody = JSON.parse(raw);
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return;
    }

    const targetUrl = parsedBody && typeof parsedBody.url === 'string' ? parsedBody.url : '';
    if (!targetUrl.trim()) {
      sendJson(res, 400, { error: 'Missing required "url" string field.' });
      return;
    }

    try {
      const result = await probeUrlChain(targetUrl);
      const status = result.error && result.hops.length === 0 ? 400 : 200;
      sendJson(res, status, result);
    } catch {
      sendJson(res, 502, { error: 'Live probe failed unexpectedly.' });
    }
  });

  req.on('error', () => {
    if (!res.headersSent) {
      sendJson(res, 400, { error: 'Failed to read request body.' });
    }
  });
}

const server = http.createServer((req, res) => {
  const method = req.method ?? 'GET';

  let pathname;
  try {
    const rawUrl = req.url ?? '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    pathname = decodeURIComponent(parsed.pathname);
  } catch {
    sendText(res, 400, 'Bad Request');
    return;
  }

  if (pathname === '/api/probe') {
    if (method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed' }, { Allow: 'POST' });
      return;
    }
    handleProbeRequest(req, res);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  const relativePath = pathname.replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, relativePath);
  const isInsideDist = candidate === DIST_DIR || candidate.startsWith(DIST_DIR + path.sep);

  if (!isInsideDist) {
    sendText(res, 403, 'Forbidden');
    return;
  }

  if (relativePath && fs.existsSync(candidate)) {
    try {
      const stats = fs.statSync(candidate);
      if (stats.isFile()) {
        const isHashedAsset = relativePath.startsWith('assets/');
        const cacheControl = isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache';
        sendFile(res, method, candidate, cacheControl);
        return;
      }
    } catch {
      // Fall through to asset 404 or SPA fallback.
    }
  }

  if (relativePath.startsWith('assets/')) {
    sendText(res, 404, 'Not Found');
    return;
  }

  // SPA fallback: serve index.html for client-side routes and #share= links.
  sendFile(res, method, INDEX_FILE, 'no-cache');
});

server.listen(PORT, HOST, () => {
  console.log(`RouteTrace listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
