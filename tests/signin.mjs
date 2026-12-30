// The sign-in of a company's copy of the program, against a stand-in for Microsoft Entra ID.
// node tests/signin.mjs   (on Linux without a screen: xvfb-run -a node …)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'package.json'));
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument } = fromApp('pdf-lib');
const { Entra, settingsFrom } = require('./electron/entra.cjs');
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-signin-'));
const DAY = 86400000;

/* ---------- The stand-in for Microsoft ---------- */
const tenantId = '11111111-2222-3333-4444-555555555555';
const clientId = 'AAAAAAAA-bbbb-cccc-dddd-eeeeeeeeeeee';
let mode = 'ok'; // ok, not-assigned, revoked, down, portal, other-tenant, other-nonce
const asked = []; // What /authorize received.
const tokens = []; // What /token received.
const codes = new Map();
let issued = 0;
let authority = '';
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, authority);
  const json = (status, body) =>
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === `/${tenantId}/oauth2/v2.0/authorize`) {
    const query = Object.fromEntries(url.searchParams);
    asked.push(query);
    const back = new URL(query.redirect_uri);
    back.searchParams.set('state', query.state);
    if (mode === 'declined') {
      back.searchParams.set('error', 'access_denied');
      back.searchParams.set('error_description', 'AADSTS65004: User declined to consent.');
    } else {
      const code = `code-${codes.size}`;
      codes.set(code, query);
      back.searchParams.set('code', code);
    }
    return void response.writeHead(302, { Location: back.href }).end();
  }
  if (url.pathname !== `/${tenantId}/oauth2/v2.0/token`) return void response.writeHead(404).end();
  let body = '';
  for await (const chunk of request) body += chunk;
  const fields = Object.fromEntries(new URLSearchParams(body));
  tokens.push({ ...fields, origin: request.headers.origin });
  if (mode === 'down') return void response.writeHead(503).end('down');
  if (mode === 'portal') return void response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Wi-Fi</h1>');
  if (mode === 'not-assigned')
    return json(400, { error: 'invalid_grant', error_codes: [50105], error_description: 'AADSTS50105: not assigned' });
  if (mode === 'revoked')
    return json(400, { error: 'invalid_grant', error_codes: [50173], error_description: 'AADSTS50173: revoked' });
  const query = codes.get(fields.code);
  if (fields.grant_type === 'authorization_code') {
    codes.delete(fields.code); // A code works once.
    const challenge = crypto.createHash('sha256').update(fields.code_verifier).digest('base64url');
    if (!query || query.code_challenge !== challenge || query.redirect_uri !== fields.redirect_uri)
      return json(400, { error: 'invalid_grant', error_description: 'AADSTS501481' });
  } else if (fields.refresh_token !== `refresh-${issued}`)
    return json(400, { error: 'invalid_grant', error_description: 'AADSTS70000: old token' });
  const claims = {
    aud: clientId.toLowerCase(),
    tid: mode === 'other-tenant' ? clientId : tenantId,
    iss: `${authority}/${tenantId}/v2.0`,
    name: 'Begoña Ñíguez',
    preferred_username: 'begona@ejemplo.es',
    ...(query && { nonce: mode === 'other-nonce' ? 'x' : query.nonce }),
  };
  issued++;
  json(200, {
    id_token: `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`,
    refresh_token: `refresh-${issued}`,
  });
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
authority = `http://127.0.0.1:${server.address().port}`;

/* ---------- The protocol, without the program ---------- */
for (const wrong of [undefined, null, {}, { tenantId }, { tenantId, clientId: 'x' }, { tenantId, clientId, offlineDays: '15' }, { tenantId, clientId, offlineDays: 400 }])
  assert.throws(() => settingsFrom(wrong), { code: 'settings' });
const settings = settingsFrom({ tenantId, clientId });
assert.equal(settings.offlineDays, 15);
let clock = Date.now();
let landing = null;
const entra = new Entra({
  settings,
  authority,
  fetch,
  now: () => clock,
  browse: async (url) => {
    landing = fetch(url).then((r) => r.text());
  },
  finished: 'Hecho',
  failed: 'Mal',
});
const first = await entra.signIn();
assert.match(await landing, /Hecho/);
assert.equal(first.name, 'Begoña Ñíguez');
assert.equal(asked.at(-1).code_challenge_method, 'S256');
assert.equal(new URL(asked.at(-1).redirect_uri).pathname, '/');
assert.equal(asked.at(-1).prompt, 'select_account');
await assert.rejects(fetch(asked.at(-1).redirect_uri), 'the server is gone');
assert.equal((await entra.signIn({ email: 'BEGONA@ejemplo.es' })).username, 'begona@ejemplo.es');
assert.equal(asked.at(-1).login_hint, 'BEGONA@ejemplo.es');
assert.ok(!('prompt' in asked.at(-1)));
await assert.rejects(entra.signIn({ email: 'otra@ejemplo.es' }), { code: 'other-account', message: 'begona@ejemplo.es' });
await entra.signIn({ email: 'otra@ejemplo.es', password: true });
assert.equal(asked.at(-1).prompt, 'login');
const second = await entra.renew({ ...first, refresh: `refresh-${issued}` });
assert.notEqual(second.refresh, first.refresh);
step('signs in with PKCE, and renews');

for (const [failing, code] of [['other-tenant', 'refused'], ['other-nonce', 'refused'], ['declined', 'refused'], ['not-assigned', 'not-assigned'], ['down', 'offline']]) {
  mode = failing;
  await assert.rejects(entra.signIn(), { code }, failing);
}
for (const [failing, code] of [['revoked', 'refused'], ['not-assigned', 'not-assigned'], ['portal', 'offline'], ['down', 'offline']]) {
  mode = failing;
  await assert.rejects(entra.renew(second), { code }, failing);
}
mode = 'ok';
step('tells a refusal from no connection');

const stray = new Entra({ settings, authority, fetch, browse: async (url) => {
  const { redirect_uri } = Object.fromEntries(new URL(url).searchParams);
  assert.equal((await fetch(`${redirect_uri}/?code=stolen&state=other`)).status, 404);
  stop.abort();
} });
const stop = new AbortController();
await assert.rejects(stray.signIn({ signal: stop.signal }), { code: 'cancelled' });
step('ignores answers it did not ask for, and can be given up');

for (const [days, allowed] of [[0, true], [15, true], [15.01, false], [-2, false]]) {
  clock = second.verified + days * DAY;
  assert.equal(entra.allowsOffline(second), allowed, `${days} days`);
}
step('counts the days without connection, and distrusts a clock put back');

/* ---------- The program ---------- */
const doc = await PDFDocument.create();
doc.addPage([595, 842]);
const file = path.join(work, 'plano.pdf');
fs.writeFileSync(file, await doc.save());
const folder = path.join(work, 'empresa');
fs.mkdirSync(folder);
const configure = (text) => fs.writeFileSync(path.join(folder, 'empresa.json'), text);
configure(JSON.stringify({ name: 'Prueba', signIn: { tenantId, clientId } }));
const data = path.join(work, 'datos');
const launch = async (env = {}) => {
  const app = await _electron.launch({
    executablePath: require('electron'),
    args: [root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), file],
    env: { ...process.env, PDF_KALAM_LANGUAGE: 'es', PDF_KALAM_DATA: data, PDF_KALAM_SPLASH: '0', PDF_KALAM_COMPANY: folder, PDF_KALAM_AUTHORITY: authority, ...env },
  });
  app.context().setDefaultTimeout(8000);
  const find = async (test) =>
    app.windows().find((w) => test(w.url())) || app.waitForEvent('window', { predicate: (w) => test(w.url()), timeout: 15000 });
  return {
    app,
    // The browser of the person is this process.
    browser: () =>
      app.evaluate(({ shell }) => {
        shell.openExternal = async (url) => void (globalThis.opened = url);
      }),
    opened: () => app.evaluate(() => globalThis.opened),
    signin: () => find((url) => url.includes('signin.html')),
    editor: async () => {
      const page = await find((url) => url.startsWith('app:'));
      await page.waitForFunction(() => document.title.includes('plano.pdf'));
      return page;
    },
    asking: () => app.windows().some((w) => w.url().includes('signin.html')),
    editing: () => app.windows().some((w) => w.url().startsWith('app:')),
  };
};
const shot = async (page, name) => shots && page.screenshot({ path: path.join(shots, name), omitBackground: true });
const says = (page, text) => page.waitForFunction((t) => document.querySelector('#message').textContent.includes(t), text);
const saved = path.join(data, 'sesion.dat');

let run = await launch();
let page = await run.signin();
await says(page, 'Inicia sesión con tu cuenta');
assert.equal(run.editing(), false);
await shot(page, 'entrada.png');
await run.browser();
mode = 'not-assigned';
await page.click('#start');
await says(page, 'Sigue en el navegador');
await shot(page, 'esperando.png');
await fetch(await run.opened());
await says(page, 'no tiene acceso');
await shot(page, 'sin-acceso.png');
assert.equal(run.editing(), false);
mode = 'ok';
await page.fill('#email', 'sin arroba');
await page.click('#start');
await says(page, 'no tiene acceso'); // It has not gone to the browser.
await page.fill('#email', 'otra@ejemplo.es');
await page.click('#start');
await page.waitForTimeout(300);
assert.equal(new URL(await run.opened()).searchParams.get('login_hint'), 'otra@ejemplo.es');
await fetch(await run.opened());
await says(page, 'ha entrado con begona@ejemplo.es');
await shot(page, 'otra-cuenta.png');
assert.equal(run.editing(), false);
await page.click('#start');
await page.waitForTimeout(300);
assert.equal(new URL(await run.opened()).searchParams.get('prompt'), 'login');
await page.waitForTimeout(300);
await fetch(await run.opened());
page = await run.editor();
await page.waitForTimeout(500);
assert.equal(run.asking(), false);
assert.equal(tokens.at(-1).origin, undefined, 'Microsoft refuses a public client that sends an Origin');
assert.deepEqual((await page.evaluate(() => window.desktop.person())).value, 'Begoña Ñíguez');
assert.ok(!fs.readFileSync(saved).includes('refresh-') || process.platform === 'linux');
await run.app.close();
step('opens the PDF once the person has signed in, and knows their name');

run = await launch();
page = await run.editor();
assert.equal(run.asking(), false);
assert.equal(tokens.at(-1).grant_type, 'refresh_token');
assert.equal(await page.evaluate(() => window.desktop.account), 'Begoña Ñíguez');
assert.equal(await page.evaluate(() => fetch('https://login.microsoftonline.com').then(() => 'net', () => 'none')), 'none');
await run.app.close();
step('opens without asking the next time, and the page still has no network');

mode = 'down';
run = await launch();
await run.editor();
await run.app.close();
step('opens without connection');

configure(JSON.stringify({ signIn: { tenantId, clientId, offlineDays: 0 } }));
run = await launch();
page = await run.signin();
await says(page, 'demasiado tiempo');
assert.equal(await page.inputValue('#email'), 'begona@ejemplo.es');
await shot(page, 'con-correo.png');
assert.equal(run.editing(), false);
await run.app.close();
step('asks once the days without connection have passed');

configure(JSON.stringify({ signIn: { tenantId, clientId } }));
mode = 'ok';
run = await launch();
page = await run.editor();
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Ajustes/.test(b.getAttribute('aria-label') || b.title || b.textContent)).click());
const out = page.getByRole('button', { name: 'Cerrar sesión' });
await page.getByText('Has iniciado sesión como Begoña Ñíguez (begona@ejemplo.es)').waitFor();
await shot(page, 'ajustes.png');
await out.click();
await page.getByText('Sesión cerrada').waitFor();
await run.app.close();
run = await launch();
page = await run.signin();
await run.browser();
assert.equal(await page.inputValue('#email'), '');
await page.click('#start');
await page.waitForTimeout(300);
assert.equal(new URL(await run.opened()).searchParams.get('prompt'), 'select_account');
await fetch(await run.opened());
await run.editor();
await run.app.close();
step('signs out, and then lets another account be chosen');

mode = 'not-assigned';
run = await launch();
page = await run.signin();
await says(page, 'no tiene acceso');
assert.equal(run.editing(), false);
assert.equal(fs.existsSync(saved), false);
await run.app.close();
mode = 'down';
run = await launch();
await says(await run.signin(), 'Inicia sesión');
assert.equal(run.editing(), false, 'cutting the network does not bring the access back');
await run.app.close();
step('stops opening for a person whose access was taken away');

mode = 'ok';
for (const text of ['{ roto', '{"signIn":{}}', '{"signIn":null}', '[]']) {
  configure(text);
  run = await launch();
  page = await run.signin();
  await says(page, 'está dañada');
  assert.equal(await page.isVisible('#form'), false);
  assert.equal(run.editing(), false);
  await run.app.close();
}
step('does not open with damaged settings');

for (const env of [{ PDF_KALAM_COMPANY: '' }, { PDF_KALAM_COMPANY: path.join(work, 'nada') }]) {
  const before = tokens.length;
  run = await launch(env);
  page = await run.editor();
  assert.equal((await page.evaluate(() => window.desktop.signedIn())).value, null);
  assert.equal(tokens.length, before);
  await run.app.close();
}
step('opens as always without the settings of a company');
server.close();
