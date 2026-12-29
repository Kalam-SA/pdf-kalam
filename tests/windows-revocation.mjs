// Whether certificates have been revoked, asked of a real Windows, with made-up authorities whose
// addresses are all in this computer: what gets asked, and what does not, is as much the point.
// node tests/windows-revocation.mjs   (on Windows, as administrator: it adds a root and removes it;
// needs openssl; run npm run build:signer first)
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
const root = path.resolve(import.meta.dirname, '..');
const signer = path.join(root, 'build/signer/PDF_KALAM-firma.exe');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-rev-'));
const at = (name) => path.join(work, name);
const openssl = (...args) => execFileSync('openssl', args, { cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* The same program tells who is signed in: a name, or nothing, but never a failure. */
const { name: person } = JSON.parse(execFileSync(signer, ['person'], { encoding: 'utf8' }));
assert.equal(typeof person, 'string');
console.log('ok   the person signed in:', person || '(this account has no full name)');

/* The authorities' web server. */
const hits = [];
const server = http.createServer((request, response) => {
  hits.push(request.url);
  const [, kind, name, rest] = request.url.split('/');
  if (kind === 'slow') return; // Never answers.
  if (kind !== 'ocsp') return response.end(fs.readFileSync(at(name)));
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    const body = request.method === 'POST' ? Buffer.concat(chunks) : Buffer.from(decodeURIComponent(request.url.split(`/${name}/`)[1]), 'base64');
    fs.writeFileSync(at('ask.der'), body);
    openssl('ocsp', '-index', `${name}.txt`, '-CA', `${name}.crt`, '-rsigner', `${name}.crt`, '-rkey', `${name}.key`, '-reqin', 'ask.der', '-respout', 'answer.der', '-ndays', '1');
    response.setHeader('content-type', 'application/ocsp-response');
    response.end(fs.readFileSync(at('answer.der')));
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const web = `http://127.0.0.1:${server.address().port}`;

/* The certificates. */
const stamp = (days) => new Date(Date.now() + days * 86400000).toISOString().replace(/[-:T]|\.\d+/g, '');
let serial = 0x1000;
function issue(name, issuer, { ca = false, from = -300, to = 300, extra = [] } = {}) {
  fs.writeFileSync(at('ca.cnf'), `[req]
distinguished_name=dn
[dn]
[ca]
default_ca=it
[it]
database=${issuer}.txt
new_certs_dir=.
serial=serial
default_md=sha256
policy=any
unique_subject=no
default_crl_days=30
[any]
commonName=supplied
[ext]
basicConstraints=critical,CA:${ca ? 'TRUE' : 'FALSE'}
keyUsage=critical,${ca ? 'keyCertSign,cRLSign,digitalSignature' : 'digitalSignature,nonRepudiation'}
subjectKeyIdentifier=hash
${extra.join('\n')}
`);
  for (const [file, content] of [[`${issuer}.txt`, ''], [`${name}.txt`, ''], [`${issuer}.txt.attr`, 'unique_subject=no']])
    if (!fs.existsSync(at(file))) fs.writeFileSync(at(file), content);
  fs.writeFileSync(at('serial'), (serial++).toString(16));
  openssl('req', '-new', '-newkey', 'rsa:2048', '-nodes', '-config', 'ca.cnf', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=Prueba ${name} ${process.pid}`);
  const self = name === issuer ? ['-selfsign'] : ['-cert', `${issuer}.crt`];
  openssl('ca', '-batch', '-notext', '-config', 'ca.cnf', ...self, '-keyfile', `${issuer}.key`, '-startdate', stamp(from), '-enddate', stamp(to), '-extensions', 'ext', '-in', `${name}.csr`, '-out', `${name}.crt`);
  openssl('x509', '-in', `${name}.crt`, '-outform', 'DER', '-out', `${name}.der`);
}
/** Revokes one, `days` from today, in its issuer's records. */
function revoke(name, issuer, days) {
  const number = openssl('x509', '-in', `${name}.crt`, '-noout', '-serial').toString().trim().split('=')[1];
  const lines = fs.readFileSync(at(`${issuer}.txt`), 'utf8').split('\n').map((line) => {
    const fields = line.split('\t');
    if (fields[3] !== number) return line;
    fields[0] = 'R';
    fields[2] = stamp(days).slice(2);
    return fields.join('\t');
  });
  fs.writeFileSync(at(`${issuer}.txt`), lines.join('\n'));
}
const list = (issuer) => {
  openssl('ca', '-config', 'ca.cnf', '-name', 'it', '-gencrl', '-keyfile', `${issuer}.key`, '-cert', `${issuer}.crt`, '-out', 'crl.pem');
  openssl('crl', '-in', 'crl.pem', '-outform', 'DER', '-out', `${issuer}.crl`);
};
const listAt = (issuer, place = 'crl', file = `${issuer}.crl`) => `crlDistributionPoints=URI:${web}/${place}/${file}`;
const issuerAt = (issuer) => `authorityInfoAccess=caIssuers;URI:${web}/aia/${issuer}.der`;

issue('raiz', 'raiz', { ca: true, from: -1000, to: 1000 });
issue('ac', 'raiz', { ca: true, from: -900, to: 900, extra: [listAt('raiz')] });
issue('acmala', 'raiz', { ca: true, from: -900, to: 900, extra: [listAt('raiz')] });
issue('buena', 'ac', { extra: [listAt('ac'), issuerAt('ac')] });
issue('revocada', 'ac', { extra: [listAt('ac'), issuerAt('ac')] });
issue('ocspbuena', 'ac', { extra: [`authorityInfoAccess=OCSP;URI:${web}/ocsp/ac`] });
issue('ocsprevocada', 'ac', { extra: [`authorityInfoAccess=OCSP;URI:${web}/ocsp/ac`] });
issue('caducada', 'ac', { from: -300, to: -30, extra: [listAt('ac')] });
issue('caducadarevocada', 'ac', { from: -300, to: -30, extra: [listAt('ac')] });
issue('sinred', 'ac', { extra: ['crlDistributionPoints=URI:http://127.0.0.1:9/no.crl'] });
issue('lenta', 'ac', { extra: [listAt('ac', 'slow')] });
issue('muda', 'ac');
issue('demala', 'acmala', { extra: [listAt('acmala')] });
/* The attacker's: nobody trusts its root, and it has an address for everything. */
issue('falsa', 'falsa', { ca: true, from: -1000, to: 1000 });
issue('trampa', 'falsa', { extra: [listAt('falsa'), `authorityInfoAccess=caIssuers;URI:${web}/aia/falsa.der,OCSP;URI:${web}/ocsp/falsa`] });

revoke('revocada', 'ac', -20);
revoke('ocsprevocada', 'ac', -15);
revoke('caducadarevocada', 'ac', -60);
revoke('acmala', 'raiz', -10);
for (const issuer of ['raiz', 'ac', 'acmala', 'falsa']) {
  fs.writeFileSync(at('ca.cnf'), fs.readFileSync(at('ca.cnf'), 'utf8').replace(/database=.*/, `database=${issuer}.txt`));
  list(issuer);
}
const der = (name) => fs.readFileSync(at(`${name}.der`));
/** Runs the program without blocking the web server it asks. */
const ask = async (command, names, days = -100) => {
  const time = `${new Date(Date.now() + days * 86400000).toISOString().slice(0, 19)}Z`;
  const run = promisify(execFile)(signer, [command, time], { timeout: 60000 });
  run.child.stdin.end(names.map((name) => der(name).toString('base64')).join('\n'));
  const { stdout, stderr, code } = await run.catch((error) => error);
  assert.ok(stdout, `No answer: ${code} ${stderr}`);
  const answer = JSON.parse(stdout);
  assert.ok(!answer.error, stdout);
  return answer;
};
const dayOf = (days) => stamp(days).replace(/^(\d{4})(\d\d)(\d\d).*/, '$1-$2-$3');

let failed = 0;
const check = async (name, body) => {
  hits.length = 0;
  const start = Date.now();
  try {
    await body();
    console.log('ok   ', name, `${Date.now() - start} ms`, hits.join(' '));
  } catch (error) {
    failed++;
    console.log('FAIL ', name, `${Date.now() - start} ms`, hits.join(' '), '\n', error.message);
  }
};
const statuses = (answer) => answer.certificates.map(({ status }) => status);

const thumbprint = openssl('x509', '-in', 'raiz.crt', '-noout', '-fingerprint', '-sha1').toString().trim().split('=')[1].replaceAll(':', '');
execFileSync('certutil', ['-f', '-addstore', 'Root', at('raiz.crt')], { stdio: 'pipe' });
try {
  await check('the test would notice: .NET itself downloads the issuer of a stranger', async () => {
    await promisify(execFile)('powershell', ['-NoProfile', '-Command', `$c = New-Object System.Security.Cryptography.X509Certificates.X509Chain; $c.ChainPolicy.RevocationMode = 'NoCheck'; $c.Build((New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 '${at('trampa.der')}'))`]);
    assert.deepEqual(hits, ['/aia/falsa.der']);
  });
  await check('trust: a stranger gets no visit', async () => {
    issue('trampa2', 'falsa', { extra: [listAt('falsa'), `authorityInfoAccess=caIssuers;URI:${web}/aia2/falsa.der,OCSP;URI:${web}/ocsp/falsa`] });
    for (const names of [['trampa2'], ['trampa2', 'falsa']]) assert.equal((await ask('trust', names)).trusted, false);
    await pause(1000);
    assert.deepEqual(hits, []);
  });
  await check('revocation: a stranger gets no visit', async () => {
    for (const names of [['trampa2'], ['trampa2', 'falsa'], ['trampa2', 'falsa', 'ac', 'raiz']])
      assert.deepEqual(await ask('revocation', names), { trusted: false, certificates: [] });
    await pause(1000);
    assert.deepEqual(hits, []);
  });
  await check('trust: known issuer, nothing asked', async () => {
    const answer = await ask('trust', ['buena', 'ac']);
    assert.equal(answer.trusted, true, JSON.stringify(answer.problems));
    assert.equal(answer.chain.length, 3);
    assert.deepEqual(hits, []);
  });
  await check('trust: before the certificate existed', async () => {
    const answer = await ask('trust', ['buena', 'ac'], -400);
    assert.deepEqual([answer.trusted, answer.problems], [false, ['NotTimeValid']]);
  });
  await check('good, by list', async () => {
    assert.deepEqual(statuses(await ask('revocation', ['buena', 'ac'])), ['good', 'good']);
  });
  for (const [how, name, days] of [['list', 'revocada', -20], ['OCSP', 'ocsprevocada', -15]])
    for (const signed of [-100, -5])
      await check(`revoked, by ${how}, signed ${signed} days ago`, async () => {
        const [first] = (await ask('revocation', [name, 'ac'], signed)).certificates;
        assert.equal(first.status, 'revoked');
        assert.equal(first.date?.slice(0, 10), dayOf(days));
      });
  await check('good, by OCSP', async () => {
    assert.deepEqual(statuses(await ask('revocation', ['ocspbuena', 'ac'])), ['good', 'good']);
    assert.ok(hits.some((url) => url.startsWith('/ocsp/ac')));
  });
  await check('expired since, and revoked before that', async () => {
    const [first] = (await ask('revocation', ['caducadarevocada', 'ac'])).certificates;
    assert.equal(first.status, 'revoked');
    assert.equal(first.date?.slice(0, 10), dayOf(-60));
  });
  await check('expired since, never revoked', async () => {
    assert.notEqual(statuses(await ask('revocation', ['caducada', 'ac']))[0], 'revoked');
  });
  await check('its authority was revoked', async () => {
    const answer = await ask('revocation', ['demala', 'acmala']);
    assert.ok(answer.certificates.some((c) => c.status === 'revoked' && c.date?.startsWith(dayOf(-10))), JSON.stringify(answer));
  });
  for (const name of ['sinred', 'lenta', 'muda'])
    await check(`unknown: ${name}`, async () => {
      const start = Date.now();
      assert.equal(statuses(await ask('revocation', [name, 'ac']))[0], 'unknown');
      assert.ok(Date.now() - start < 20000);
    });
} finally {
  execFileSync('certutil', ['-delstore', 'Root', thumbprint], { stdio: 'pipe' });
  server.closeAllConnections();
  server.close();
  fs.rmSync(work, { recursive: true, force: true });
}
if (failed) {
  console.log(`${failed} FAILED`);
  process.exit(1);
}
console.log('all ok');
