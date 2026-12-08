# Editor com anexos e agenda mensal

O Nexo oferece um editor Markdown único com formatação no próprio texto. A agenda reúne compromissos do mês e aceita uma sugestão gerada de um áudio.

| Cenário | Resultado verificável |
| --- | --- |
| Abrir uma nota existente | O texto fica editável de imediato. Links entre notas, listas de tarefas, fórmulas e arquivos aparecem no editor. |
| Colar uma imagem ou selecionar arquivos | Insere uma referência perto do cursor. Imagens raster aparecem na nota, outros arquivos podem ser baixados. |
| Trocar de nota ou falhar um envio | O arquivo fica na nota de origem. O editor conserva as outras edições e indica os arquivos que precisam ser reenviados. |
| Marcar um compromisso manualmente | Aparece no dia e no mês certos, inclusive depois de recarregar. É possível editar, concluir e excluir. |
| Gravar ou enviar áudio | A transcrição sugere um evento. A pessoa confere e pode corrigir título, data e hora antes de salvar. |
| Navegar sem mouse e em tela pequena | É possível escrever, anexar arquivos, selecionar um dia e abrir os formulários da agenda. |

O texto continua Markdown. As referências usam `nexo-file:<noteId>/<uuid>` e nunca gravam URLs temporárias. Anexos de contas usam o bucket privado `note-attachments` e a agenda usa `agenda_events`, sempre com a sessão da conta ativa. A demonstração guarda arquivos e compromissos neste navegador. O fluxo de áudio reutiliza o modelo local existente.
