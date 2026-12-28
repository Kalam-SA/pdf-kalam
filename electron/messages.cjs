/** The program's own messages (dialogs and file errors), in the language of the interface. */
const SPANISH = {
  'PDF Kalam is not responding.': 'PDF Kalam no responde.',
  Wait: 'Esperar',
  'Close without saving': 'Cerrar sin guardar',
  'This tab stopped working and will be closed.':
    'esta pestaña ha dejado de funcionar y se va a cerrar.',
  'New tab': 'Pestaña nueva',
  'Move to a new window': 'Mover a una ventana nueva',
  'Close tab': 'Cerrar pestaña',
  'Close the other tabs': 'Cerrar las demás pestañas',
  'The PDF could not be printed ({0}).': 'No se ha podido imprimir el PDF ({0}).',
  'Windows does not allow you to use this printer.':
    'Windows no te permite usar esta impresora.',
  'This printer is no longer installed. Choose another one.':
    'Esta impresora ya no está instalada. Elige otra.',
  'The server of this printer does not answer. Check the network connection.':
    'El servidor de esta impresora no responde. Comprueba la conexión de red.',
  'This PDF could not be prepared for the printer.':
    'No se ha podido preparar este PDF para la impresora.',
  'The printing program (PDF_KALAM-impresion.exe) is missing. Close every PDF Kalam window and open it again. If this keeps happening, check whether the antivirus has removed it.':
    'Falta el programa de impresión (PDF_KALAM-impresion.exe). Cierra todas las ventanas de PDF Kalam y vuelve a abrirlo. Si sigue pasando, mira si lo ha quitado el antivirus.',
  'The printing program could not be started ({0}).':
    'No se ha podido abrir el programa de impresión ({0}).',
  'The printer took too long to answer. Try again.':
    'La impresora ha tardado demasiado en responder. Vuelve a intentarlo.',
  'The printer could not be used ({0}).':
    'No se ha podido usar la impresora ({0}).',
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
  'Signing was cancelled.': 'Se ha cancelado la firma.',
  'Windows did not allow this certificate to be used. If it is managed with Redtrust, ask its administrator to allow PDF Kalam (PDF_KALAM-firma.exe).':
    'Windows no ha permitido usar este certificado. Si lo gestiona Redtrust, pide a su administrador que autorice PDF Kalam (PDF_KALAM-firma.exe).',
  'The private key of this certificate is not available. Check that the program that manages it is running and connected.':
    'La clave privada de este certificado no está disponible. Comprueba que el programa que lo gestiona está abierto y conectado.',
  'The program that manages this certificate cannot sign with SHA-256.':
    'El programa que gestiona este certificado no puede firmar con SHA-256.',
  'The signature received does not match the certificate, so it was not used.':
    'La firma recibida no corresponde al certificado, así que no se ha usado.',
  'This certificate is no longer installed in Windows.':
    'Este certificado ya no está instalado en Windows.',
  'The signing program (PDF_KALAM-firma.exe) is missing. Close every PDF Kalam window and open it again. If this keeps happening, check whether the antivirus has removed it.':
    'Falta el programa de firma (PDF_KALAM-firma.exe). Cierra todas las ventanas de PDF Kalam y vuelve a abrirlo. Si sigue pasando, mira si el antivirus lo ha retirado.',
  'The signing program could not be started ({0}).': 'No se ha podido abrir el programa de firma ({0}).',
  'Windows took too long to answer. Try again.':
    'Windows ha tardado demasiado en responder. Vuelve a intentarlo.',
  'Windows could not use this certificate ({0}).': 'Windows no ha podido usar este certificado ({0}).',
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
