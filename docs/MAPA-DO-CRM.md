# Mapa do CRM

Estudo do código inteiro, feito em 12/12/2026 sobre o commit `e4081bc` (o mesmo
que está em produção na Vercel). **Só leitura**: nada foi corrigido por causa
deste estudo. O que precisa de decisão está na seção 10, item a item, com o
motivo. A conexão do WhatsApp e a transcrição de áudio estão sendo mexidas em
outra sessão: aparecem aqui só como descrição, e os achados nelas estão
marcados "(área do WhatsApp — não mexer agora)".

---

## 1. A ideia

Um CRM de **um vendedor de máquinas pesadas** (New Holland Construction e
Dynapac, no Espírito Santo), usado sobretudo **no celular, na rua**. O centro
de tudo é a conversa do WhatsApp:

1. A mensagem chega (Evolution API) e vira conversa no CRM.
2. A IA lê: cria/acha o cliente, classifica a conversa, extrai máquina, valor,
   pagamento, cidade e visita combinada, e o **Orientador de Vendas** monta a
   leitura (resumo, próxima ação, objeções, coaching, resposta sugerida).
3. O vendedor decide: responde pelo WhatsApp do celular (o CRM é espelho, não
   envia a conversa individual), **transforma a conversa em oportunidade**
   (botão, desde a v46 — a IA não abre mais negociação sozinha) e conduz o card
   pelo funil até FATURADO.
4. Faturado vira financeiro/comissão e entra no pós-venda (marcos de 30, 90…
   dias, aniversário, indicação).

Em volta disso: agenda de visitas com mapa e Google Agenda, envio em massa
controlado (Marketing), material de venda (fichas técnicas, comparativo,
calculadora, proposta de uma página com TCO), treino (Academia, "Como você
vende") e um modo **sem sinal** para trabalhar na rua sem internet.

Princípios que o código segue (ver `CLAUDE.md`): o padrão nunca é o que machuca
(envio nasce travado, IA paga nasce bloqueada), toda tela diz quando falhou, e
nada que gere fatura sem perguntar.

## 2. Números (medidos no código)

| | |
|---|---|
| Telas (`page.tsx`) | 38 (32 de uso, 4 só redirecionam, login, aviso de configuração) |
| Rotas de API | 59 |
| Rotinas automáticas (crons) | 14, disparadas por um agendador único |
| Tabelas no banco | 41 |
| Linhas de código (`src`) | 84.680 |
| Testes | 1.813, em 134 arquivos — todos passando |

## 3. Onde roda e onde ficam os dados

| Peça | Onde | Observação |
|---|---|---|
| Aplicação (Next.js 14, App Router) | **Vercel**, projeto `crm` (time `grupo-e-union`) | Produção sai da branch `claude/relaxed-cori-5c3g4l`. O `vercel.json` desliga deploy da `claude/projeto-zeus-merge-deploy-jc6p7x`. Outras branches geram só *preview*. |
| Banco | **Postgres no Neon** (plano grátis), via Prisma | `DATABASE_URL` (pool) e `DATABASE_URL_UNPOOLED`. Banco de emergência: `DATABASE_URL_PROVISORIO` + "Trazer os dados do banco provisório". |
| WhatsApp | **Evolution API** num servidor próprio (pasta `evolution/`) | `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE`. Z-API (pago) continua como alternativa no código (`lib/zapi.ts`). |
| Arquivos de mídia | Banco (base64/URL) e rota `/api/foto/[nome]`, `/api/whatsapp/midia/[id]` | |
| Cópia para uso sem sinal | No próprio aparelho (service worker + IndexedDB) | `lib/sw-codigo.ts`, `lib/sem-sinal-*.ts`. |
| Configurações, marcas de manutenção, contadores | Tabela `Configuracao` (chave/valor) | Inclui a chave de manutenção (`manutencao.v47`) e a última execução de cada robô. |

Segredos: só em variáveis de ambiente da Vercel (lista na seção 7). Chave de IA
pode também ser gravada pela tela (Configurações → chaves), nunca exibida por
extenso.

## 4. Telas — pelo menu

O menu (`lib/menu.ts`) tem 5 grupos; o vendedor pode esconder e reordenar
itens (botão "Reorganizar menu"). "Central Inteligente" e "Configurações" são
fixos.

### Principal

| Tela | Rota | O que faz | Botões e comandos principais |
|---|---|---|---|
| **Dashboard** | `/dashboard` | Painel do dia: termômetro comercial (o que está na mesa), o funil agora, ritmo para a meta, agenda, "chegou a hora" (interesse futuro), clientes conversados no WhatsApp por janela, evolução de vendas, vendas por linha, ticket médio, ranking de clientes, cidades que mais compram (mapa). | Links para Visitas, Orientador, Negociações. |
| **Alertas** (Central de alertas) | `/alertas` | Tudo o que pede ação num lugar: rascunhos da IA, clientes aguardando resposta, alertas do ZEUS, **pós-venda** vencido, visitas de hoje/amanhã, demandas com prazo, licitações, eventos do sistema. Contador no menu. | "Histórico e contato", "WhatsApp", resolver/ocultar alerta. |
| **Orientador de Vendas** | `/orientador` | Por quem começar hoje: clientes com conversa no período, na ordem de atacar, com temperatura e próxima ação. | "Conversa", "Visita", "Zerar e recomeçar", período. |
| **Negociações** (funil) | `/negociacoes` | Quadro OPORTUNIDADE → PROPOSTA → NEGOCIAÇÃO → FATURADO, com totais, previsão ponderada e filtro por período. Cada card: cliente, máquina, valor, visita, próxima ação, **checklist**, troca. | "Nova Negociação", arrastar card, ⋮ → "Venda perdida", "Editar", "Proposta", "Excluir", checklist (marcar/editar/adicionar/apagar), colunas: "Nova coluna", "Renomear", "Papel e chance", "Negociação Antiga", "Excluir coluna"; ao cair em FATURADO pergunta "Sim, foi hoje" / "Informar data". |
| **Demandas** | `/pipeline` (rota antiga, nome novo) | Lista única de tarefas por prazo (atrasadas, hoje, semana, depois): as anotadas e as que o CRM cria (marcos de pós-venda, próxima ação do Orientador, Cérebro). Checklist em texto por demanda. | Nova demanda, concluir (círculo), editar, áudio (`/api/demandas/audio`). |
| **WhatsApp** (Atendimento) | `/atendimento` | Três colunas: lista de conversas, a conversa, e o painel do Orientador (cliente, Negociação, leitura do Orientador, visitas, "O que o Orientador precisa saber"). | "Transformar em oportunidade", "Excluir do funil", "Vincular a uma negociação", "Excluir conversa", "Reanalisar", "Usar resposta do Orientador", "Abrir no WhatsApp", respostas prontas, apagar mensagem, seleção múltipla, importar conversa exportada, "Verificar o recebimento". Subtela: `/atendimento/relatorio` (PDF das conversas do período). |
| **Visitas** | `/visitas` | Calendário/agenda, mapa da semana no ES com rota, colunas de realizadas / não realizadas / reagendadas, compromisso fixo de segunda. Sincroniza com a Google Agenda. | Agendar, confirmar realizada (✓), "Não reagendar, só marcar como não realizada", "Abrir rota no Google Maps", "OpenStreetMap", "Abrir cadastro", "Reconectar com o Google". |
| **Modo sem sinal** | `/sem-sinal` | Funciona sem internet: lista do que foi guardado, agendar visita e abrir negociação offline; sobe tudo pelo mesmo caminho da tela normal quando a rede volta. | "Entrar", "Agendar visita", "Nova negociação", "Voltar ao CRM". |
| **Clientes** | `/clientes` | Carteira com busca instantânea, filtro por município, seleção em lote. Exclui prospects sugeridos pela IA. Ficha: `/clientes/[id]` (dados, visitas, negociações, linha do tempo, frota, pós-venda). | "Novo cliente", "Importar" (colar texto / Excel, CSV, PDF), "Conectar conta Google" (contatos), "Selecionar", "Excluir todos" (não-clientes); na ficha: "Editar dados", "Agendar visita", "Registrar visita", "Gerar Negociação", "WhatsApp". |
| **Marketing** | `/marketing` | Mensagem para a carteira (envio em massa programado, em ondas). Os posts para redes saíram. | "Criar arte com IA", programar envio, **trava de envio**: "Liberar envio" / cancelar fila. |

### Vendas

| Tela | Rota | O que faz | Botões |
|---|---|---|---|
| **Fichas Técnicas** | `/maquinas/fichas` | Catálogo próprio (New Holland, Dynapac) e de concorrentes, com ficha técnica. | Editar, filtro por marca. |
| **Comparativo** | `/comparativo` | Sua máquina × concorrentes, sugestão automática por categoria/peso, argumentos. | "Adicionar", "Restaurar sugestão automática", "Imprimir / PDF", notas por máquina. |
| **Máquinas Usadas** | `/usadas` | Estoque de seminovos; a usada recebida na troca entra sozinha ao faturar. | "Nova máquina", "Anexar foto", trocar status, anúncio para WhatsApp. |
| **Calculadora de combustível** | `/calculadora` | Economia New Holland × concorrente, avulsa. | "Limpar". |
| *(pelo card)* **Proposta** | `/negociacoes/[id]/proposta` | Proposta de uma página + custo por hora / TCO, em PDF. | "Abrir PDF", "Comparar com um concorrente (TCO)", "Recalcular pela calculadora". |

### Treinamento

| Tela | Rota | O que faz |
|---|---|---|
| **Como você vende** | `/como-voce-vende` | O Orientador virado para o vendedor: padrões dele, motivos de perda, plano de estudo. |
| **Academia de Vendas** | `/academia` | Etapas da venda com falas prontas, trilha com módulos, provas e certificação, treino de cenário com IA. |

### Análise

| Tela | Rota | O que faz |
|---|---|---|
| **Financeiro** | `/financeiro` | Faturamento e comissão (0,5% sobre o valor). Subtelas: `/financeiro/faturadas`, `/financeiro/comissoes`, `/financeiro/comissoes-futuras`, `/financeiro/mes/[mes]`, `/financeiro/valor-maquinas`. Botão de comissão paga por mês. |
| **Vendas Perdidas** | `/vendas-perdidas` | Perdidas fora do funil, com motivo, para análise. |
| **Números do piloto** | `/piloto` | Os números prometidos à diretoria: tempo até a 1ª resposta, conversas que viraram negociação, esfriando. |
| **Relatório de uso** | `/relatorio` | Quanto cada tela é usada, por aparelho e hora, com metas. |

### Sistema

| Tela | Rota | O que faz |
|---|---|---|
| **Central Inteligente** | `/cerebro` | Aba **Cérebro**: grafo do que ele analisa, chat com o agente (pode agir no CRM com confirmação), "realidade do negócio", aprendizado do Orientador, "Mandar no meu WhatsApp". Aba **ZEUS**: saúde do sistema, robôs, provedores de IA, erros. |
| **Conexão WhatsApp** | `/conexao` | Estado da instância Evolution, QR, "Desconectar", "Refazer do zero". *(área do WhatsApp)* |
| **Auditoria** | `/auditoria` | Rastro de tudo o que a IA, o sistema e o usuário fizeram, com filtros. |
| **Configurações** | `/configuracoes` | Área de atuação (estados/cidades), integração Google, parâmetros do negócio, contatos bloqueados, clientes duplicados (unir), cadastros lixo, visibilidade do menu, manutenção do banco, cotação do café, **volta do banco provisório**. |

### Fora do menu

| Rota | Situação |
|---|---|
| `/` | Manda para `/dashboard`. |
| `/maquinas` | Manda para `/maquinas/fichas` ("Modelos em Foco" saiu). |
| `/pos-venda` | Manda para `/alertas?grupo=posvenda` (o pós-venda vive na Central de alertas). |
| `/zeus` | Manda para `/cerebro?aba=zeus`. |
| `/login`, `/config-necessaria` | Senha única (`APP_PASSWORD`); aviso quando falta configuração. |

## 5. Modelo de dados

41 tabelas em `prisma/schema.prisma`. Agrupadas pelo assunto:

**Clientes**
- `Cliente` — cadastro (nome, telefone, município, status `cliente|potencial|nao_cliente`, origem, lead score, resumo, perfil DISC, interesse futuro, não perturbe, aniversário, indicação, vínculo com Google Contatos).
- `Municipio` (com coordenadas, "fora da área"), `ClienteMaquina` (frota do cliente), `NotaContextoCliente` (o que o vendedor contou), `ContatoBloqueado`, `ClienteRedirecionamento` / `UnificacaoClientes` / `LimpezaClientes` (unir duplicados e desfazer limpeza).

**Negócios e funil**
- `Negociacao` — o card: cliente, marca/modelo, valor, pagamento (`tipoPagamento`: à vista, financiamento, consórcio, CRD PME) com os campos de cada um (banco, entrada, cotas, parcelas), estágio (título da coluna), status `aberta|ganha|perdida`, motivo da perda, termômetro, próxima ação, visita, **faturadoEm**, comissão paga, usada na troca, `resumoConversa` (v46), `checklist` (v47).
- `ColunaFunil` — as colunas, com **papel**: `em_negociacao` (Oportunidade, 20%), `banco` (Proposta, 50% — proposta para crédito no banco do cliente ou Banco CNH), `confirmada` (Negociação, 80%), `faturado` (100%), `perdida` (fora do quadro).
- `Proposta` — a proposta de uma página/TCO de uma negociação (JSON em `dados`, `enviadaEm`).
- **Proposta em banco**: não é tabela própria. É a coluna de papel `banco` + os campos de financiamento da `Negociacao`. A montagem da pasta de crédito do Banco CNH é feita fora do CRM (habilidade `proposta-banco-cnh`).
- **Nota fiscal**: **não existe** no modelo. Faturar é mover para FATURADO e gravar `faturadoEm`; não há número de NF, chave ou PDF da nota. A IA reconhece "nota fiscal" como tipo de documento recebido no WhatsApp, só isso.

**Pós-venda**
- `PosVendaContato` (ligação, visita, manutenção, peça vendida, indicação pedida…). Os **marcos** (30, 90… dias do faturamento) são calculados em `lib/pos-venda-marcos.ts`; o pendente aparece em Alertas e vira demanda.

**Visitas e agenda**
- `Visita` (data, cidade, status `agendada|realizada|nao_realizada`, reagendamento, `googleEventId`), `Evento` (compromissos da agenda que não são visita).

**Tarefas**
- `TarefaKanban` — as Demandas (coluna `demandas`/`demandas_concluida`, prazo, prioridade, origem, checklist em texto).

**WhatsApp** *(área do WhatsApp)*
- `WhatsAppConversation`, `WhatsAppMessage` (com rascunho, mídia, transcrição), `WhatsAppSettings`, `ConversaExcluida`, `RespostaPronta`, `EnvioProgramado` e `MidiaEnvio` (envio em massa).

**IA, Orientador e Cérebro**
- `OrientadorAnalise` (uma por cliente: leitura, coaching, notas do vendedor, pedidos, `fatos` v46), `EstiloDeFala`, `EstrategiaVenda`, `CerebroSession` / `CerebroMessage` / `MemoriaCerebro`, `RelatorioDiario`, `IdeiaInovacao`.

**Material de venda**
- `Maquina` (catálogo próprio e concorrente), `NotaMaquina`, `MaquinaUsada`.

**Sistema**
- `Configuracao`, `AuditLog`, `Alerta`, `AlertaOculto`, `ZeusEvent`, `UsoTela`.

**Sem uso ou quase** (ver 10.3): `Cadencia`, `PostMarketing`.

## 6. Robôs automáticos

Um agendador único (`lib/agendador.ts`, chamado por `/api/cron/tudo`) decide o
que está na hora. Quem chama: um agendador externo grátis (cron-job.org, a cada
~15 min), a "batida" que o próprio app dá enquanto está aberto
(`/api/agendador/batida`) e, como rede de segurança, o único cron diário da
Vercel (plano Hobby). O aniversário tem um cron diário próprio.

| Robô | Frequência | O que faz |
|---|---|---|
| `agnes-dispatch` | 1 min | Fallback do despacho: Orientador + resposta sugerida das mensagens novas. |
| `zeus-pipeline` | 1 min | Fallback do processamento de mensagens (cliente, classificação, extração). |
| `mensagens-programadas` | 1 min | Envio em massa programado, em ondas, respeitando a trava. |
| `whatsapp-retry` | 5 min | Reenvio do que falhou. *(WhatsApp)* |
| `whatsapp-vigia` | 5 min | Vigia a conexão. *(WhatsApp)* |
| `zeus-tick` | 5 min | Higiene, alertas, lead score, esfriando. |
| `mercado` | 30 min | Cotações (café, dólar…) e licitações do PNCP. |
| `google-contatos` | 1 h | Sincroniza Google Contatos. |
| `zeus-diario` | 9h | Briefing do dia no WhatsApp do vendedor. |
| `aniversarios` | 8h | Mensagem de aniversário (rótulo próprio). |
| `relatorio-diario` | 19h | Relatório do dia. |
| `radar-inovacao` | 20h | Ideias de inovação. |
| `academia-atualizar` | seg 8h | Atualiza a Academia. |
| `orientador-aprender` | seg 5h | Aprende com o histórico real do vendedor. |

## 7. Integrações

| Serviço | Para quê | Onde no código | Variáveis |
|---|---|---|---|
| **Evolution API** (WhatsApp) | Receber mensagens (webhook `/api/webhooks/evolution`), enviar envio em massa/aniversário/briefing, mídia, QR e status. | `lib/evolution.ts`, `lib/zapi.ts` (camada que escolhe o provedor), `evolution/` | `EVOLUTION_*` |
| Z-API (alternativa paga) | Mesmo papel, se configurada. | `lib/zapi.ts`, `/api/webhooks/zapi`, `/api/zapi/*` | `ZAPI_*` |
| **Google Agenda** | Visita vira evento (e some junto). | `lib/integrations/google.ts`, `/api/google/auth`, `/api/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| **Google Contatos** | Importa/sincroniza contatos para Clientes. | `lib/google-contatos.ts`, cron `google-contatos` | `GOOGLE_PEOPLE_API_URL` |
| **Banco (Postgres/Neon)** | Tudo. Manutenção idempotente por chave, conserto de coluna que falta, banco do zero, volta do provisório. | `lib/db.ts`, `lib/migrations.ts`, `lib/manutencao.ts`, `lib/coluna-que-falta.ts`, `lib/banco-do-zero.ts`, `lib/trazer-provisorio.ts` | `DATABASE_URL*` |
| **IA** | Texto (Gemini primeiro; Groq, OpenAI, Anthropic, DeepSeek de reserva), imagem, PDF, transcrição. **Trava de pago** (`IA_SOMENTE_GRATUITOS`, `pagoLiberado()`), teto diário do Orientador (250). | `lib/ai/*`, `lib/integrations/transcription.ts` | `GEMINI_*`, `GROQ_*`, `OPENAI_*`, `ANTHROPIC_*`, `DEEPSEEK_*`, `ORIENTADOR_TETO_DIARIO`, `ZEUS_ORCAMENTO_IA_DIARIO` |
| **PNCP** | Licitações de máquinas no ES. | `lib/licitacoes.ts`, cron `mercado` | — |
| Cotações | Café (ES), dólar, arábica — faixa no rodapé. | `lib/cafe-*.ts`, `/api/mercado/ticker` | — |
| **Web Push** | Notificação de mensagem nova no celular. | `lib/push.ts`, `/api/push/subscribe` | `VAPID_*` |
| GitHub (ZEUS autofix) | Abrir correção automática de erro. | `lib/zeus/autofix.ts` | `ZEUS_AUTOFIX_*` |

Login: senha única (`APP_PASSWORD`, cookie assinado com `AUTH_SECRET`). Robôs:
`CRON_SECRET`.

## 8. Travas de segurança (o que impede estrago)

- **Envio de WhatsApp** nasce pausado; só a palavra exata `liberado` libera (`lib/whatsapp-pausa.ts`). Envio automático grava rótulo próprio (`ROTULO_ENVIO_MASSA`, `ROTULO_ANIVERSARIO`) e entra em `NAO_E_RESPOSTA`.
- **IA paga** bloqueada por padrão; todo caminho novo pergunta `pagoLiberado()`.
- **Manutenção do banco** roda uma vez por chave; a falha espera 5 min → 30 min → 2 h → 1×/dia.
- **Tela caída diz o motivo** (`lib/saude-banco.ts`, `/api/diag`).
- **Coluna que falta** é criada na hora pelo `lib/db.ts` (tabela inteira não).
- **Modo sem sinal** sobe pelos mesmos caminhos da tela com internet.

## 9. Saúde verificada agora

| Verificação | Resultado |
|---|---|
| Tipos (`tsc`) | ✅ sem erro |
| Lint (`eslint`) | ✅ sem erro nem aviso |
| Testes (`vitest`) | ✅ 1.813 passando |
| Build (`next build`) | ✅ sem aviso |
| Produção (Vercel, últimos 7 dias) | ⚠️ ver 10.1 — tempo esgotado em 2 robôs, falhas do PNCP, Gemini 503 |
| Dependências (`npm audit`, só produção) | ⚠️ 20 vulnerabilidades: 3 críticas, 11 altas, 6 moderadas |

---

## 10. Problemas e o que decidir

Cada item: o que é, por que importa, sugestão. Nada foi alterado.

### 10.1 Erros e falhas de verdade

1. **Risco de conflito: a branch `claude/laughing-davinci-juaqf8` usa as mesmas chaves de manutenção para outra coisa.** Nela, v45 = tabelas do Suporte (Ticket…) e v46 = Metas (Meta, Recompensa). Em produção, v45 = UsoTela, v46 = conversa→oportunidade e v47 = checklist — e o banco já tem `manutencao.v46` e `v47` gravadas como "ok". **Se aquela branch for juntada como está, a manutenção dela nunca roda**: as tabelas Ticket/Meta não são criadas, e o conserto automático não cria tabela inteira → Suporte, Metas e o "Meu mês" do Dashboard quebram. Ela também está 9 commits atrás (sem a conversa→oportunidade nem a checklist). *Sugestão:* ao juntar, subir a chave para **v48** e conferir com código novo × banco velho. Também traz a renomeação "CRMaquinas".
2. **Dois robôs estouram o tempo de 60 s**: `zeus-tick` e `mercado` — 13 vezes em 7 dias, a última hoje às 13:29 UTC. Robô cortado no meio não termina o que começou (alertas, lead score, licitações). *Sugestão:* dividir o trabalho em lotes menores ou subir o limite (`maxDuration`) desses dois.
3. **Licitações do PNCP falham quase todo dia** (tempo esgotado, conexão recusada, 503) — é o site do governo. Contribui para o item 2, porque o `mercado` espera por ele. *Sugestão:* tempo menor por consulta e não bloquear as cotações por causa das licitações.
4. **Gemini sobrecarregado (503)** no briefing das 9h (2 vezes); o CRM tenta o próximo provedor, então não parou. Só registro.
5. **Vulnerabilidades em dependências** (produção): `next` 14.2.18 (crítica: negação de serviço por server actions), `jspdf` (crítica), `cross-spawn` (crítica, só Windows), `dompurify` (XSS), `exceljs`/`unzipper` (zip slip), `zod`, `postcss`, `nanoid`… *Sugestão:* atualizar `next` para o último 14.2.x e `jspdf`/`dompurify`, com a bateria completa; `npm audit fix --force` não, porque quebra versões.
6. **Aviso `url.parse()` depreciado** nos robôs `whatsapp-vigia` e `zeus-tick` (11 vezes). Vem de alguma biblioteca. Não quebra hoje. *(o vigia é área do WhatsApp — não mexer agora)*
7. **`CLAUDE.md` aponta para coisas que não existem mais:**
   - Item 4 cita o `ExportarDadosCard` como exemplo; o componente não existe mais.
   - Item 7 manda usar o Chromium em `/opt/pw-browsers/chromium-1194/...`, que não existe; hoje é `/opt/pw-browsers/chromium` (ou `chromium-1243`).
   *Sugestão:* corrigir o texto.
8. **"Exportar os dados" sumiu da tela**: a rota `/api/exportar/[tipo]` existe, mas nenhum botão a chama. Se ele quer poder baixar os dados, falta o botão. Se não, a rota sobra.

### 10.2 Código que nada usa (pode sair, se ele concordar)

| Arquivo | Por quê |
|---|---|
| `src/components/BotaoRemoverEvento.tsx` | Nenhuma tela importa. |
| `src/components/CerebroChat.tsx` | Substituído pelo chat da `CentralCerebro`. |
| `src/components/NextBestAction.tsx` | Nenhuma tela importa (a lógica segue em `lib/zeus/nextbestaction.ts`). |
| `src/components/RegistroVisitaVoz.tsx` | Nenhuma tela importa → a ação `registrarVisitaPorVoz` (em `lib/actions.ts`) também ficou sem uso. O relato por voz vive hoje no lembrete das visitas do dia. |
| `src/components/ResumoClienteForm.tsx` | Nenhuma tela importa. |
| `src/lib/contexto-cliente-actions.ts` | Nenhum chamador. |
| `src/lib/whatsapp-importacao-actions.ts` | Nenhum chamador. *(área do WhatsApp — não mexer agora)* |
| `src/lib/finance.ts`, `src/lib/limpeza-falhadas.ts`, `src/lib/marketing-regra.ts` | Só os testes usam; o app não. Ou volta a ser usado, ou sai junto com o teste. |
| Rotas `/api/conversations/[id]/media`, `/api/whatsapp/import-history`, `/api/whatsapp/settings` | Nenhuma tela chama (a importação saiu da Conexão em 03/11). *(área do WhatsApp — não mexer agora)* |

### 10.3 Tabelas que não fazem mais sentido

| Tabela | Situação |
|---|---|
| `Cadencia` | Nenhuma linha de código lê ou grava. Era a cadência de toques por perfil de cliente, que não foi adiante. |
| `PostMarketing` | Só uma contagem na Central Inteligente; a geração de posts para redes saiu do Marketing ("deixa só mensagens para clientes"). |

Apagar tabela é **migração destrutiva**: precisa de decisão dele, de passo no
`trazer-provisorio` e de regerar o DDL. Pode simplesmente ficar.

### 10.4 Higiene do repositório

- **13 branches** no GitHub, várias antigas (`projeto-zeus-fase-2-…`, `phase-0-1`, `fase-5`, `merge-fase5-into-deploy`, `zeus-fase-2b-corrections`, `elegant-hamilton`, `inspiring-pascal`, `sweet-ramanujan`, `nifty-carson`). Produção sai de `relaxed-cori`. *Sugestão:* ele decidir quais apagar; antes, conferir que nada nelas falta na produção (a `laughing-davinci` tem trabalho que **não** está em produção — item 10.1.1).
- `vercel.json` desliga o deploy da `projeto-zeus-merge-deploy`, mas o `CLAUDE.md` manda empurrar para ela "sempre". Funciona (é cópia), mas confunde. *Sugestão:* o `CLAUDE.md` dizer qual das duas vai para produção.
- Nome da rota `/pipeline` para a tela **Demandas** e arquivo `lib/zapi.ts` para o provedor Evolution: nomes históricos mantidos de propósito (links guardados, ~20 imports). Só registro.

### 10.5 Lacunas de produto (não são defeito — para ele pensar)

- **Nota fiscal**: o CRM não guarda número/chave/PDF da NF da venda faturada.
- **Proposta ao banco**: não há registro de qual banco, quando foi enviada e qual foi a resposta (aprovado/negado) — só o campo "banco" do financiamento e a coluna PROPOSTA.

## 11. O que este estudo não conferiu

- O banco de produção por dentro (contagens, dados): não há acesso daqui.
- Os logs de produção além de 7 dias e só os de erro (Vercel).
- Telas abertas no navegador uma a uma: o mapa vem do código; as telas
  conferidas no navegador nesta sessão foram WhatsApp, Negociações e o funil.
- A conexão do WhatsApp e a transcrição: só lidas, nada testado (outra sessão
  está mexendo).
