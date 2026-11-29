import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import kernSimdUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import kernUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import deuUrl from '@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz?url';
import engUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';

function kannSimd(): boolean {
  try {
    return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
  } catch {
    return false;
  }
}

export interface Texterkennung {

  erkenne(bild: HTMLCanvasElement): Promise<string>;
  beende(): Promise<void>;
}

function sprachOrdner(): string {
  const a = deuUrl.slice(0, deuUrl.lastIndexOf('/')), b = engUrl.slice(0, engUrl.lastIndexOf('/'));
  if (a !== b) throw new Error('Sprachdaten in verschiedenen Ordnern');
  return new URL(a, location.href).href;
}

export async function starteTexterkennung(): Promise<Texterkennung> {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const worker = await createWorker('deu+eng', OEM.LSTM_ONLY, {
    workerPath: workerUrl,
    corePath: kannSimd() ? kernSimdUrl : kernUrl,
    langPath: sprachOrdner(),
    gzip: true,
    workerBlobURL: false,

    cacheMethod: 'none',
  });
  await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
  return {
    async erkenne(bild) {
      const r = await worker.recognize(bild);
      return r.data.text ?? '';
    },
    async beende() { await worker.terminate(); },
  };
}
