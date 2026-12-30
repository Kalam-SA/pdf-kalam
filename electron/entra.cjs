// Signing in with Microsoft Entra ID, as a public client: the person's own browser, an authorization
// code with PKCE, and a server on this computer that hears the answer. There is no secret in the
// program. Nothing here depends on Electron, so tests can give it a network and a clock of their own.
const crypto = require('node:crypto');
const http = require('node:http');

const AUTHORITY = 'https://login.microsoftonline.com';
const SCOPE = 'openid profile offline_access';
const DAY = 24 * 60 * 60 * 1000;
const OFFLINE_DAYS = 15;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Microsoft's number for an account that has not been given the program. */
const NOT_ASSIGNED = 50105;

const failure = (code, detail) => Object.assign(new Error(detail || code), { code });

/** The `signIn` of empresa.json, checked. Anything wrong is an error: it never means no sign-in. */
function settingsFrom(signIn) {
  const { tenantId, clientId, offlineDays = OFFLINE_DAYS } = signIn || {};
  if (!GUID.test(tenantId)) throw failure('settings', 'tenantId');
  if (!GUID.test(clientId)) throw failure('settings', 'clientId');
  if (!Number.isInteger(offlineDays) || offlineDays < 0 || offlineDays > 90)
    throw failure('settings', 'offlineDays');
  return { tenantId: tenantId.toLowerCase(), clientId: clientId.toLowerCase(), offlineDays };
}

/** What the browser shows at the end. */
const page = (text, language) =>
  `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>PDF Kalam</title>` +
  `<body style="font:18px 'Segoe UI',sans-serif;background:#4a4b4c;color:#fff;display:grid;place-items:center;height:90vh;text-align:center"><p>${text}</p>`;

class Entra {
  /** `fetch` reaches Microsoft and `browse(url)` opens the person's browser. */
  constructor({ settings, fetch, browse, authority = AUTHORITY, now = Date.now, finished = '', failed = '', language = 'es' }) {
    Object.assign(this, { settings, fetch, browse, authority, now, finished, failed, language });
  }

  /** Whether a session may be used without asking Microsoft, which cannot be reached. */
  allowsOffline(session) {
    const age = this.now() - session.verified;
    // A clock put back would make the days last for ever.
    return age > -DAY && age <= this.settings.offlineDays * DAY;
  }

  /**
   * Asks Microsoft whether the account may still use the program, and gives its new session.
   * Fails with `offline` when there was no answer, and `refused` or `not-assigned` when it was no.
   */
  renew(session, signal) {
    return this.#token({ grant_type: 'refresh_token', refresh_token: session.refresh }, { signal });
  }

  /**
   * The person signs in with their browser, as `email` or, without one, choosing among accounts.
   * Fails with `other-account` when Microsoft gave another, which happens with the one the browser
   * already had open. `password` makes Microsoft ask for it, and then takes the account it gives:
   * an address may not be the name of its account.
   */
  async signIn({ signal, email = '', password = false } = {}) {
    const random = () => crypto.randomBytes(32).toString('base64url');
    const [state, nonce, verifier] = [random(), random(), random()];
    const answer = await this.#listen(state, signal);
    try {
      const redirect = `http://localhost:${answer.port}`;
      const query = new URLSearchParams({
        client_id: this.settings.clientId,
        response_type: 'code',
        response_mode: 'query',
        redirect_uri: redirect,
        scope: SCOPE,
        state,
        nonce,
        code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        // Microsoft does not take a hint and `select_account` together.
        ...(email ? { login_hint: email, ...(password && { prompt: 'login' }) } : { prompt: 'select_account' }),
      });
      await this.browse(`${this.authority}/${this.settings.tenantId}/oauth2/v2.0/authorize?${query}`);
      const code = await answer.code;
      const session = await this.#token(
        { grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier },
        { signal, nonce },
      );
      if (email && !password && session.username.toLowerCase() !== email.toLowerCase())
        throw failure('other-account', session.username);
      return session;
    } finally {
      answer.close();
    }
  }

  /** A server for this one sign-in, that only this computer can reach. */
  async #listen(state, signal) {
    let settle;
    const code = new Promise((resolve, reject) => (settle = { resolve, reject }));
    code.catch(() => {}); // It may fail before anybody waits for it.
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://localhost');
      // Only Microsoft's answer to this request carries its `state`.
      if (request.method !== 'GET' || url.pathname !== '/' || url.searchParams.get('state') !== state)
        return void response.writeHead(404).end();
      const received = url.searchParams.get('code');
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        Connection: 'close',
      });
      response.end(page(received ? this.finished : this.failed, this.language));
      if (received) return settle.resolve(received);
      const detail = url.searchParams.get('error_description') || url.searchParams.get('error') || '';
      settle.reject(failure(refusal(detail), detail));
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const stop = () => settle.reject(failure('cancelled'));
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    return {
      port: server.address().port,
      code,
      close: () => {
        signal?.removeEventListener('abort', stop);
        server.close();
      },
    };
  }

  async #token(fields, { signal, nonce } = {}) {
    let answer;
    let status;
    try {
      const response = await this.fetch(`${this.authority}/${this.settings.tenantId}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: new URLSearchParams({ client_id: this.settings.clientId, scope: SCOPE, ...fields }).toString(),
        signal,
      });
      status = response.status;
      answer = await response.json();
    } catch (error) {
      // No network, or a page that is not Microsoft's, such as that of a hotel's Wi-Fi.
      throw failure('offline', String(error?.message || error));
    }
    if (status === 429 || status >= 500) throw failure('offline', `HTTP ${status}`);
    if (status !== 200) {
      if (typeof answer?.error !== 'string') throw failure('offline', `HTTP ${status}`);
      if (answer.error === 'temporarily_unavailable') throw failure('offline', answer.error);
      const detail = String(answer.error_description || answer.error);
      const code = answer.error_codes?.includes(NOT_ASSIGNED) ? 'not-assigned' : refusal(detail);
      throw failure(code, detail);
    }
    return this.#session(answer, nonce);
  }

  /** The session of an answer. It came from Microsoft over TLS, so its signature adds nothing. */
  #session({ id_token: token, refresh_token: refresh }, nonce) {
    let claims;
    try {
      claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    } catch {
      throw failure('refused', 'id_token');
    }
    const { tenantId, clientId } = this.settings;
    if (
      claims.aud !== clientId ||
      claims.tid !== tenantId ||
      claims.iss !== `${this.authority}/${tenantId}/v2.0` ||
      (nonce && claims.nonce !== nonce)
    )
      throw failure('refused', 'id_token');
    return {
      tenantId,
      clientId,
      name: String(claims.name || claims.preferred_username || ''),
      username: String(claims.preferred_username || ''),
      refresh: refresh || '',
      verified: this.now(),
    };
  }
}
const refusal = (detail) => (detail.includes(`AADSTS${NOT_ASSIGNED}`) ? 'not-assigned' : 'refused');

module.exports = { AUTHORITY, Entra, settingsFrom };
