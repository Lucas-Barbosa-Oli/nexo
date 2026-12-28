import { extractAgendaDraft, type AgendaAudioDraft } from './agenda-draft';

export const AGENDA_AUDIO_MAX_BYTES = 15 * 1024 * 1024;
export const AGENDA_AUDIO_MAX_SECONDS = 60;
const SAMPLE_RATE = 16_000;

type AudioOptions = {
  referenceDate?: Date;
  signal?: AbortSignal;
  onProgress?: (bytes: number) => void;
  onStatus?: (stage: 'loading' | 'transcribing') => void;
};

type WorkerReply = { type:'progress'; bytes:number } | { type: 'transcribing' | 'error' } | { type: 'complete'; text: string };

async function decodeAudio(file: Blob): Promise<Float32Array<ArrayBuffer>> {
  let audio: AudioBuffer;
  try {
    const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    audio = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('O navegador não conseguiu abrir esse áudio. Tente gravar novamente ou enviar outro arquivo.');
  }
  if (audio.duration > AGENDA_AUDIO_MAX_SECONDS) {
    throw new Error('Envie uma gravação de até 60 segundos.');
  }
  const samples = new Float32Array(audio.length);
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const data = audio.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) samples[i] += data[i] / audio.numberOfChannels;
  }
  const audible = samples.some(sample => Math.abs(sample) >= 0.001);
  if (!audible) throw new Error('O áudio está silencioso. Grave novamente.');
  return samples;
}

function transcribe(samples: Float32Array<ArrayBuffer>, options: AudioOptions): Promise<string> {
  const { signal, onStatus } = options;
  onStatus?.('loading');
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./agenda-audio.worker.ts', import.meta.url), { type: 'module' });
    const timeout = window.setTimeout(() => {
      fail(new Error('A transcrição demorou demais. Verifique a conexão e tente novamente.'));
    }, 180_000);
    const cancelled = () => fail(new DOMException('Transcrição cancelada', 'AbortError'));
    const stop = () => {
      worker.terminate();
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', cancelled);
    };
    const fail = (error: Error) => {
      stop();
      reject(error);
    };
    const unavailable = () => fail(new Error('Não foi possível transcrever o áudio. Tente novamente ou use a agenda manual.'));
    worker.onerror = unavailable;
    worker.onmessageerror = unavailable;
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.type==='progress') options.onProgress?.(data.bytes);
      if (data.type === 'transcribing') onStatus?.('transcribing');
      if (data.type === 'error') unavailable();
      if (data.type === 'complete') {
        stop();
        resolve(data.text);
      }
    };
    signal?.addEventListener('abort', cancelled, { once: true });
    if (signal?.aborted) {
      cancelled();
      return;
    }
    worker.postMessage(samples, [samples.buffer]);
  });
}

export async function draftAgendaFromAudio(file: Blob, options: AudioOptions = {}): Promise<AgendaAudioDraft> {
  options.signal?.throwIfAborted();
  if (!file.size) throw new Error('Escolha um arquivo de áudio válido.');
  if (file.size > AGENDA_AUDIO_MAX_BYTES) throw new Error('Envie um áudio de até 15 MiB.');
  const audio = await decodeAudio(file);
  options.signal?.throwIfAborted();
  const transcript = await transcribe(audio, options);
  if (!transcript) throw new Error('Não ouvi palavras nesse áudio. Tente gravar novamente.');
  return extractAgendaDraft(transcript, options.referenceDate);
}
