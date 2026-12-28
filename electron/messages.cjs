/** The program's own messages (dialogs and file errors), in the language of the interface. */
const SPANISH = {
  'PDF Kalam is not responding.': 'PDF Kalam no responde.',
  Wait: 'Esperar',
  'Close without saving': 'Cerrar sin guardar',
  'This window stopped working and will be closed.':
    'Esta ventana ha dejado de funcionar y se va a cerrar.',
  'The PDF could not be printed ({0}).': 'No se ha podido imprimir el PDF ({0}).',
  Cut: 'Cortar',
  Copy: 'Copiar',
  Paste: 'Pegar',
  'Untitled.pdf': 'Sin título.pdf',
  'The file is no longer there.': 'El archivo ya no está ahí.',
  'You do not have permission to use this file, or it is read-only.':
    'No tienes permiso para usar este archivo, o es de solo lectura.',
  'The file is read-only, or another program has it open.':
    'El archivo es de solo lectura, o lo tiene abierto otro programa.',
  'Another program has the file open. Close it there and try again.':
    'Otro programa tiene abierto el archivo. Ciérralo allí y vuelve a intentarlo.',
  'This location is read-only.': 'Esta ubicación es de solo lectura.',
  'The disk is full.': 'El disco está lleno.',
  'This name could not be used.': 'No se ha podido usar este nombre.',
  '{0} already exists in this folder.': '{0} ya existe en esta carpeta.',
  'Open this file first.': 'Abre antes este archivo.',
};
let language = 'es';
module.exports = {
  LANGUAGES: ['es', 'en'],
  getLanguage: () => language,
  setLanguage: (chosen) => (language = chosen),
  t: (text, ...args) =>
    ((language === 'es' && SPANISH[text]) || text).replace(/\{(\d)\}/g, (_, i) => args[i]),
};
