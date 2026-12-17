import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Hono } from 'hono';
import type { AppVariables } from '../middleware/auth.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

function applySecurityHeaders(headers: Headers) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Content-Security-Policy', CSP_HEADER);
}

/**
 * Menyelesaikan path permintaan secara aman di dalam webDistDir (menolak path traversal).
 */
export function resolveStaticFilePath(webDistDir: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const segments = decoded.split('/').filter((s) => s.length > 0);
  if (segments.some((s) => s === '.' || s === '..' || s.startsWith('.'))) {
    return null;
  }

  const rootDir = path.resolve(webDistDir);
  const relative = segments.length === 0 ? 'index.html' : path.join(...segments);
  const resolved = path.resolve(rootDir, relative);
  const relCheck = path.relative(rootDir, resolved);

  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    return null;
  }

  return resolved;
}

export function registerStaticWebRoutes(
  app: Hono<{ Variables: AppVariables }>,
  webDistDir: string,
): void {
  const rootDir = path.resolve(webDistDir);
  const indexPath = path.join(rootDir, 'index.html');

  const serveFile = async (filePath: string, cacheControl: string): Promise<Response> => {
    const content = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const headers = new Headers({
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    applySecurityHeaders(headers);
    return new Response(content, { status: 200, headers });
  };

  app.get('*', async (c, next) => {
    const reqPath = c.req.path;
    if (reqPath === '/health' || reqPath === '/api' || reqPath.startsWith('/api/')) {
      await next();
      return;
    }

    const pathMatch = /^(?:https?:\/\/[^/?#]+)?([^?#]*)/.exec(c.req.raw.url);
    const rawPathname = pathMatch?.[1] || reqPath;

    const candidate = resolveStaticFilePath(rootDir, rawPathname);
    if (!candidate) {
      return c.json({ error: 'Path tidak valid' }, 400);
    }

    try {
      const info = await stat(candidate);
      if (info.isFile()) {
        const isHtml = path.extname(candidate).toLowerCase() === '.html';
        const isHashedAsset = reqPath.startsWith('/assets/');
        const cacheControl = isHtml
          ? 'no-cache, no-store, must-revalidate'
          : isHashedAsset
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=3600';
        return await serveFile(candidate, cacheControl);
      }
    } catch {
      // File statis tidak ditemukan -> lanjut ke fallback SPA jika bukan aset
    }

    if (reqPath.startsWith('/assets/') || path.extname(reqPath).length > 0) {
      return c.json({ error: 'Berkas tidak ditemukan' }, 404);
    }

    return serveFile(indexPath, 'no-cache, no-store, must-revalidate');
  });
}
