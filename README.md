# Nexo

Aplicativo pessoal de notas conectadas, planilhas e fórmulas, em português.

Produção: https://nexo-second-brain.vercel.app/

## Executar

Use Node.js 22 ou superior. Aplique `database/schema.sql` no SQL Editor de um projeto Supabase vazio. Em seguida, aplique `database/migrations/20261208_agenda_attachments.sql`. Copie `.env.example` para `.env.local` e preencha a URL e a chave publicável do seu projeto. Rode `npm ci` e `npm run dev`. Para validar, use `npm test` e `npm run build`.

O site abre na demonstração local quando o ambiente não tem a URL e a chave publicável do Supabase. As notas da demonstração ficam no navegador.

## Recursos

- Notas Markdown, pastas, tags, favoritos, busca, nota diária, lixeira com restauração.
- Links `[[Título]]`, backlinks e grafo interativo com D3 Force. Arraste os nós para fixá-los, mova o fundo para navegar e use a roda do mouse ou dois dedos para dar zoom. As posições fixadas ficam no dispositivo.
- KaTeX para matemática inline e em bloco; calculadora segura sem eval.
- Planilhas A1, intervalos, operações e SOMA/MÉDIA/MÍNIMO/MÁXIMO (também em inglês), exportação CSV.
- Importação Markdown/texto, exportação de nota e backup JSON.
- Cadastro/login por e-mail, cache por usuário, fila persistente, sincronização por foco/retorno de conexão e a cada 12 segundos, conflitos explícitos.
- PWA com manifesto, ícones e cache do aplicativo. É preciso abrir online ao menos uma vez.
- Modo demo apenas local, claramente identificado.

## Autenticação e privacidade

Em Authentication → URL Configuration no Supabase, use o endereço do seu aplicativo como Site URL e inclua o endereço exato nas Redirect URLs. Para desenvolvimento, adicione a URL local mostrada pelo Vite. Para cadastro por e-mail fora da equipe do projeto, configure um provedor SMTP e mantenha a confirmação de e-mail ligada.

O banco aplica políticas de segurança por linha (RLS) em notas, planilhas e pastas. A conta autenticada só pode ler e alterar as linhas de sua propriedade. As requisições de cada espaço usam a sessão da própria conta, inclusive durante uma troca de login. O cache offline também é separado por conta e fica no navegador.

O repositório contém o código e um modelo de configuração. Mantenha os arquivos de ambiente, backups pessoais, chaves administrativas e credenciais SMTP fora do Git. O frontend precisa apenas da chave publicável. Para conferir as permissões de um projeto, execute `database/isolation-test.sql` no SQL Editor. O teste simula duas contas e desfaz as alterações ao terminar.

## Anexos, agenda e áudio

O bucket privado `note-attachments` aceita arquivos de até 20 MiB no caminho `<user_id>/<note_id>/<arquivo_uuid>`. O aplicativo guarda as referências no Markdown e lê os arquivos com a conta que os enviou. Os arquivos permanecem acessíveis para restauração da nota da lixeira. A exportação Markdown e o backup JSON incluem as referências. Mantenha uma cópia dos arquivos originais para uso fora do Nexo.

A tabela `agenda_events` aceita `id` UUID, `user_id` da sessão, `title` de até 160 caracteres, `event_date` no formato `YYYY-MM-DD`, `event_time` opcional, `description` opcional de até 2.000 caracteres e `completed`. A consulta usa o primeiro dia do mês inclusive e o primeiro dia do mês seguinte exclusivo. Use o mesmo `id` para reenviar uma criação após falha de conexão. Título vazio e dados fora dos limites geram erro de validação. A conta precisa de uma sessão válida para sincronizar a agenda e acessar os anexos.

`draftAgendaFromAudio` devolve a transcrição e uma sugestão para revisão, com data e hora vazias quando a fala é ambígua ou omite esses campos. Por exemplo, «reunião amanhã às nove» produz o título `reunião`, a data de amanhã no fuso do dispositivo e o horário `09:00`. Cada arquivo pode ter até 15 MiB e 60 segundos. A primeira transcrição baixa cerca de 250 MB do modelo Whisper. A gravação é processada no navegador. Ao salvar, o Nexo sincroniza os campos do compromisso.

### Publicação e recuperação

Em um ambiente existente, aplique somente a nova migração antes de publicar o aplicativo. A migração adiciona uma tabela e um bucket e preserva as notas, planilhas e pastas existentes. Rode `database/agenda-isolation-test.sql` para conferir as permissões com duas contas fictícias e reversão dos registros de teste. Em caso de falha no aplicativo, volte à publicação anterior e mantenha a tabela e o bucket para preservar os dados já gravados. Confira a presença da migração no Supabase antes de tentar aplicá-la novamente.

## Limites

O grafo exibe até 150 notas filtradas. Planilhas podem ter até 500 linhas e 52 colunas. O cache local está sujeito à cota do navegador. A importação JSON cria novas cópias ativas com novos identificadores.

A navegação é responsiva, mas instalação/offline em aparelho físico e sincronização autenticada entre aparelhos ainda exigem validação. Testes automatizados cobrem fórmulas, referências, fila offline e conflitos. Banco separado com RLS por proprietário; teste transacional em `database/isolation-test.sql`.

## Hospedagem

Vercel, projeto `nexo-second-brain`. Build: `npm run build`; saída `dist`. Banco e autenticação: Supabase. O app não usa Lovable em execução nem API de IA paga.
