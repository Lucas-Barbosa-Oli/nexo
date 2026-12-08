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

export default function AgendaAudio({ onDraft, onClose }: {
  onDraft: (draft: AgendaAudioDraft) => void;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  const recording = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<number | undefined>(undefined);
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
    const controller = new AbortController();
    active.current = controller;
    setPhase('loading');
    setError('');
    try {
      const { draftAgendaFromAudio } = await import('../lib/agenda-audio');
      const draft = await draftAgendaFromAudio(file, {
        signal: controller.signal,
        onStatus: setPhase,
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
        setError('A gravação parou. Tente de novo ou selecione um arquivo.');
        setPhase('idle');
      };
      recorder.onstop = () => {
        stream?.getTracks().forEach(track => track.stop());
        window.clearTimeout(stopTimer.current);
        recording.current = null;
        if (controller.signal.aborted) return;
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
      setError('O microfone está indisponível. Libere o acesso no navegador ou selecione um arquivo.');
      setPhase('idle');
    }
  }

  return (
    <WorkspaceDialog title="Compromisso por áudio" onClose={onClose}>
      <p className="agenda-help">Diga o que precisa fazer, o dia e o horário. Exemplo: «Dentista na terça às 14h».</p>
      <p className="agenda-help">Até 60 segundos e 15 MB. O primeiro uso baixa cerca de 250 MB. A gravação fica neste dispositivo.</p>
      {phase === 'idle' ? (
        <div className="agenda-audio-actions">
          {canRecord && <button className="primary" type="button" onClick={() => void record()}><Mic size={17} /> Gravar áudio</button>}
          <button className={canRecord ? 'secondary' : 'primary'} type="button" onClick={() => input.current?.click()}><Upload size={17} /> Enviar arquivo</button>
        </div>
      ) : (
        <div className="agenda-audio-actions">
          <p className="agenda-progress" role="status">{busyLabel[phase]}</p>
          {phase === 'recording'
            ? <button className="primary" type="button" onClick={() => {
              const recorder = recording.current;
              if (recorder && recorder.state !== 'inactive') recorder.stop();
            }}><Square size={15} /> Encerrar e transcrever</button>
            : <button className="secondary" type="button" onClick={onClose}>Cancelar</button>}
        </div>
      )}
      <input type="file" hidden ref={input} accept="audio/*,.wav,.webm,.mp3,.m4a,.ogg,.aac,.flac,.mp4" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void transcribe(file);
      }} />
      {error && <p className="agenda-error" role="alert">{error}</p>}
    </WorkspaceDialog>
  );
}
