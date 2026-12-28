/** Errors cross the bridge as data, since Electron would rewrite their messages. */
export async function call(promise) {
  const { value, error } = await promise;
  if (!error) return value;
  throw Object.assign(new Error(error.message), { code: error.code });
}
