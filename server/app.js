import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { createIntentEngine } from './intent/engine.js';
import { apiRoutes, rawRoutes } from './routes/index.js';
import { isStaff } from './security/authz.js';
import { attachSession, csrfGuard, errorHandler } from './security/http.js';

const CLIENT_ROUTES = [/^\/$/, /^\/(shop|compare|cart|orders|account|login|signup)\/?$/, /^\/orders\/ORD-[0-9A-Z]{8}\/?$/];
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(svc) {
  const { config } = svc;
  const engine = createIntentEngine(svc);
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:'],
          'font-src': ["'self'"],
          'connect-src': ["'self'"],
          'object-src': ["'none'"],
          'base-uri': ["'none'"],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      referrerPolicy: { policy: 'same-origin' },
      hsts: config.production ? { maxAge: 15_552_000, includeSubDomains: true } : false,
    }),
  );
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(attachSession(svc));

  app.use(rawRoutes({ svc, config }));
  app.use('/api', express.json({ limit: '16kb' }), csrfGuard, apiRoutes({ svc, config, engine }));

  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      dotfiles: 'ignore',
      setHeaders(res, file) {
        res.set('Cache-Control', file.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );

  const sendApp = (res, status = 200) => res.status(status).set('Cache-Control', 'no-store').sendFile(path.join(PUBLIC_DIR, 'index.html'));

  app.get(['/admin', '/admin/*splat'], (req, res) => {
    if (!req.actor) return res.redirect(302, `/login?next=${encodeURIComponent(req.originalUrl)}`);
    return sendApp(res, isStaff(req.actor) ? 200 : 403);
  });

  app.get('/{*splat}', (req, res) => {
    const hidden = req.path.split('/').some((seg) => seg.startsWith('.'));
    if (hidden || path.extname(req.path)) return res.status(404).type('text/plain').send('Not found');
    return sendApp(res, CLIENT_ROUTES.some((re) => re.test(req.path)) ? 200 : 404);
  });

  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found.' } }));
  app.use(errorHandler);
  return app;
}
