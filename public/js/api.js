let csrfToken = null;
export const setCsrf = (token) => {
  csrfToken = token;
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? 'Something went wrong.');
    this.status = status;
    this.code = body?.error?.code ?? 'error';
    this.fields = body?.error?.fields ?? null;
    this.retryAfter = body?.error?.retryAfterSeconds ?? null;
  }
}

async function send(url, { method = 'GET', json, body, headers = {} } = {}) {
  const init = { method, credentials: 'same-origin', headers: { ...headers } };
  if (csrfToken && method !== 'GET') init.headers['x-csrf-token'] = csrfToken;
  if (json !== undefined) {
    init.body = JSON.stringify(json);
    init.headers['content-type'] = 'application/json';
  } else if (body !== undefined) {
    init.body = body;
  }
  const res = await fetch(url, init);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export const api = (path, options) => send(`/api${path}`, options);
export const uploadAvatar = (file) => send('/api/me/avatar', { method: 'PUT', body: file, headers: { 'content-type': file.type || 'application/octet-stream' } });
