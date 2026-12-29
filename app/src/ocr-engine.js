/**
 * On-device text recognition: PP-OCRv6 on ONNX Runtime Web, in a worker. Everything it loads
 * (the WebAssembly runtime and the two models) is served by this app from `ocr/` next to the
 * page (see `vite.config.js`), so page images never leave the device and no CDN is contacted.
 *
 * One worker is reused across pages and created on first use; aborting a recognition
 * terminates it, and the next call starts a fresh one.
 */

/** Share of the reported progress spent starting the worker and loading the models. */
const STARTUP = 0.15;

const abortError = () => new DOMException('Text recognition was canceled.', 'AbortError');
const startFailure = (cause) =>
  new Error('Text recognition could not start. Check the connection and try again.', { cause });
const failure = (reason) => new Error(`Text recognition failed: ${reason}`);

/** The app's OCR asset folder in a browser: `ocr/` beside the app's base URL. */
function defaultBase() {
  const appBase = import.meta.env?.BASE_URL ?? './';
  return new URL(`${appBase}ocr/`, document.baseURI).href;
}

/** The image's pixels as `{ data, width, height }`, RGBA over white paper. */
async function pixelsOf(source) {
  if (typeof Blob !== 'undefined' && source instanceof Blob) {
    const bitmap = await createImageBitmap(source);
    try {
      return await pixelsOf(bitmap);
    } finally {
      bitmap.close();
    }
  }
  const { width, height } = source || {};
  if (!(width > 0 && height > 0)) throw new Error('Choose an image to recognize.');
  let pixels = source;
  if (typeof source.data !== 'object') {
    // Canvas elements, OffscreenCanvas and ImageBitmaps all draw onto a 2D canvas.
    let context = source.getContext?.('2d', { willReadFrequently: true });
    if (!context) {
      const canvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(width, height)
          : Object.assign(document.createElement('canvas'), { width, height });
      context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(source, 0, 0);
    }
    pixels = context.getImageData(0, 0, width, height);
  }
  // A copy, which can be handed to the worker, with unpainted parts as paper and not as black.
  const data = new Uint8ClampedArray(pixels.data);
  for (let i = 3; i < data.length; i += 4) {
    const alpha = data[i];
    if (alpha === 255) continue;
    for (let c = i - 3; c < i; c++) data[c] = 255 - ((255 - data[c]) * alpha) / 255;
    data[i] = 255;
  }
  return { data, width, height };
}

/** The recognizer in a worker, as `{ ready, recognize, stop }`. */
function startWorker(base) {
  const worker = new Worker(new URL('./ocr-worker.js', import.meta.url), {
    type: 'module',
  });
  let answer = null,
    onProgress = null;
  const ask = (message, transfer) =>
    new Promise((resolve, reject) => {
      answer = { resolve, reject };
      worker.postMessage(message, transfer);
    });
  worker.onmessage = ({ data }) => {
    if ('progress' in data) onProgress?.(data.progress);
    else if ('error' in data) answer?.reject(data.error);
    else answer?.resolve(data.result);
  };
  worker.onerror = (event) => {
    event.preventDefault?.();
    answer?.reject(event.message || 'worker');
  };
  return {
    ready: ask({ base }),
    recognize(image, report) {
      onProgress = report;
      return ask({ image }, [image.data.buffer]);
    },
    stop: () => worker.terminate(),
  };
}

/**
 * Create a recognizer. `base` is the URL of the OCR asset folder (the app's `ocr/` by default).
 * Node has no such worker: there, `load` resolves to a recognizer to run in place
 * (see `core/ocr-recognizer.js`).
 */
export function createOcrEngine({ base, load } = {}) {
  let running = null,
    queue = Promise.resolve();

  const begin = () => {
    if (!load) return startWorker(base ?? defaultBase());
    const ready = Promise.resolve().then(load);
    return {
      ready,
      recognize: async (image, report) => (await ready).recognize(image, report),
      stop() {},
    };
  };
  function stop() {
    running?.stop();
    running = null;
  }

  async function run(image, { onProgress, signal } = {}) {
    if (signal?.aborted) throw abortError();
    let reported = 0;
    const report = (value) => {
      if (value > reported) onProgress?.((reported = Math.min(1, value)));
    };
    let rejectAbort;
    const aborted = new Promise((_, reject) => (rejectAbort = reject));
    aborted.catch(() => {});
    const onAbort = () => {
      // Work inside WebAssembly cannot be interrupted; ending the worker is the way to stop it.
      stop();
      rejectAbort(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const pixels = await Promise.race([pixelsOf(image), aborted]);
      const warm = !!running;
      const engine = (running ??= begin());
      engine.ready.catch(() => {});
      try {
        await Promise.race([engine.ready, aborted]);
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        stop();
        throw startFailure(error);
      }
      const from = warm ? 0 : STARTUP;
      report(from);
      const work = engine.recognize(pixels, (part) => {
        if (!signal?.aborted) report(from + (1 - from) * part);
      });
      work.catch(() => {});
      let result;
      try {
        result = await Promise.race([work, aborted]);
      } catch (error) {
        if (error?.name === 'AbortError') throw error;
        stop();
        throw failure(error?.message ?? error);
      }
      report(1);
      return result;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  return {
    /**
     * Recognize text in `image` (a canvas, OffscreenCanvas, ImageBitmap, ImageData or Blob).
     * Resolves to `{ words, lines, text, width, height, confidence }` with boxes in image
     * pixels; `onProgress` receives 0..1. Calls run one at a time.
     */
    recognize(image, options) {
      const job = queue.then(() => run(image, options));
      queue = job.catch(() => {});
      return job;
    },
    /** Stop the worker and free its memory; a later `recognize` starts a new one. */
    async terminate() {
      stop();
    },
  };
}
