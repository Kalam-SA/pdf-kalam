import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  checkRevocations,
  createSelfSignedId,
  signPdf,
  verifySignatures,
} from '../src/core/digital-signature.js';
import { signatureSummary } from '../src/signatures-panel.js';

const now = new Date();
const daysAgo = (days) => new Date(now - days * 86400000);
const systemTrust = async (certificate) => ({ trusted: true, problems: [], chain: [certificate] });
const sign = async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const signed = await signPdf(await doc.save(), await createSelfSignedId({ name: 'Ficticio' }));
  const [report] = await verifySignatures(signed, { systemTrust });
  expect(report.status).toBe('valid');
  return report;
};
const TSA = { der: new Uint8Array([9]), extensions: { extKeyUsage: ['1.3.6.1.5.5.7.3.8'] } };
const stamped = (time, certificate = TSA) => ({
  timestamp: { valid: true, time, certificate, certificates: [certificate] },
});
/** The answer for the signer; the timestamp authority is `tsa`. */
const check = async (report, answer, { tsa = 'good', trust = systemTrust } = {}) => {
  const [checked] = await checkRevocations([report], {
    now,
    systemTrust: trust,
    systemRevocation: async (der) =>
      der === TSA.der ? { trusted: true, certificates: [{ status: tsa }] } : answer,
  });
  return checked;
};
const revoked = (date) => ({ trusted: true, certificates: [{ status: 'good' }, { status: 'revoked', date }] });

it('keeps a signature valid when its certificate is good, unknown, or not asked about', async () => {
  const report = await sign();
  for (const [answer, state, text] of [
    [{ certificates: [{ status: 'good' }] }, 'good', /^Not revoked/],
    [{ certificates: [{ status: 'good' }, { status: 'unknown' }] }, 'unknown', /did not answer/],
    [{ certificates: [] }, 'unknown', /did not answer/],
    [{ off: true }, 'off', /turned off/],
  ]) {
    const checked = await check(report, answer);
    expect([checked.status, checked.revocationState]).toEqual(['valid', state]);
    expect(checked.revocation).toMatch(text);
  }
  const [failed] = await checkRevocations([report], {
    systemTrust,
    systemRevocation: async () => {
      throw new Error('No.');
    },
  });
  expect([failed.status, failed.revocationState, failed.revocation]).toEqual(['valid', 'unknown', 'Not checked: No.']);
  const expired = await check({ ...report, certificateExpired: true }, { certificates: [{ status: 'good' }] });
  expect([expired.status, expired.revocationState]).toEqual(['valid', 'unknown']);
});

it('weighs a revocation against the time of signing', async () => {
  const report = { ...(await sign()), signingTime: daysAgo(10) };
  const status = async (...args) => (await check(...args)).status;
  expect(await status(report, revoked(daysAgo(20)))).toBe('revoked');
  expect(await status(report, revoked(undefined))).toBe('revoked');
  // The signer wrote the date, so it does not prove the signature came before.
  expect(await status(report, revoked(daysAgo(5)))).toBe('revoked-later');
  const proven = { ...report, ...stamped(daysAgo(10)) };
  expect(await status(proven, revoked(daysAgo(5)))).toBe('valid');
  expect(await status(proven, revoked(daysAgo(20)))).toBe('revoked');
});

it('believes a timestamp only from an authority that Windows trusts for that', async () => {
  const report = { ...(await sign()), signingTime: daysAgo(10) };
  const later = revoked(daysAgo(5));
  const status = async (...args) => (await check(...args)).status;
  const other = { der: TSA.der, extensions: {} };
  expect(await status({ ...report, ...stamped(daysAgo(10), other) }, later)).toBe('revoked-later');
  const proven = { ...report, ...stamped(daysAgo(10)) };
  expect(await status(proven, later, { tsa: 'revoked' })).toBe('revoked-later');
  const trust = async (der) => ({ trusted: der !== TSA.der, problems: [], chain: [der] });
  expect(await status(proven, later, { trust })).toBe('revoked-later');
});

it('asks nothing about signatures that are not valid or whose issuer is unknown', async () => {
  const report = await sign();
  let asked = 0;
  const reports = [
    { ...report, status: 'modified' },
    { ...report, status: 'valid-unknown-identity', trustPath: undefined },
  ];
  const checked = await checkRevocations(reports, { systemTrust, systemRevocation: async () => asked++ });
  expect(checked).toEqual(reports);
  expect(asked).toBe(0);
});

it('says it in the bar', () => {
  const bar = (report) => signatureSummary([{ status: 'valid', ...report }]);
  expect(bar({ revocationState: 'good' })).toEqual({ tone: 'good', text: 'Signed, and the signature is valid.' });
  expect(bar({ revocationState: 'unknown' })).toEqual({
    tone: 'unknown',
    text: 'Signed, and the signature is valid. Revocation not checked.',
  });
  expect(bar({ status: 'revoked' }).tone).toBe('bad');
  expect(bar({ status: 'revoked-later' }).tone).toBe('unknown');
});
