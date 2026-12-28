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

## Organización

| Carpeta | Contenido |
| --- | --- |
| `app/` | El editor (código de Puter modificado), con sus pruebas y documentación originales |
| `electron/` | El programa de escritorio |
| `build/` | Iconos del ejecutable |
| `tests/` | Prueba de la app de escritorio completa |

No van al repositorio: `node_modules/`, `app/dist/`, `release/` (el `.exe` se publica como
*release* de GitHub), los ajustes locales (`PDF_KALAM-datos/`) y la carpeta `privado/`, pensada
para los PDF reales de prueba, que pueden ser confidenciales.

`app/README.md` y `app/docs/` describen la versión original; lo que dicen de la nube de Puter no
se aplica aquí. Las pruebas de `app/tests/e2e/` tampoco se han adaptado: usan una nube simulada.
