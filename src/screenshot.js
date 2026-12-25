// Liest Distanz, Zeit und Datum aus dem Screenshot einer Lauf-App. Die Texterkennung (Tesseract) läuft im
// Browser, das Bild verlässt das Gerät nicht. Geladen wird sie erst beim ersten Screenshot, im Pages-Build
// aus dem eigenen Ordner ocr/ (siehe tools/ocr-dateien.mjs).
import { runFromText } from './importer.js';

const LIBRARY = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist';
const CORE = 'https://cdn.jsdelivr.net/npm/tesseract.js-core@7.0.0';
const LANGUAGE = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/deu@1.0.0/4.0.0_best_int';
const at = path => new URL(path, import.meta.url).href;

// Sehr große Bilder verkleinern: Die Erkennung wird sonst langsam, ohne besser zu werden
async function prepare(file) {
  let image;
  try { image = await createImageBitmap(file); } catch { throw Error('Dieses Bild lässt sich nicht öffnen. Nimm am besten einen Screenshot als PNG oder JPG.'); }
  const scale = Math.min(1, 1300 / image.width, 3200 / image.height);
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), height: canvas.height };
}

export async function readScreenshot(file, progress = () => {}) {
  const { blob, height } = await prepare(file);
  let worker;
  try {
    progress('Texterkennung wird vorbereitet, beim ersten Mal dauert das etwas …');
    const { default: Tesseract } = await import(at(LIBRARY + '/tesseract.esm.min.js'));
    // Das Versprechen von createWorker bleibt bei manchen Ladefehlern offen, errorHandler meldet sie
    worker = await new Promise((resolve, reject) => {
      Tesseract.createWorker('deu', 1, { workerPath: at(LIBRARY + '/worker.min.js'), corePath: at(CORE), langPath: at(LANGUAGE), errorHandler: reject }).then(resolve, reject);
    });
  } catch (e) {
    console.error(e);
    throw Error('Die Texterkennung konnte nicht geladen werden. Bist du online? Du kannst den Lauf auch von Hand eintragen.');
  }
  try {
    progress('Lese den Screenshot …');
    await worker.setParameters({ tessedit_pageseg_mode: '11' }); // verstreuter Text ohne feste Spalten
    const { data } = await worker.recognize(blob, {}, { blocks: true, text: false });
    const lines = (data.blocks || []).flatMap(b => b.paragraphs).flatMap(p => p.lines).map(l => ({ text: l.text.trim(), ...l.bbox }));
    return runFromText(lines, { height });
  } finally { await worker.terminate(); }
}
