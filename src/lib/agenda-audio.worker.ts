import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'Xenova/whisper-small';
const REVISION = '2d67713f236afa48a18992566e7647f6ca848e13';

env.allowLocalModels = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
}

self.onmessage = async (message: MessageEvent<Float32Array>) => {
  try {
    const parts=new Map<string,number>();
    let lastUpdate=0;
    const transcribe = await pipeline('automatic-speech-recognition', MODEL, {
      revision: REVISION,
      device: 'wasm',
      dtype: 'q8',
      progress_callback: info => {
        if(info.status!=='progress'||!Number.isFinite(info.loaded))return;
        parts.set(info.file,info.loaded);
        const amount=Array.from(parts.values()).reduce((a,b)=>a+b,0);
        if(amount-lastUpdate>=2_000_000){lastUpdate=amount; self.postMessage({type:'progress',bytes:amount})}
      },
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
