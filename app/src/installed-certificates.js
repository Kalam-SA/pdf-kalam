/**
 * The certificates installed in Windows, as digital IDs, and the authorities Windows trusts. Their private keys stay where they are:
 * `privateKey.sign` asks Windows for each signature (see electron/certificates.cjs).
 */
import { call } from './bridge.js';

const bytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

export const canUseInstalled = () => Boolean(globalThis.desktop?.installedCertificates);

/** Resolves to `[{ thumbprint, key, certificate }]`, the certificate in DER. */
export async function installedCertificates() {
  const list = await call(globalThis.desktop.certificates());
  return list.map((entry) => ({ ...entry, certificate: bytes(entry.certificate) }));
}

/** The identity signPdf takes. */
export async function installedIdentity({ thumbprint, key, certificate }) {
  // Without its issuers a signature is still valid; readers then look for them themselves.
  const chain = await call(globalThis.desktop.certificateChain(thumbprint)).catch(() => []);
  return {
    certificate,
    chain: chain.map(bytes),
    privateKey: {
      algorithm:
        key === 'RSA'
          ? { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } }
          : { name: 'ECDSA', namedCurve: key },
      sign: (hash, data) => call(globalThis.desktop.signWithCertificate(thumbprint, hash, data)),
    },
  };
}

const trusted = new Map();
/**
 * What Windows makes of a signer's certificate at the time of signing, with the certificates that
 * may lead to its issuer: `{ trusted, problems, chain }`, the chain in DER. For verifySignatures.
 */
export async function windowsTrust(certificate, others, time) {
  const at = `${time.toISOString().slice(0, 19)}Z`;
  // A PDF is checked again after each change; only a yes is kept, since a no may be mended.
  const key = `${at} ${certificate.join()}`;
  if (!trusted.has(key)) {
    const answer = await call(globalThis.desktop.certificateTrust([certificate, ...others], at));
    const result = { ...answer, chain: answer.chain.map(bytes) };
    if (!result.trusted) return result;
    trusted.set(key, result);
  }
  return trusted.get(key);
}

const asked = new Map();
/**
 * What the issuers say of the certificates from a signer's to the root, which is left out:
 * `{ trusted, certificates: [{ status: 'good' | 'revoked' | 'unknown', date }] }`, or `{ off }`
 * when Settings says not to ask. Windows asks them. For checkRevocations.
 */
export async function windowsRevocation(certificate, others, time) {
  const at = `${time.toISOString().slice(0, 19)}Z`;
  const key = `${at} ${certificate.join()}`;
  // A PDF is checked again after each change: what was answered serves for a while.
  const known = asked.get(key);
  if (known && Date.now() < known.until && (await call(globalThis.desktop.checksRevocation())))
    return known.answer;
  const answer = await call(globalThis.desktop.certificateRevocation([certificate, ...others], at));
  const settled = answer.certificates?.every(({ status }) => status !== 'unknown');
  if (!answer.off) asked.set(key, { answer, until: Date.now() + (settled ? 3600000 : 60000) });
  return answer;
}
/** The next check asks again those who did not answer. */
export function askAgain() {
  for (const [key, { answer }] of asked)
    if (answer.certificates.some(({ status }) => status === 'unknown')) asked.delete(key);
}
