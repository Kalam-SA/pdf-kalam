const [message, start, close] = ['message', 'start', 'close'].map((id) => document.getElementById(id));
window.signin.texts().then((texts) => {
  document.documentElement.lang = texts.language;
  message.textContent = texts.message;
  start.textContent = texts.signIn;
  close.textContent = texts.close;
  start.hidden = texts.broken;
  (texts.broken ? close : start).focus();
  start.addEventListener('click', async () => {
    message.textContent = texts.waiting;
    start.textContent = texts.again;
    const problem = await window.signin.start();
    if (!problem) return; // Signed in, or another attempt goes on.
    message.textContent = problem;
    start.textContent = texts.signIn;
  });
});
close.addEventListener('click', () => window.signin.close());
