// @vitest-environment node
import { it, expect, vi } from 'vitest';
import { createAttachmentStore, missingReferences } from '../lib/note-attachments';
import { createAgendaStore, monthDays, sameCommitment, type AgendaEvent } from '../lib/agenda';
import { Vault } from '../lib/vault';

const { arquivos, eventos }=vi.hoisted(()=>({
  arquivos:new Map<string,Blob>(),
  eventos:new Map<string,AgendaEvent & {user_id:string}>(),
}));
vi.mock('../integrations/supabase/client',()=>({
  createAccountClient:(scope:string)=>({
    storage:{from:()=>({
      async upload(path:string,file:Blob) {
        if(!arquivos.has(path))arquivos.set(path,file);
        throw new Error('Resposta perdida');
      },
      async download(path:string) {
        const data=path.startsWith(scope+'/')?arquivos.get(path):undefined;
        return {data,error:data?null:new Error('Sem permissão')};
      },
    })},
    from:()=>{
      let id='',owner='';
      return {
        async upsert(value:AgendaEvent&{user_id:string}){eventos.set(value.id,value);throw Error('Sem confirmação')},
        select(){return this},
        eq(k:string,v:string){if(k==='id')id=v;else owner=v;return this},
        async maybeSingle(){
          const event=eventos.get(id);
          return {data:scope===owner&&owner===event?.user_id?event:null,error:null};
        }
      }
    }
  })
}));

const conta='80000000-0000-4000-8000-000000000001';
const outra='80000000-0000-4000-8000-000000000002';

it('mantém um só anexo íntegro após perda da resposta, reenvio, lixeira e restauração', async ()=>{
  arquivos.clear();
  const app=new Vault(conta,null,null);
  const note=app.createNote({title:'Notas de exemplo'});
  const a=createAttachmentStore(conta);
  const file=new File(['teste local'],'rascunho [01].txt',{type:'text/plain'});
  const first=await a.transfer(note.id,file);
  const retry=await a.transfer(note.id,file);
  expect(retry.path).toBe(first.path);
  app.updateNote(note.id,{content:missingReferences('',[first.reference,retry.reference]).join('\n')});
  app.trash(note.id);
  expect(missingReferences(app.getSnapshot().notes[note.id].content,[retry.reference])).toEqual([]);
  app.restore(note.id);
  expect(app.getSnapshot().notes[note.id].content).toBe(first.reference);
  expect(arquivos.size).toBe(1);
  expect(await (await a.read(first.path)).text()).toBe('teste local');
  await expect(createAttachmentStore(outra).read(first.path)).rejects.toThrow();
  await expect(a.read('../'+first.path)).rejects.toThrow();
  const controller=new AbortController();
  controller.abort();
  await expect(a.read(first.path,controller.signal)).rejects.toMatchObject({name:'AbortError'});
});
it('não confirma um arquivo corrompido e distingue conteúdo novo de mesmo nome',async()=>{
  arquivos.clear();
  const a=createAttachmentStore(conta);
  const payload=new File(['x'],'um.txt');
  const ref=await a.transfer(outra,payload);
  arquivos.set(conta+'/'+ref.path,new Blob(['y']));
  await expect(a.transfer(outra,payload)).rejects.toThrow();
  const other=await a.transfer(outra,new File(['z'],'um.txt'));
  expect(other.path).not.toBe(ref.path);
});
it('confere a mesma conta, horário e título após queda e não duplica o evento',async()=>{
  eventos.clear();
  const app=createAgendaStore(conta);
  const ev={id:'teste',title:'Biblioteca',event_date:'2026-12-09',event_time:'09:30',description:'',completed:false};
  await app.save(ev);await app.save(ev);
  expect(eventos.size).toBe(1);
  expect(sameCommitment({...ev,event_time:'09:30:00'},ev)).toBe(true);
  expect(sameCommitment({...ev,title:'Outro'},ev)).toBe(false);
});
it('preserva os dias nos limites, no ano bissexto e na troca dezembro-janeiro',()=>{
  for(const [m,q] of [['0001-01-01',31],['2024-02-01',29],['2026-12-01',31],['9999-12-01',31]] as const)
    expect(monthDays(m).filter(Boolean)).toHaveLength(q);
});
