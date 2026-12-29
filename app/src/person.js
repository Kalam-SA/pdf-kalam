/** PDF Kalam: who writes the comments. electron/person.cjs says where the name comes from. */
import { call } from './bridge.js';

const { desktop } = globalThis;
let name = desktop?.account ?? '';
if (desktop)
  call(desktop.person()).then(
    (full) => (name = full || name),
    () => {}, // The account's name stays.
  );

export const personName = () => name;
