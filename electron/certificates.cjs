// The certificates installed in Windows, through signer/PDF_KALAM-firma.cs. Whoever holds the
// private key (Windows, a smart card, an agent such as Redtrust's) does the signing; the key is
// never read here.
const { app } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { t } = require('./messages.cjs');

const REASONS = {
  cancelled: 'Signing was cancelled.',
  denied:
    'Windows did not allow this certificate to be used. If it is managed with Redtrust, ask its administrator to allow PDF Kalam (PDF_KALAM-firma.exe).',
  'no-key':
    'The private key of this certificate is not available. Check that the program that manages it is running and connected.',
  algorithm: 'The program that manages this certificate cannot sign with SHA-256.',
  mismatch: 'The signature received does not match the certificate, so it was not used.',
  'not-found': 'This certificate is no longer installed in Windows.',
};
const fail = (code, message) => Object.assign(new Error(message), { code });

/** The signing program, as a command. Tests on other systems name their own. */
function program() {
  if (!app.isPackaged && process.env.PDF_KALAM_SIGNER) return JSON.parse(process.env.PDF_KALAM_SIGNER);
  if (process.platform !== 'win32') return null;
  const folder = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'build', 'signer');
  return [path.join(folder, 'PDF_KALAM-firma.exe')];
}

/** `patience`: a person may be typing a PIN or giving a reason, so signing waits longer. */
function run(args, { input = '', patience = 30000 } = {}) {
  const [command, ...before] = program();
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...before, ...args], { windowsHide: false, timeout: patience });
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stdin.on('error', () => {}); // It may answer without reading.
    child.on('error', (error) =>
      reject(
        fail(
          'failed',
          error.code === 'ENOENT'
            ? t('The signing program (PDF_KALAM-firma.exe) is missing. Close every PDF Kalam window and open it again. If this keeps happening, check whether the antivirus has removed it.')
            : t('The signing program could not be started ({0}).', error.code || error.message),
        ),
      ),
    );
    child.on('close', (_exit, signal) => {
      let answer;
      try {
        answer = JSON.parse(Buffer.concat(output).toString('utf8'));
      } catch {
        return reject(
          signal
            ? fail('failed', t('Windows took too long to answer. Try again.'))
            : fail('failed', t('Windows could not use this certificate ({0}).', _exit)),
        );
      }
      if (!answer.error) return resolve(answer);
      const { code, hresult, message } = answer.error;
      reject(
        fail(
          code,
          REASONS[code]
            ? t(REASONS[code])
            : t('Windows could not use this certificate ({0}).', `${message.trim()} ${hresult}`),
        ),
      );
    });
    child.stdin.end(input);
  });
}

const thumbprintOf = (value) => {
  if (!/^[0-9a-f]{40}$/i.test(value)) throw new Error('Refused.');
  return value;
};
/** The signer's certificate, those that may lead to its issuer, and a time: from the page. */
const ask = (command, certificates, time) => {
  if (
    !Array.isArray(certificates) ||
    !certificates.length ||
    certificates.length > 64 ||
    !certificates.every((der) => der instanceof Uint8Array && der.length < 65536) ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(time)
  )
    throw new Error('Refused.');
  return run([command, time], {
    input: certificates.map((der) => Buffer.from(der).toString('base64')).join('\n'),
  });
};
module.exports = {
  available: () => Boolean(program()),
  /** The full name of the person signed in to Windows, or ''. */
  person: async () => (await run(['person'], { patience: 10000 })).name,
  list: async () => (await run(['list'])).certificates,
  chain: async (thumbprint) => (await run(['chain', thumbprintOf(thumbprint)])).chain,
  /** Whether Windows trusts `certificates[0]`, as it does for a signature made at `time`. */
  trust: async (certificates, time) => ask('trust', certificates, time),
  /** Whether its issuers have revoked it. Windows asks them, over the network. */
  revocation: async (certificates, time) => ask('revocation', certificates, time),
  sign: async (thumbprint, hash, data) => {
    // What a PDF signature signs is a short list of attributes, never the document itself.
    if (!['SHA-256', 'SHA-384', 'SHA-512'].includes(hash) || !(data instanceof Uint8Array) || data.length > 65536)
      throw new Error('Refused.');
    const { signature } = await run(['sign', thumbprintOf(thumbprint), hash], {
      input: Buffer.from(data).toString('base64'),
      patience: 300000,
    });
    return new Uint8Array(Buffer.from(signature, 'base64'));
  },
};
