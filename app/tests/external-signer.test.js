import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { createSelfSignedId, signPdf, verifySignatures } from '../src/core/digital-signature.js';

/** A key that stays elsewhere, as one in the Windows store does: only its answers come back. */
const kept = ({ privateKey, ...rest }) => ({
  ...rest,
  privateKey: {
    algorithm:
      privateKey.algorithm.name === 'ECDSA'
        ? { name: 'ECDSA', namedCurve: privateKey.algorithm.namedCurve }
        : { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
    sign: async (hash, data) =>
      new Uint8Array(
        await crypto.subtle.sign({ name: privateKey.algorithm.name, hash }, privateKey, data),
      ),
  },
});

describe('signing with a key kept elsewhere', () => {
  it.each(['RSA-2048', 'P-256'])('makes a valid signature with %s', async (keyType) => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const identity = kept(await createSelfSignedId({ name: 'Apoderado ficticio', keyType }));
    const signed = await signPdf(await doc.save(), identity, {});
    const [report] = await verifySignatures(signed);
    expect(report.status).toBe('valid-unknown-identity');
    expect(report.signer.name).toBe('Apoderado ficticio');
  });
  it('passes on a refusal', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const identity = kept(await createSelfSignedId({ name: 'Apoderado ficticio', keyType: 'P-256' }));
    identity.privateKey.sign = async () => {
      throw Object.assign(new Error('No.'), { code: 'denied' });
    };
    await expect(signPdf(await doc.save(), identity, {})).rejects.toMatchObject({ code: 'denied' });
  });

  it.each([
    [{ trusted: true, problems: [] }, 'valid', []],
    [
      { trusted: false, problems: ['PartialChain'] },
      'valid-unknown-identity',
      [expect.stringMatching(/^Windows does not recognize the authority .*Apoderado ficticio/)],
    ],
    [
      { trusted: false, problems: ['UntrustedRoot', 'Revoked'] },
      'valid-unknown-identity',
      ['Windows distrusts this certificate or its issuer.'],
    ],
  ])('takes the word of the system about the signer: %o', async (answer, status, warnings) => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const signed = await signPdf(await doc.save(), await createSelfSignedId({ name: 'Apoderado ficticio' }));
    const [report] = await verifySignatures(signed, {
      systemTrust: async (certificate) => ({ ...answer, chain: [certificate] }),
    });
    expect(report.status).toBe(status);
    expect(report.warnings).toEqual(warnings);
    // An altered document is never valid, whoever signed it.
    signed[20] ^= 1;
    const [altered] = await verifySignatures(signed, {
      systemTrust: async (certificate) => ({ trusted: true, problems: [], chain: [certificate] }),
    });
    expect(altered?.status ?? 'invalid').toBe('invalid');
  });
  it('still checks the signature when the system does not answer', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const signed = await signPdf(await doc.save(), await createSelfSignedId({ name: 'Apoderado ficticio' }));
    const [report] = await verifySignatures(signed, {
      systemTrust: async () => {
        throw new Error('No.');
      },
    });
    expect(report.status).toBe('valid-unknown-identity');
    expect(report.warnings).toEqual(['Windows could not check the certificate: No.']);
  });
});
