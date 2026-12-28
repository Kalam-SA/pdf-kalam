// Signing with the certificates installed in Windows. On Linux, Mono's store stands in for the
// one in Windows and runs the same PDF_KALAM-firma.exe that ships.
// node tests/windows-certificates.mjs   (needs openssl, mono and mcs; run npm run build:signer first)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const fromApp = createRequire(path.join(root, 'app/package.json'));
const { _electron } = fromApp('@playwright/test');
const { PDFDocument } = fromApp('pdf-lib');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-win-'));
const shots = process.env.SHOTS;
const step = (name) => console.log('ok  ', name);
const run = (command, ...args) =>
  execFileSync(command, args, { cwd: work, stdio: 'pipe', env: { ...process.env, XDG_CONFIG_HOME: work } });

/* Made-up certificates: one to sign with, one that has expired, and one that may not sign. */
run('openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '30', '-subj', '/C=ES/CN=AC de prueba');
const certificate = (name, subject, usage, dates) => {
  fs.writeFileSync(path.join(work, 'ext.cnf'), `keyUsage=critical,${usage}\n`);
  run('openssl', 'req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-utf8', '-subj', `/C=ES/CN=${subject}`);
  run('openssl', 'x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', ...dates, '-extfile', 'ext.cnf', '-out', `${name}.crt`);
  run('openssl', 'pkcs12', '-export', '-legacy', '-inkey', `${name}.key`, '-in', `${name}.crt`, '-out', `${name}.pfx`, '-passout', 'pass:abc');
  run('mono', 'install.exe', `${name}.pfx`, 'abc');
};
run('mcs', '-out:install.exe', path.join(root, 'tests/helpers/install-certificate.cs'));
certificate('vale', 'APODERADO FICTICIO MUÑOZ - 00000000T', 'digitalSignature,nonRepudiation', ['-days', '30']);
certificate('viejo', 'CADUCADO', 'digitalSignature', ['-days', '-1']);
certificate('cifra', 'SOLO CIFRADO', 'keyEncipherment', ['-days', '30']);

const source = await PDFDocument.create();
source.addPage([595, 842]).drawText('Contrato de prueba', { x: 60, y: 760, size: 24 });
const file = path.join(work, 'contrato.pdf');
fs.writeFileSync(file, await source.save());

const open = async (signer, pdf = file) => {
  const app = await _electron.launch({
    executablePath: createRequire(path.join(root, 'package.json'))('electron'),
    args: [process.env.PDF_KALAM_APP || root, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), pdf],
    env: { ...process.env, XDG_CONFIG_HOME: work, PDF_KALAM_DATA: path.join(work, 'datos'), PDF_KALAM_SPLASH: '0', PDF_KALAM_SIGNER: JSON.stringify(signer) },
  });
  const page = app.windows().find((w) => w.url().startsWith('app:')) || (await app.waitForEvent('window'));
  await page.waitForFunction((name) => document.title.startsWith(name), path.basename(pdf, '.pdf'));
  return { app, page };
};
const beginSigning = async (page) => {
  const more = page.getByRole('button', { name: 'Ver más' });
  await more.or(page.getByRole('button', { name: /^Usar un certificado/ })).first().waitFor();
  if (await more.count()) await more.click();
  await page.getByRole('button', { name: /^Usar un certificado/ }).first().click();
  await page.getByRole('button', { name: /^Firmar digitalmente/ }).first().click();
  const box = await page.locator('.page-surface, .page, canvas').first().boundingBox();
  const at = { x: box.x + box.width * 0.2, y: box.y + box.height * 0.45 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 260, at.y + 80, { steps: 6 });
  await page.mouse.up();
  await page.getByText('Elige un certificado digital').first().waitFor();
};
const confirm = async (page) => {
  await page.getByText(/Windows firma con el certificado/).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/win-certificados.png` });
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: 'Firmar', exact: true }).click();
};

const signer = process.env.PDF_KALAM_FIRMA || path.join(root, 'build/signer/PDF_KALAM-firma.exe');
const { app, page } = await open(['mono', signer]);
await beginSigning(page);
assert.ok(await page.getByLabel('Usar un certificado instalado en Windows').isChecked(), 'offered first');
await page.getByText(/Windows firma con el certificado/).waitFor();
const names = await page.getByLabel('Certificado', { exact: true }).locator('option').allTextContents();
assert.equal(names.length, 1, names.join());
assert.match(names[0], /^APODERADO FICTICIO MUÑOZ - 00000000T \(válido hasta el /);
step('lists only the certificates that can sign now');
await confirm(page);
await page.getByText('Firmado. Guarda el PDF para conservar la firma.').first().waitFor();
const signed = path.join(work, 'firmado.pdf');
await app.evaluate(({ dialog }, filePath) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath });
}, signed);
await page.keyboard.press('Control+Shift+S');
await page.waitForFunction(() => document.title.startsWith('firmado'));
await page.waitForTimeout(500);
if (shots) {
  await page.screenshot({ path: `${shots}/win-firmado.png` });
  fs.copyFileSync(signed, path.join(shots, 'win-firmado.pdf'));
}
const report = run('pdfsig', '-nocert', signed).toString();
assert.match(report, /Signature is Valid/);
assert.match(report, /ETSI\.CAdES\.detached/);
assert.match(report, /APODERADO FICTICIO/);
step('signs with it, and pdfsig finds the signature valid');

/* Whether the signer is to be believed is for Windows to say. */
await page.getByText('La firma es válida, pero no se ha podido comprobar la identidad del firmante en este equipo.').waitFor();
await page.getByRole('button', { name: 'Panel de firmas' }).click();
await page.locator('.signature-details summary').click();
await page.getByText(/^Windows no reconoce a la autoridad que emitió el certificado \(.*AC de prueba.*\)\.$/).waitFor();
if (shots) await page.screenshot({ path: `${shots}/win-emisor-desconocido.png` });
step('says when Windows does not know the issuer');
run('mono', 'install.exe', 'ca.crt');
await page.getByRole('button', { name: 'Validar todas', exact: true }).click();
await page.locator('.signature-bar').getByText('Firmado: la firma es válida.').waitFor();
if (shots) await page.screenshot({ path: `${shots}/win-valida.png` });
step('and says the signature is valid when Windows trusts it');
await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].destroy());
await app.close().catch(() => {});

/* A signed PDF changed by other means. */
const altered = path.join(work, 'alterado.pdf');
const content = fs.readFileSync(signed);
content[content.indexOf('/MediaBox') + 1] ^= 1; // Inside what was signed.
fs.writeFileSync(altered, content);
{
  const { app, page } = await open(['mono', signer], altered);
  await page.locator('.signature-bar').getByText('Al menos una firma no es válida: el documento se ha alterado o dañado después de firmarlo.').waitFor();
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].destroy());
  await app.close().catch(() => {});
}
step('says when the document was altered');

/* The signing program has gone. */
{
  const { app, page } = await open([path.join(work, 'no-esta.exe')], signed);
  await page.getByRole('button', { name: 'Panel de firmas' }).click();
  await page.locator('.signature-details summary').click();
  await page.getByText(/Falta el programa de firma/).waitFor();
  await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].destroy());
  await app.close().catch(() => {});
}
step('says when the signing program is missing');

/* The certificate's keeper says no. */
const [{ certificate: der, thumbprint }] = JSON.parse(run('mono', signer, 'list').toString()).certificates.filter((c) => !Buffer.from(c.certificate, 'base64').includes('CADUCADO'));
const refuse = path.join(work, 'refuse.cjs');
fs.writeFileSync(
  refuse,
  `const [command] = process.argv.slice(2);
  const answers = { list: { certificates: [{ thumbprint: ${JSON.stringify(thumbprint)}, key: 'RSA', certificate: ${JSON.stringify(der)} }] }, chain: { chain: [] }, sign: { error: { code: process.env.REFUSAL, hresult: '0x80090010', message: 'x' } } };
  console.log(JSON.stringify(answers[command]));`,
);
for (const [code, message] of [
  ['cancelled', 'Se ha cancelado la firma.'],
  ['denied', 'Windows no ha permitido usar este certificado. Si lo gestiona Redtrust'],
]) {
  const again = await open(['env', `REFUSAL=${code}`, process.execPath, refuse]);
  await beginSigning(again.page);
  await confirm(again.page);
  await again.page.getByText(message).first().waitFor();
  assert.equal(await again.page.getByText('Firmado. Guarda').count(), 0);
  await again.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0].destroy());
  await again.app.close().catch(() => {});
}
step('explains a refusal, and leaves the PDF unsigned');
fs.rmSync(work, { recursive: true, force: true });
