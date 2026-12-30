# PDF Kalam

Editor de PDF de escritorio para Windows, portable o instalable, y sin conexión a internet.

Es una versión modificada de **PDF Editor**, de Puter Technologies Inc.
(https://github.com/HeyPuter/everything, carpeta `src/pdf`, commit
`29453aee8ca22aa6128d7eb7a5e91353de000631`), con licencia **AGPL-3.0** (ver `LICENSE`).

## Cambios respecto al original (diciembre de 2026)

Lo que cambia en cada versión está en `CHANGELOG.md`.

- `electron/`: programa de escritorio (ventanas, diálogos, archivos del disco, impresión).
- `app/src/desktop.js`: sustituye la nube de Puter por archivos locales.
- `app/`: sin cuentas, sin SDK de Puter y sin analítica web; Guardar, Guardar como y Recientes
  trabajan con el disco; la descarga pasa a ser el diálogo de guardar del sistema.
- Interfaz en español, portugués de Portugal o inglés (Ajustes, Idioma). Los textos siguen en inglés en el
  código; al compilar, `app/scripts/i18n.mjs` los enlaza con `app/src/i18n/es.json`. Para corregir
  una traducción basta con cambiar ese archivo.
- Reconocimiento de texto en español, portugués e inglés.
- El texto nuevo y el reconocido conservan todas sus letras al buscar y copiar («Año» se leía «Añ»).
- Los importes alineados a la derecha conservan su borde al editarlos.
- Las tablas y los párrafos de los PDF hechos con «Microsoft Print to PDF» se editan por columnas y
  por párrafos enteros (`app/src/core/text-layout.js`).
- El texto editado conserva su fuente: las letras que el PDF no lleva se toman de la misma fuente
  instalada en el equipo, y se puede elegir cualquier otra (`app/src/core/installed-fonts.js`). Se
  respeta el permiso de incrustación de cada fuente.
- Los nombres largos de los certificados se escriben en varias líneas en la firma.
- Firma con los certificados instalados en Windows, sin leer ni exportar su clave privada: la firma
  la hace Windows o el programa que custodia la clave (una tarjeta, Redtrust…). Se encarga
  `PDF_KALAM-firma.exe` (código en `signer/`), un programa aparte con nombre propio. Si Redtrust
  limita qué programas usan un certificado, ese es el que hay que autorizar.
- Al validar una firma se pregunta a Windows si confía en quien emitió el certificado; el original
  no reconocía a ninguna autoridad. Para esto no se visita ninguna dirección de las que vienen
  escritas en el certificado, que en un PDF malicioso podrían ser de cualquiera. Windows sí puede
  pedir a Microsoft su lista de autoridades raíz.
- Si Windows confía en el emisor, y solo entonces, le pregunta por internet si el certificado está
  revocado (`PDF_KALAM-firma revocation`). Sin respuesta en unos 12 segundos, la firma sigue siendo
  válida, con «Revocación sin comprobar». Se apaga en Ajustes (`checkRevocation` en
  `PDF_KALAM-datos/ajustes.json`). Una revocación posterior a la firma solo se perdona si un sello
  de tiempo de confianza demuestra la fecha. No se leen los datos de revocación que algunos PDF
  llevan dentro (LTV). `tests/windows-revocation.mjs` lo prueba en un Windows de verdad.
- La copia de una empresa puede pedir inicio de sesión con Microsoft Entra ID (`electron/signin.cjs`
  y `electron/entra.cjs`). Se activa con `signIn` en `empresa.json` (ver `electron/company.cjs`);
  la versión de este repositorio no lo lleva y no pide nada. Se inicia sesión en el navegador de la
  persona, con código de autorización y PKCE, sin ningún secreto en el programa. Al abrirse, el
  programa pregunta a Microsoft si la cuenta sigue teniendo acceso; sin conexión, se puede usar
  `offlineDays` días desde la última respuesta (15 si no se indica). La sesión se guarda cifrada en
  `sesion.dat`, con los datos del programa. Los comentarios van firmados con el nombre de la cuenta.
  En Entra ID, la app se registra como cliente público (móvil y escritorio) con la dirección
  `http://localhost` y los permisos `openid`, `profile` y `offline_access`.
- Impresión propia (`app/src/print-dialog.js` y `app/src/core/print-layout.js`), a través de
  `PDF_KALAM-impresion.exe` (código en `printer/`), que habla con el controlador de cada impresora
  y dibuja las páginas con [PDFium](https://pdfium.googlesource.com/pdfium/) (Apache-2.0 y BSD).
  `scripts/printer.mjs` lo compila y descarga PDFium de NuGet, siempre la misma versión.
  `tests/windows-printing.mjs` lo prueba en un Windows de verdad con GitHub Actions.
- Varios PDF en pestañas de una misma ventana, cada una con su propio editor (`electron/tabs.cjs`,
  `app/src/tabs.js`). Un PDF abierto desde el Explorador va a la ventana que ya está abierta. Con el
  botón derecho, una pestaña se pasa a una ventana nueva.
- Archivo, Abrir recientes.
- Pantalla de carga e icono del programa con el logotipo de Grupo Kalam. Salen de
  `electron/splash/logo.svg`; si se cambia, `npm run brand` los rehace (necesita ImageMagick).
- Arranca en el idioma de Windows: español, portugués de Portugal o inglés. Si la persona elige otro
  en Ajustes, manda ese. `languageFor` en `electron/messages.cjs` decide cuál toca.
- Los textos en portugués están en `app/src/i18n/pt-PT.json` y `pt-PT-words.json`, con las mismas
  claves que los españoles, y en `electron/messages.cjs`.
- Los textos de la pantalla de carga son dibujos hechos con Century Gothic. Es una fuente comercial:
  sus archivos no van en el repo ni en el programa. Para cambiar un texto,
  `node scripts/splash-text.mjs <carpeta con GOTHIC.TTF y GOTHICB.TTF>` y después `npm run brand`.
- Iconos de la interfaz en un solo color y botones, bordes y selecciones en el naranja de Grupo Kalam
  (`--ico-mono` en `app/src/glass-icons.css` y `--brand` en `app/src/style.css`). El rojo queda para
  errores, avisos y acciones que borran.

## Uso

    npm run setup      # dependencias (Node 22.12 o posterior)
    npm start          # abre la app
    npm test           # pruebas del editor
    node tests/smoke.mjs   # recorre la app de escritorio
    node tests/spanish.mjs # español, OCR y firma con certificados ficticios (necesita openssl)
    node tests/languages.mjs # idioma de arranque, portugués de Portugal y OCR en portugués
    node tests/windows-certificates.mjs # firma con certificados del almacén (en Linux, con mono)
    node tests/printing.mjs # ventana de impresión, con impresoras simuladas
    node tests/fonts.mjs   # fuentes al editar texto
    node tests/tables.mjs  # tablas, celda a celda
    node tests/comments.mjs # comentarios y su panel
    node tests/export.mjs  # exportar a Excel y a Word
    node tests/signin.mjs  # inicio de sesión, con un Entra ID simulado
    node tests/tabs.mjs    # pestañas, recientes y segundo arranque
    node tests/windows-window.mjs # barra de título y botones; solo en Windows (GitHub Actions)
    node tests/windows-revocation.mjs # certificados revocados; solo en Windows (GitHub Actions)
    npm run dist       # genera el .msi, el .exe portable y el .zip en release/

Los ajustes y la lista de recientes se guardan en `PDF_KALAM-datos`, junto al programa.

El `.exe` portable se extrae en una carpeta temporal distinta cada vez que se abre
(`unpackDirName: true`). Con una carpeta común, abrir el programa por segunda vez borraba los
archivos que el primero no tenía en uso, entre ellos `PDF_KALAM-firma.exe`.

### Instalador

`PDF_KALAM-<versión>.msi` instala para todas las personas del equipo, en Archivos de programa. Los
datos de cada una van en `%APPDATA%\PDF Kalam`. En silencio, también desde la cuenta SYSTEM:

    msiexec /i PDF_KALAM-0.9.1.msi /qn /norestart PREDETERMINADA=1

`PREDETERMINADA=1` propone PDF Kalam para abrir los PDF, con la directiva
`DefaultAssociationsConfiguration`. No toca una directiva que ya exista, y las actualizaciones la
conservan.

Se actualiza instalando encima la versión nueva. Si el programa está abierto, instalar, actualizar y
quitar terminan con 1603 sin tocar nada, para no perder un PDF sin guardar: hay que repetirlo.

El `.msi` se compila en Linux con `wixl` y `msitools` (`scripts/msi.mjs`).
`tests/windows-installer.ps1` lo prueba en un Windows de verdad.

Para compilar la copia de una empresa, `PDF_KALAM_COMPANY` indica una carpeta de fuera del repositorio
con su `empresa.json` (campos en `electron/company.cjs`): queda dentro de los programas. Quien tenga
ese instalador tiene esos datos, así que no se publica.

## Organización

| Carpeta | Contenido |
| --- | --- |
| `app/` | El editor (código de Puter modificado), con sus pruebas y documentación originales |
| `electron/` | El programa de escritorio |
| `signer/` | El programa que firma con los certificados de Windows (C#) |
| `build/` | Iconos del ejecutable e imagen de carga |
| `printer/` | El programa que imprime (C#) |
| `tests/` | Prueba de la app de escritorio completa |

El programa de firma se compila con el compilador de C# que trae Windows o, en Linux, con `mono-mcs` (el de impresión pide además `libmono-system-web-extensions4.0-cil`).

No van al repositorio: `node_modules/`, `app/dist/`, `release/` (el `.exe` se publica como
*release* de GitHub), los ajustes locales (`PDF_KALAM-datos/`) y la carpeta `privado/`, pensada
para los PDF reales de prueba, que pueden ser confidenciales.

`app/README.md` y `app/docs/` describen la versión original; lo que dicen de la nube de Puter no
se aplica aquí. Las pruebas de `app/tests/e2e/` tampoco se han adaptado: usan una nube simulada.
