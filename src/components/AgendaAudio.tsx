import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Upload } from 'lucide-react';
import type { AgendaAudioDraft } from '../lib/agenda-draft';
import WorkspaceDialog from './WorkspaceDialog';

type AudioPhase = 'idle' | 'permission' | 'recording' | 'loading' | 'transcribing';
const busyLabel = {
  permission: 'Aguardando acesso ao microfone…',
  recording: 'Gravando…',
  loading: 'Preparando o modelo de voz…',
  transcribing: 'Transcrevendo o áudio…',
};

export default function AgendaAudio({ onDraft, onClose, onManual }: {
  onManual: () => void;
  onDraft: (draft: AgendaAudioDraft) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const recording = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<number | undefined>(undefined);
  const [consent,setConsent] = useState(false);
  const [loaded,setLoaded] = useState(0);
  const [phase, setPhase] = useState<AudioPhase>('idle');
  const [error, setError] = useState('');
  const canRecord = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
    const recorder = recording.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder?.stream.getTracks().forEach(track => track.stop());
    window.clearTimeout(stopTimer.current);
  }, []);

  async function transcribe(file: Blob) {
    if (!consent || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setLoaded(0);
    setPhase('loading');
    setError('');
    try {
      const { draftAgendaFromAudio } = await import('../lib/agenda-audio');
      const draft = await draftAgendaFromAudio(file, {
        signal: controller.signal,
        onStatus: setPhase,
        onProgress: bytes => { if (!controller.signal.aborted) setLoaded(bytes) },
      });
      if (!controller.signal.aborted) onDraft(draft);
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Falha ao ler o áudio. Tente novamente.');
        setPhase('idle');
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }

  async function record() {
    if (!consent || phase !== "idle" || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPhase('permission');
    setError('');
    let stream: MediaStream | undefined;

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      recorder.ondataavailable = event => {
        if (event.data.size) parts.push(event.data);
      };
      recorder.onerror = () => {
        controller.abort();
        stream?.getTracks().forEach(track => track.stop());
        window.clearTimeout(stopTimer.current);
        recording.current = null;
        if (active.current === controller) active.current = null;
        setError('A gravação parou. Tente de novo ou selecione um arquivo.');
        setPhase('idle');
      };
      recorder.onstop = () => {
        stream?.getTracks().forEach(track => track.stop());
        window.clearTimeout(stopTimer.current);
        recording.current = null;
        if (controller.signal.aborted || active.current !== controller) return;
        active.current = null;
        void transcribe(new Blob(parts, { type: recorder.mimeType }));
      };
      recorder.start();
      recording.current = recorder;
      setPhase('recording');
      stopTimer.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, 59_000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (controller.signal.aborted) return;
      if (active.current === controller) active.current = null;
      setError('O microfone está indisponível. Libere o acesso no navegador ou selecione um arquivo.');
      setPhase('idle');
    }
  }

  return (
    <WorkspaceDialog title="Compromisso por áudio" onClose={onClose}>
      <p className="agenda-help">Diga o que precisa fazer, o dia e o horário. Exemplo: «Dentista na terça às 14h».</p>
      <p className="agenda-help"><strong>Cerca de 250 MB no primeiro uso</strong> para o modelo de voz, além dos arquivos de apoio. Se o navegador limpar os arquivos, será preciso baixar de novo.</p>
      <p className="agenda-help">Até 60 segundos e 15 MiB. O áudio é processado neste dispositivo. Confira o texto, a data e o horário antes de salvar.</p>
      {!consent ? <div className="agenda-audio-actions">
        <button type="button" className="primary" onClick={()=>setConsent(true)}>Continuar com áudio</button>
        <button type="button" className="secondary" onClick={onManual}>Digitar compromisso</button>
        <button type="button" className="secondary" onClick={onClose}>Cancelar</button>
      </div> : phase === 'idle' ? (
        <div className="agenda-audio-actions">
          {canRecord && <button className="primary" type="button" onClick={() => void record()}><Mic size={17} /> Gravar áudio</button>}
          <button className={canRecord ? 'secondary' : 'primary'} type="button" onClick={() => input.current?.click()}><Upload size={17} /> Escolher arquivo local</button>
          <button type="button" className="secondary" onClick={onManual}>Prefiro digitar</button>
        </div>
      ) : (
        <div className="agenda-audio-actions">
          <p className="agenda-progress" role="status">{busyLabel[phase]}{phase==='loading'&&loaded>0?' '+Math.floor(loaded/1e6)+' MB preparados.':''}</p>
          {phase === 'recording'
            ? <button className="primary" type="button" onClick={() => {
              const recorder = recording.current;
              if (recorder && recorder.state !== 'inactive') recorder.stop();
            }}><Square size={15} /> Encerrar e transcrever</button>
            : <button className="secondary" type="button" onClick={onClose}>Cancelar</button>}
        </div>
      )}
      {consent && phase === 'idle' && <input type="file" hidden tabIndex={-1} ref={input} accept="audio/*,.wav,.webm,.mp3,.m4a,.ogg,.aac,.flac,.mp4" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (consent && file && phase === 'idle') void transcribe(file);
      }} />}
      {error && <p className="agenda-error" role="alert">{error}</p>}
    </WorkspaceDialog>
  );
}
