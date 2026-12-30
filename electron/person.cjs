// Who uses the program: the name that signs their comments. This is the only place that knows
// where it comes from: the account they signed in with or, in a copy without sign-in, that of Windows.
const os = require('node:os');
const certificates = require('./certificates.cjs');
const signin = require('./signin.cjs');

/** The name of the account, known at once. */
function account() {
  const signedIn = signin.account()?.name;
  if (signedIn) return signedIn;
  if (process.env.PDF_KALAM_USER) return process.env.PDF_KALAM_USER;
  try {
    return os.userInfo().username;
  } catch {
    return ''; // An account the system does not know by name.
  }
}
let asked = null;
/** The person's full name, or that of the account when Windows does not have one. */
function fullName() {
  if (signin.account()?.name || process.env.PDF_KALAM_USER || !certificates.available()) return Promise.resolve(account());
  asked ??= certificates.person().then(
    (name) => name || account(),
    () => account(),
  );
  return asked;
}
module.exports = { account, fullName };
