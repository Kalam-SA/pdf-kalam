import { defaultClientConditions, defineConfig } from 'vite';
import { cpSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { translateInterface } from './scripts/i18n.mjs';
import spanish from './src/i18n/es.json' with { type: 'json' };
let workerDevelopmentUrl;
// On-device OCR (src/ocr-worker.js) loads ONNX Runtime's WebAssembly build and the PP-OCRv6 models
// from ocr/ beside the app, never from a CDN. scripts/ocr-models.mjs brings the models here.
const ocrAssets = {
  'ort-wasm-simd-threaded.mjs': 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm': 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  'detection.onnx': 'vendor/ocr-models/detection.onnx',
  'recognition.onnx': 'vendor/ocr-models/recognition.onnx',
  'characters.txt': 'vendor/ocr-models/characters.txt',
  'LICENSE-models.txt': 'vendor/ocr-models/LICENSE.txt',
  'LICENSE-onnxruntime.txt': 'docs/onnxruntime-LICENSE',
};
export default defineConfig({
  base: './',
  plugins: [
    translateInterface(spanish),
    {
      // Keep the worker's module export: PDF.js imports WorkerMessageHandler on the main
      // thread when native workers are unavailable. Vite's ?worker bundles drop exports.
      name: 'pdf-worker-entry',
      configResolved(config) {
        workerDevelopmentUrl = `${config.base}src/pdf-worker.js`;
      },
      resolveId(id) {
        if (id === 'virtual:pdf-worker-url') return '\0pdf-worker-url';
      },
      load(id) {
        if (id !== '\0pdf-worker-url') return;
        if (this.environment.mode === 'dev')
          return `export default ${JSON.stringify(workerDevelopmentUrl)}`;
        const ref = this.emitFile({
          type: 'chunk',
          id: fileURLToPath(new URL('./src/pdf-worker.js', import.meta.url)),
          preserveSignature: 'strict',
        });
        return `export default import.meta.ROLLUP_FILE_URL_${ref}`;
      },
    },
    {
      name: 'pdf-assets',
      closeBundle() {
        for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
          mkdirSync(`dist/pdfjs/${dir}`, { recursive: true });
          cpSync(`node_modules/pdfjs-dist/${dir}`, `dist/pdfjs/${dir}`, { recursive: true });
        }
        // Four of the standard fonts are Liberation Sans 1.07.4, licensed under the GPL v2 with
        // a font exception, so the build ships their corresponding source and license beside
        // them (see vendor/liberation-fonts and docs/ENGINE_AND_LICENSES.md).
        cpSync('vendor/liberation-fonts', 'dist/pdfjs/standard_fonts/liberation-source', {
          recursive: true,
        });
      },
      configureServer(server) {
        server.middlewares.use('/pdfjs', async (req, res, next) => {
          const { createReadStream, existsSync } = await import('node:fs');
          const { resolve, sep } = await import('node:path');
          const root = resolve('node_modules/pdfjs-dist');
          const path = resolve(root, '.' + (req.url || '').split('?')[0]);
          if (!path.startsWith(root + sep) || !existsSync(path)) return next();
          if (path.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
          createReadStream(path).on('error', next).pipe(res);
        });
      },
    },
    {
      name: 'ocr-assets',
      closeBundle() {
        for (const [to, from] of Object.entries(ocrAssets)) {
          mkdirSync(dirname(`dist/ocr/${to}`), { recursive: true });
          cpSync(from, `dist/ocr/${to}`);
        }
      },
      configureServer(server) {
        server.middlewares.use('/ocr', async (req, res, next) => {
          const { createReadStream } = await import('node:fs');
          const from = ocrAssets[decodeURIComponent((req.url || '').split('?')[0]).slice(1)];
          if (!from) return next();
          const types = {
            onnx: 'application/octet-stream',
            wasm: 'application/wasm',
            mjs: 'text/javascript',
          };
          res.setHeader('Content-Type', types[from.split('.').pop()] ?? 'text/plain');
          createReadStream(from).on('error', next).pipe(res);
        });
      },
    },
  ],
  // The runtime's own .mjs and .wasm are the ones in ocr/: this condition leaves them out of the bundle.
  worker: { format: 'es' },
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
  },
  // Tests that render through PDF.js need longer than the default five seconds on a busy machine.
  test: { include: ['tests/**/*.test.js'], testTimeout: 20000 },
});
