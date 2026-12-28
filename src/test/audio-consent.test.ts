// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import AgendaAudio from '../components/AgendaAudio';

const { read }=vi.hoisted(()=>({read:vi.fn(async () => ({title:'Exemplo'}))}));
vi.mock('../lib/agenda-audio',()=>({draftAgendaFromAudio:read}));

it('só oferece o arquivo após a escolha explícita e revoga essa escolha ao fechar', async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const dialog=HTMLDialogElement.prototype;
  const show=Object.getOwnPropertyDescriptor(dialog,'showModal');
  const close=Object.getOwnPropertyDescriptor(dialog,'close');
  Object.defineProperties(dialog,{showModal:{configurable:true,value:vi.fn()},close:{configurable:true,value:vi.fn()}});
  const container=document.createElement('div');
  const root=createRoot(container);
  const onDraft=vi.fn(), onManual=vi.fn();
  const mount=()=>createElement(AgendaAudio,{onDraft,onClose:vi.fn(),onManual});
  const input=()=>container.querySelector<HTMLInputElement>('input[type=file]');
  try{
    await act(async()=>root.render(mount()));
    expect(container.textContent).toContain('250 MB');
    expect(input()).toBeNull();
    expect(read).not.toHaveBeenCalled();
    await act(async()=>[...container.querySelectorAll('button')].find(e=>e.textContent==='Continuar com áudio')?.click());
    const field=input()!;
    expect(field.hidden).toBe(true);
    expect(field.tabIndex).toBe(-1);
    expect(read).not.toHaveBeenCalled();
    const file=new File(['fake'],'ensaio.wav',{type:'audio/wav'});
    Object.defineProperty(field,'files',{value:[file]});
    await act(async()=>{field.dispatchEvent(new Event('change',{bubbles:true}));await vi.dynamicImportSettled()});
    expect(read).toHaveBeenCalledTimes(1);
    expect(onDraft).toHaveBeenCalledTimes(1);
    await act(async()=>root.render(null));
    await act(async()=>root.render(mount()));
    expect(input()).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  }finally{
    await act(async()=>root.unmount());
    if (show) Object.defineProperty(dialog,'showModal',show);
    else Reflect.deleteProperty(dialog,'showModal');
    if (close) Object.defineProperty(dialog,'close',close);
    else Reflect.deleteProperty(dialog,'close');
    vi.unstubAllGlobals();
  }
});
