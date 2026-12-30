// Makes release/PDF_KALAM-x.msi, the installer for all the people of a computer, from
// release/win-unpacked. It runs on Linux, with `wixl` (package wixl) and Mono's compiler.
//   node scripts/msi.mjs
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const from = path.join(root, 'release/win-unpacked');
const version = process.env.PDF_KALAM_VERSION || JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const out = path.join(root, `release/PDF_KALAM-${version}.msi`);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-kalam-msi-'));

const NAME = 'PDF Kalam';
const EXE = `${NAME}.exe`;
/** The same in every version, for ever: it is how Windows knows that one replaces another. */
const UPGRADE = '6C0D5E0B-6B0C-4B0E-9C0B-9A3F5D1E7A42';
const PROGID = 'PDFKalam.pdf';
const DEFAULTS = 'resources\\predeterminada.xml';
const POLICY = 'Software\\Policies\\Microsoft\\Windows\\System';
const POLICY_NAME = 'DefaultAssociationsConfiguration';

const xml = (text) => String(text).replace(/[&<>"]/g, (one) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[one]);
const hash = (text) => createHash('sha1').update(text).digest('hex');
/** Always the same for the same thing, as Windows Installer asks. */
const guid = (text) => {
  const h = hash(`${UPGRADE}/${text}`).toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-A${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const id = (kind, text) => `${kind}${hash(text).slice(0, 24)}`;

const checker = path.join(work, 'abierto.exe');
execFileSync('mcs', ['-optimize+', '-target:winexe', '-r:System.Windows.Forms.dll', `-out:${checker}`, path.join(root, 'installer/PDF_KALAM-abierto.cs')], { stdio: 'inherit' });
// Tells the program that it is installed: each person's data go to their own profile (main.cjs).
const mark = path.join(work, 'instalado');
fs.writeFileSync(mark, 'PDF Kalam\n');

const components = [];
const conditions = []; // [component, condition]
const component = (key, inside, { condition } = {}) => {
  const name = id('c', key);
  components.push(name);
  if (condition) conditions.push([name, condition]);
  return `<Component Id="${name}" Guid="${guid(key)}" Win64="yes">${inside}</Component>`;
};
const file = (relative, source) =>
  component(relative, `<File Id="${relative === EXE ? 'program' : id('f', relative)}" Name="${xml(path.basename(relative))}" Source="${xml(source)}" KeyPath="yes"/>`);
const extra = { resources: [file('resources/instalado', mark), file('resources/predeterminada.xml', path.join(root, 'build/predeterminada.xml'))] };
const folder = (relative) =>
  fs
    .readdirSync(path.join(from, relative), { withFileTypes: true })
    .map((entry) => {
      const one = relative ? `${relative}/${entry.name}` : entry.name;
      return entry.isDirectory()
        ? `<Directory Id="${id('d', one)}" Name="${xml(entry.name)}">${folder(one)}</Directory>`
        : file(one, path.join(from, one));
    })
    .concat(extra[relative] || [])
    .join('\n');

const value = (key, name, text, more = '') =>
  `<RegistryValue Root="HKLM" Key="${xml(key)}" ${name ? `Name="${xml(name)}"` : ''} Type="string" Value="${xml(text)}" ${more}/>`;
const exe = '[INSTALLFOLDER]' + EXE;
const files = folder('');
// Among the programs that open PDF files, in "Open with" and in the Settings of Windows.
const registered = component(
  'registered',
  [
    value(`Software\\Classes\\${PROGID}`, '', 'Documento PDF', 'KeyPath="yes"'),
    value(`Software\\Classes\\${PROGID}\\DefaultIcon`, '', `${exe},0`),
    value(`Software\\Classes\\${PROGID}\\shell\\open\\command`, '', `"${exe}" "%1"`),
    value('Software\\Classes\\.pdf\\OpenWithProgids', PROGID, ''),
    value(`Software\\${NAME}\\Capabilities`, 'ApplicationName', NAME),
    value(`Software\\${NAME}\\Capabilities`, 'ApplicationDescription', 'Leer, imprimir, editar y firmar PDF'),
    value(`Software\\${NAME}\\Capabilities`, 'ApplicationIcon', `${exe},0`),
    value(`Software\\${NAME}\\Capabilities\\FileAssociations`, '.pdf', PROGID),
    value('Software\\RegisteredApplications', NAME, `Software\\${NAME}\\Capabilities`),
  ].join('\n'),
);
// PREDETERMINADA=1: PDF files open with this program, through the policy of Windows, at each person's
// next sign-in. A policy that points to another file is somebody else's and stays. Updates keep it.
const policy = component('policy', value(POLICY, POLICY_NAME, `[INSTALLFOLDER]${DEFAULTS}`, 'KeyPath="yes"'), {
  condition: `(PREDETERMINADA AND NOT POLITICA) OR POLITICA ~>> "${NAME}\\${DEFAULTS}"`,
});
const shortcut = (key, directory) =>
  component(
    key,
    `<Shortcut Id="${key}" Directory="${directory}" Name="${NAME}" Target="[INSTALLFOLDER]${EXE}" WorkingDirectory="INSTALLFOLDER" Icon="icon.ico"/>` +
      value(`Software\\${NAME}`, key, '1', 'KeyPath="yes"'),
  );
const shortcuts = [shortcut('StartMenu', 'ProgramMenuFolder'), shortcut('Desktop', 'DesktopFolder')].join('\n');

const source = `<?xml version="1.0" encoding="utf-8"?>
<Wix xmlns="http://schemas.microsoft.com/wix/2006/wi">
  <Product Id="*" Name="${NAME}" Language="3082" Codepage="1252" Version="${version}" Manufacturer="Grupo Kalam" UpgradeCode="${UPGRADE}">
    <Package InstallerVersion="500" Compressed="yes" InstallScope="perMachine" Languages="3082" SummaryCodepage="1252" Description="${NAME} ${version}"/>
    <MediaTemplate EmbedCab="yes"/>
    <Upgrade Id="${UPGRADE}">
      <UpgradeVersion Minimum="0.0.0" IncludeMinimum="yes" Maximum="${version}" IncludeMaximum="yes" Property="ANTERIOR"/>
      <UpgradeVersion Minimum="${version}" IncludeMinimum="no" OnlyDetect="yes" Property="POSTERIOR"/>
    </Upgrade>
    <Icon Id="icon.ico" SourceFile="${xml(path.join(root, 'build/icon.ico'))}"/>
    <Property Id="ARPPRODUCTICON" Value="icon.ico"/>
    <Property Id="ARPNOMODIFY" Value="1"/>
    <Property Id="ARPNOREPAIR" Value="1"/>
    <Property Id="REINSTALLMODE" Value="amus"/>
    <!-- Never closes programs by itself. -->
    <Property Id="MSIRESTARTMANAGERCONTROL" Value="Disable"/>
    <Property Id="PREDETERMINADA" Secure="yes"/>
    <Property Id="POLITICA" Secure="yes">
      <RegistrySearch Id="politica" Root="HKLM" Key="${POLICY}" Name="${POLICY_NAME}" Type="raw" Win64="yes"/>
    </Property>
    <Binary Id="abierto" SourceFile="${xml(checker)}"/>
    <InstallExecuteSequence>
      <RemoveExistingProducts After="InstallInitialize"/>
    </InstallExecuteSequence>
    <Directory Id="TARGETDIR" Name="SourceDir">
      <Directory Id="ProgramFiles64Folder">
        <Directory Id="INSTALLFOLDER" Name="${NAME}">
${files}
${registered}
${policy}
${shortcuts}
        </Directory>
      </Directory>
      <Directory Id="ProgramMenuFolder"/>
      <Directory Id="DesktopFolder"/>
    </Directory>
    <Feature Id="Todo" Level="1" Title="${NAME}">
      ${components.map((one) => `<ComponentRef Id="${one}"/>`).join('\n      ')}
    </Feature>
  </Product>
</Wix>
`;
const wxs = path.join(work, 'pdf-kalam.wxs');
fs.writeFileSync(wxs, source);
fs.rmSync(out, { force: true });
execFileSync('wixl', ['-a', 'x64', '-o', out, wxs], { stdio: 'inherit' });
// What wixl has no words for goes in its tables.
const table = (...queries) => execFileSync('msibuild', [out, ...queries.flatMap((one) => ['-q', one])], { stdio: 'inherit' });
table(
  ...conditions.map(([name, condition]) => `UPDATE \`Component\` SET \`Condition\` = '${condition}' WHERE \`Component\` = '${name}'`),
  // An older version does not go over a newer one.
  "INSERT INTO `CustomAction` (`Action`, `Type`, `Target`) VALUES ('HayPosterior', 19, 'Ya hay instalada una version mas nueva de PDF Kalam.')",
  "INSERT INTO `InstallExecuteSequence` (`Action`, `Condition`, `Sequence`) VALUES ('HayPosterior', 'POSTERIOR', 30)",
  // Stops with an error, before touching anything, when the program is open. Type 2: an .exe carried inside.
  `INSERT INTO \`CustomAction\` (\`Action\`, \`Type\`, \`Source\`, \`Target\`) VALUES ('Abierto', 2, 'abierto', '"[INSTALLFOLDER]." [UILevel]')`,
  "INSERT INTO `InstallExecuteSequence` (`Action`, `Condition`, `Sequence`) VALUES ('Abierto', 'NOT UPGRADINGPRODUCTCODE', 1450)",
  "UPDATE `Property` SET `Value` = 'ANTERIOR;POSTERIOR;PREDETERMINADA;POLITICA' WHERE `Property` = 'SecureCustomProperties'",
);
fs.rmSync(work, { recursive: true });
console.log(path.relative(root, out));
