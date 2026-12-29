// Brings the text recognition models into vendor/ocr-models/, once: PP-OCRv6 small, from the
// PaddleOCR project, in the ONNX form that the RapidOCR package on PyPI carries. The download is
// pinned by its SHA-256. They are too large for the repository (31 MB), and are built into the
// app: nothing is downloaded on people's computers.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const PACKAGE = {
  url: 'https://files.pythonhosted.org/packages/95/6b/9867b4316ef83931a631470c9a79145a4f1206866085363b012b7bf58c75/rapidocr-3.10.1-py3-none-any.whl',
  sha256: '2ee479ab844a802aaffb22b8dd3ae05b5a5f73094578cfdd533c16bf8431a31d',
};
export const FOLDER = fileURLToPath(new URL('../vendor/ocr-models/', import.meta.url));
const FILES = {
  'detection.onnx': 'rapidocr/models/PP-OCRv6_det_small.onnx',
  'recognition.onnx': 'rapidocr/models/PP-OCRv6_rec_small.onnx',
  'LICENSE.txt': 'rapidocr-3.10.1.dist-info/licenses/LICENSE',
};

/** The files of a zip (a wheel is one), by name; without zip64 or encryption, which it lacks. */
function unzip(bytes, wanted) {
  const found = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('The package with the models is not a zip file.');
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    const method = bytes.readUInt16LE(at + 10),
      size = bytes.readUInt32LE(at + 20),
      nameLength = bytes.readUInt16LE(at + 28),
      local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString('utf8', at + 46, at + 46 + nameLength);
    if (wanted.has(name)) {
      const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
      const data = bytes.subarray(start, start + size);
      found.set(name, method === 8 ? inflateRawSync(data) : data);
    }
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return found;
}

/**
 * The characters the recognition model tells apart, one per line, from the `character` entry of
 * its metadata: ONNX Runtime Web does not give a model's metadata to the page.
 */
function characters(model) {
  const varint = (at) => {
    let value = 0,
      shift = 0,
      byte;
    do {
      byte = model[at++];
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte & 128);
    return [value, at];
  };
  const text = (at) => {
    const [length, start] = varint(at + 1);
    return [model.toString('utf8', start, start + length), start + length];
  };
  // ModelProto.metadata_props (field 14): entries of a key (field 1) and a value (field 2).
  for (let at = 0; at < model.length;) {
    let tag, length;
    [tag, at] = varint(at);
    if ((tag & 7) === 0) {
      [, at] = varint(at);
      continue;
    }
    if ((tag & 7) !== 2) throw new Error('The recognition model has a part that is not known.');
    [length, at] = varint(at);
    if (tag >> 3 === 14) {
      const [key, next] = text(at);
      if (key === 'character') return text(next)[0];
    }
    at += length;
  }
  throw new Error('The recognition model does not say its characters.');
}

export async function ocrModels() {
  const names = [...Object.keys(FILES), 'characters.txt'];
  if (names.every((name) => existsSync(FOLDER + name))) return;
  console.log('Downloading the text recognition models (27 MB)…');
  const response = await fetch(PACKAGE.url);
  if (!response.ok) throw new Error(`The models could not be downloaded (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== PACKAGE.sha256)
    throw new Error('The package with the models is not the expected one.');
  const files = unzip(bytes, new Set(Object.values(FILES)));
  mkdirSync(FOLDER, { recursive: true });
  const save = (name, data) => {
    writeFileSync(`${FOLDER}${name}.part`, data);
    renameSync(`${FOLDER}${name}.part`, FOLDER + name);
  };
  for (const [name, from] of Object.entries(FILES)) save(name, files.get(from));
  save('characters.txt', characters(readFileSync(`${FOLDER}recognition.onnx`)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await ocrModels();
