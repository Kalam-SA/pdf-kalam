# PDF Kalam

Editor de PDF de escritorio para Windows, portable (sin instalación) y sin conexión a internet.

Es una versión modificada de **PDF Editor**, de Puter Technologies Inc.
(https://github.com/HeyPuter/everything, carpeta `src/pdf`, commit
`29453aee8ca22aa6128d7eb7a5e91353de000631`), con licencia **AGPL-3.0** (ver `LICENSE`).

## Cambios respecto al original (diciembre de 2026)

- `electron/`: programa de escritorio (ventanas, diálogos, archivos del disco, impresión).
- `app/src/desktop.js`: sustituye la nube de Puter por archivos locales.
- `app/`: sin cuentas, sin SDK de Puter y sin analítica web; Guardar, Guardar como y Recientes
  trabajan con el disco; la descarga pasa a ser el diálogo de guardar del sistema.

## Uso

    npm run setup      # dependencias (Node 22.12 o posterior)
    npm start          # abre la app
    npm test           # pruebas del editor
    node tests/smoke.mjs   # recorre la app de escritorio
    npm run dist       # genera el .exe portable y el .zip en release/

Los ajustes y la lista de recientes se guardan en `PDF_KALAM-datos`, junto al programa.
