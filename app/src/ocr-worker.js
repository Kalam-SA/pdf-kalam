/**
 * The worker that recognizes text, so that the page stays responsive: PP-OCRv6 on ONNX Runtime
 * Web (see `core/ocr-recognizer.js`). It is told the folder of the models once, and then takes
 * one image after another.
 */
import { InferenceSession, Tensor, env } from 'onnxruntime-web/wasm';
import { createRecognizer } from './core/ocr-recognizer.js';

let recognizer = null;

async function start(base) {
  const file = async (name) => {
    const response = await fetch(new URL(name, base));
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    return response;
  };
  env.wasm.wasmPaths = base;
  // Several threads need a page isolated from others, as the desktop app's is.
  env.wasm.numThreads = globalThis.crossOriginIsolated
    ? Math.min(4, navigator.hardwareConcurrency || 1)
    : 1;
  const session = async (name) =>
    InferenceSession.create(new Uint8Array(await (await file(name)).arrayBuffer()));
  const characters = await (await file('characters.txt')).text();
  const detection = await session('detection.onnx');
  const recognition = await session('recognition.onnx');
  recognizer = createRecognizer({ Tensor, detection, recognition, characters });
}

onmessage = async ({ data: { base, image } }) => {
  try {
    if (base) {
      await start(base);
      postMessage({ ready: true });
    } else {
      const result = await recognizer.recognize(image, (progress) => postMessage({ progress }));
      postMessage({ result });
    }
  } catch (error) {
    postMessage({ error: String(error?.message ?? error) });
  }
};
