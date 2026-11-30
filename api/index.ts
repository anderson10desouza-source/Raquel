import type { Request, Response } from 'express';
import { createApiApp } from '../server/app.ts';

const app = createApiApp();

export default function handler(req: Request, res: Response) {
  const rawUrl = req.url || '/';
  const qIndex = rawUrl.indexOf('?');
  const pathname = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
  const search = qIndex >= 0 ? rawUrl.slice(qIndex + 1) : '';
  const params = new URLSearchParams(search);
  const capturedPath = params.get('__path');

  if (capturedPath !== null) {
    params.delete('__path');
    const cleanSubPath = capturedPath.replace(/^\/+/, '');
    const encodedSubPath = cleanSubPath
      .split('/')
      .filter((seg) => seg.length > 0)
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const remainingQuery = params.toString();
    req.url = `/api/${encodedSubPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
  } else if (pathname === '/api/index' || pathname === '/api/index.ts') {
    req.url = `/api${search ? `?${search}` : ''}`;
  } else if (!pathname.startsWith('/api')) {
    req.url = `/api${pathname.startsWith('/') ? '' : '/'}${pathname}${search ? `?${search}` : ''}`;
  }

  return app(req, res);
}
