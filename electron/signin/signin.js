const [message, form, label, email, start, close] = ['message', 'form', 'label', 'email', 'start', 'close'].map((id) =>
  document.getElementById(id),
);
window.signin.texts().then((texts) => {
  document.documentElement.lang = texts.language;
  message.textContent = texts.message;
  label.textContent = texts.label;
  email.value = texts.email;
  start.textContent = texts.signIn;
  close.textContent = texts.close;
  form.hidden = texts.broken;
  (texts.broken ? close : texts.email ? start : email).focus();
  // An address that is not one stops here, with Chromium's own message; an empty one is fine.
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.textContent = texts.waiting;
    start.textContent = texts.again;
    const problem = await window.signin.start(email.value);
    if (!problem) return; // Signed in, or another attempt goes on.
    message.textContent = problem;
    start.textContent = texts.signIn;
  });
});
close.addEventListener('click', () => window.signin.close());
