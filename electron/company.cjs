// What a company puts of its own in its copies of the program: its name, its brand, and how its
// people sign in. It is a folder called `empresa`, packed into the program when it is built (see
// scripts/dist.mjs) and never in the public repository. Without it there is no sign-in, and the
// program is the one anybody can build.
//
// empresa/empresa.json, where everything is optional:
//   { "name": "…",
//     "signIn": { "tenantId": "…", "clientId": "…", "offlineDays": 15 } }
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

/** Only a program that is not packed takes the folder from outside: in the others it cannot be changed. */
const folder = app.isPackaged
  ? path.join(process.resourcesPath, 'empresa')
  : process.env.PDF_KALAM_COMPANY || null;

/**
 * The settings, or {} when the program carries none. A file that is there but cannot be read is an
 * error, not a program without sign-in.
 */
function read() {
  if (!folder) return {};
  let text;
  try {
    text = fs.readFileSync(path.join(folder, 'empresa.json'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  return JSON.parse(text.replace(/^\ufeff/, ''));
}

let company = {};
/** Why the settings could not be read: the program then refuses to open (see signin.cjs). */
let problem = null;
try {
  company = read();
  if (!company || typeof company !== 'object' || Array.isArray(company)) throw new Error('empresa.json');
} catch (error) {
  company = {};
  problem = error;
}
module.exports = { company, folder, problem };
