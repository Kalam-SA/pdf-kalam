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
