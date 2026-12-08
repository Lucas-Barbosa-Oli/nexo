import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'Xenova/whisper-small';
const REVISION = '2d67713f236afa48a18992566e7647f6ca848e13';

env.allowLocalModels = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

self.onmessage = async (message: MessageEvent<Float32Array>) => {
  try {
    const transcribe = await pipeline('automatic-speech-recognition', MODEL, {
      revision: REVISION,
      device: 'wasm',
      dtype: 'q8',
    });
    self.postMessage({ type: 'transcribing' });
    const output = await transcribe(message.data, {
      language: 'portuguese',
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
    });
    const text = (Array.isArray(output) ? output[0]?.text ?? '' : output.text).trim();
    self.postMessage({ type: 'complete', text });
  } catch {
    self.postMessage({ type: 'error' });
  }
};
