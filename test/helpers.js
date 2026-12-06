import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { seedCatalog } from '../server/seed.js';
import { createServices } from '../server/services/index.js';

const OPEN = { windowMs: 60_000, max: 1_000_000 };
const OPEN_LIMITS = { api: OPEN, login: OPEN, signup: OPEN, coupon: OPEN, intent: OPEN, upload: OPEN };

export class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
    this.csrf = null;
  }

  async request(method, url, { json, body, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookies.size) h.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (this.csrf && method !== 'GET') h['x-csrf-token'] = this.csrf;
    let payload = body;
    if (json !== undefined) {
      payload = JSON.stringify(json);
      h['content-type'] = 'application/json';
    }
    const res = await fetch(this.base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq);
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(eq + 1));
    }
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    if (data?.csrfToken !== undefined) this.csrf = data.csrfToken;
    return { status: res.status, headers: res.headers, json: data, text };
  }

  get = (url, opts) => this.request('GET', url, opts);
  post = (url, json, opts) => this.request('POST', url, { json, ...opts });
  patch = (url, json, opts) => this.request('PATCH', url, { json, ...opts });
  put = (url, body, opts) => this.request('PUT', url, { body, ...opts });
  delete = (url, opts) => this.request('DELETE', url, opts);

  signInWith(token, csrf) {
    this.cookies.set('sid', token);
    this.csrf = csrf;
    return this;
  }
}

export async function startApp(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'counter-test-'));
  const config = loadConfig({
    dataDir,
    nodeEnv: 'test',
    passwordCost: 1024,
    webhookSecret: 'test-webhook-secret-'.padEnd(48, 'x'),
    limits: OPEN_LIMITS,
    ...overrides,
  });
  const db = openDatabase(':memory:');
  seedCatalog(db);
  const svc = createServices({ db, config });
  const server = await new Promise((resolve) => {
    const s = createApp(svc).listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  let counter = 0;

  return {
    svc,
    config,
    base,
    client: () => new Client(base),
    async makeUser(role = 'customer', name = 'Test Person') {
      counter += 1;
      return svc.users.create({ email: `user${counter}@example.test`, displayName: name, password: 'a-long-test-passphrase' }, { role });
    },
    async signedIn(role = 'customer', name = 'Test Person') {
      const user = await this.makeUser(role, name);
      const session = svc.users.session.create(user.id);
      return { user, client: new Client(base).signInWith(session.token, session.csrf) };
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const productBySlug = (svc, slug) => svc.catalog.bySlug(slug);

/** Runs a request through the intent endpoints and returns plan and result. */
export async function ask(client, text, { confirm = false, context } = {}) {
  const planned = await client.post('/api/intent/plan', { text, ...(context && { context }) });
  const plan = planned.json?.plan;
  if (!plan || !['ready', 'confirm'].includes(plan.status)) return { plan, planned };
  const ran = await client.post(`/api/intent/plans/${plan.id}/run`, plan.requiresConfirmation || confirm ? { confirm: true } : {});
  return { plan, result: ran.json?.result, ran };
}
