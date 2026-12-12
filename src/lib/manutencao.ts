// Manutenção do CRM (Fase 2B, item A): antes, as funções `garantir*` (DDL +
// escritas em massa) rodavam no CAMINHO DE RENDERIZAÇÃO de cada página, a
// cada cold start de lambda serverless — causa raiz do "~5s pra abrir".
//
// Agora elas só rodam: (1) manualmente via POST /api/admin/manutencao, ou
// (2) automaticamente, UMA vez, quando a chave `manutencao.v1` ainda não
// existe na tabela Configuracao. Cada página pesada faz no máximo 1 SELECT
// barato (memoizado por request com React.cache) para checar a chave.
import { cache } from "react";
import { db } from "@/lib/db";
import { lerMarca, marcaDeFalha, deveRodar } from "@/lib/manutencao-retentativa";
import { aplicarMigracoes, limparMunicipiosInventados, limparTelefonesFalsos, marcarVinculosManuaisAntigos, reestruturarFunilOportunidade, pararEnviosEmMassa } from "@/lib/migrations";
import { garantirRegioes } from "@/lib/regioes";
import { limparContatosIndesejados } from "@/lib/contatos-bloqueados";
import { retirarPalavrasQueBloqueiamCompradores } from "@/lib/filtro-contatos";
import { aplicarCorteInicialWhatsApp } from "@/lib/whatsapp-corte";
import { garantirColunasFunil } from "@/lib/actions";
import { garantirMaquinasNovas } from "@/lib/maquinas-garantidas";
import { garantirFichasVerificadas } from "@/lib/fichas-verificadas";

// v3: adiciona as tabelas do Orientador de Vendas (OrientadorAnalise), do
// Setor de Pós-venda (PosVendaContato) e a coluna Maquina.aplicacoes -- sem
// bumpar aqui, bancos que já tinham manutencao.v2 feita NUNCA rodariam a
// migração de novo sozinhos, e toda página que usa essas tabelas quebra
// (era o caso: "Algo deu errado" ao abrir o cadastro de cliente/Orientador/
// Pós-venda/Aplicações em produção). Bump aqui sempre que uma migração nova
// precisar rodar em bancos que já passaram pela versão anterior.
// v4: colunas de cache do Relatório de conversas (WhatsAppConversation.
// resumoRelatorio/resumoRelatorioEm). Bump aqui sempre que uma migração nova
// precisar rodar em bancos que já passaram pela versão anterior — sem isso,
// bancos com a versão antiga marcada NUNCA rodariam a migração sozinhos e
// toda página que usa as colunas novas quebra (já aconteceu em produção).
// v6: coluna Visita.googleEventId (integração real com a Google Agenda).
// v7: remove as 7 tabelas de telas excluídas (ver migrations.ts).
// v8: tabela Proposta (proposta comercial + calculadora).
// v9: tabela Cadencia (follow-up de 7 toques).
// v10: papel e probabilidade das colunas do funil.
// v11: janela de horário e limite diário da resposta automática.
// v12: respostas prontas do WhatsApp.
// v13: demandas em lista única (prioridade, origem, chave) e cidade da visita.
// v14: itens resolvidos da Central de alertas (AlertaOculto).
// v15: confirmação de visitas (status, realizadaEm, reagendadaDeId).
// v21: resolve alertas duplicados (mesmo cliente+tipo) e trava um índice
// único no banco pra nunca mais duplicar (ver migrations.ts).
// v22: índice em Cliente.aguardandoResposta e limpeza do AlertaOculto que
// "aguardando"/"atacar" não usam mais.
// v23: unifica eventos do ZEUS repetidos (mesmo erro várias vezes) num só,
// com contador de ocorrências, e trava índice único pra não duplicar de novo.
// v24: tabela ConversaExcluida + data de corte do WhatsApp (16/09/2026):
// apaga as conversas anteriores e impede que importação/histórico as traga
// de volta.
// v25: tabelas da unificação de cadastros duplicados (histórico para
// desfazer + redirecionamento dos links antigos).
// v26: tabela Evento (compromissos de vários dias na agenda).
// v30: tabelas da Central Inteligente (RelatorioDiario, IdeiaInovacao,
// PostMarketing, MemoriaCerebro).
// v31: NotaContextoCliente — o que o vendedor ensina sobre um cliente e que
// nunca apareceria na conversa do WhatsApp.
// v34: OrientadorAnalise.pedidosPendentes (ordens escritas na caixa de
// contexto, esperando confirmação) e Negociacao.observacao (tamanho do braço
// da escavadeira e se a venda é com Inscrição Estadual).
//
// v33: limpeza das cidades que a IA inventou (um cliente de Guaçuí gravado
// como sendo de Recife). Ver limparMunicipiosInventados em migrations.ts.
//
// v32: OrientadorAnalise.notaVendedor — o que o vendedor escreve na tela para
// o Orientador levar em conta.
//
// v37/v38: WhatsAppConversation.clienteVinculoManual — conversa que o vendedor
// ligou à mão a OUTRO cadastro (a negociação no nome da empresa) para de
// emprestar o nome desse cadastro ao contato. Junto vem a marcação dos vínculos
// antigos pelo telefone (marcarVinculosManuaisAntigos), que devolve o nome de
// quem conversa nas conversas já vinculadas.
//
// v39: termo de DUAS PALAVRAS na lista de contatos que não são clientes
// ("new holland") nunca batia em nada — ver motivoBloqueioComListas em
// lib/utils.ts. Com a regra corrigida, a varredura precisa rodar de novo para
// apagar quem vinha escapando, e não esperar a próxima hora do cron.
//
// v40: tabela EnvioProgramado — mensagem em massa marcada para sair mais
// tarde, com data e hora de Brasília.
//
// v41: coluna enviadosAte no EnvioProgramado — o cursor que deixa o envio
// grande sair em ondas. Sem ela, a lista que não cabe numa rodada era fechada
// como "enviado" pela metade, e o resto dos clientes não recebia nada.
//
// v42: o funil vira OPORTUNIDADE → PROPOSTA → NEGOCIAÇÃO → FATURADO, com a
// venda perdida fora do quadro (página própria). Renomeia as colunas E migra
// os estágios junto — Negociacao.estagio guarda o título, então sem esta
// migração toda negociação viraria órfã e sumiria do funil.
//
// v43: Cliente.naoPerturbe — a saída da lista de campanha ("responda SAIR").
// Veio depois de a Meta restringir o WhatsApp do vendedor por 24h: quem não
// consegue sair da lista denuncia, e denúncia derruba número muito mais rápido
// que volume.
//
// ATENÇÃO, e o motivo desta linha existir: TODA migração nova exige subir
// este número. A manutenção só roda quando a chave ainda NÃO está gravada no
// banco; com a chave antiga já em "ok", ela é pulada, a coluna nova nunca é
// criada e a tela que lê aquela coluna quebra inteira — foi exatamente o que
// aconteceu com a notaVendedor no Orientador.
// v44: a TRAVA GERAL de envio. Depois do segundo bloqueio do número, nenhuma
// mensagem sai do CRM até ele liberar na tela — e a fila de envios em massa
// que sobrou do dia é cancelada, para não retomar sozinha quando ele liberar.
//
// v45: tabela UsoTela — o Relatório de uso (quanto cada tela é aberta, de que
// aparelho, em que hora). E a parada da fila de envio (v44) passa a rodar UMA
// vez só: sem isso, esta chave nova cancelaria a fila do Marketing de novo.
//
// v46: Negociacao.resumoConversa e OrientadorAnalise.fatos — a IA não abre mais
// negociação sozinha; o vendedor transforma a conversa em oportunidade por um
// botão, e o que o Orientador leu vai junto.
//
// v47: Negociacao.checklist — a lista de tarefas de cada card do funil.
//
// v48: sem coluna nova. Tira da lista de bloqueio, UMA vez, as palavras que
// barravam comprador de verdade (prefeitura, transportadora, frete, brasil,
// central) — lib/filtro-contatos.ts. Barato: duas leituras e uma escrita em
// Configuracao.
export const CHAVE_MANUTENCAO = "manutencao.v48";

export type EtapaManutencao = { etapa: string; ok: boolean; erro?: string };

// Roda TODAS as rotinas de manutenção de uma vez (idempotentes) e devolve um
// relatório do que foi feito. Usada pela rota /api/admin/manutencao e pelo
// disparo automático de primeira execução.
export async function rodarManutencao(): Promise<EtapaManutencao[]> {
  const etapas: [string, () => Promise<void>][] = [
    ["Migrações de schema", aplicarMigracoes],
    ["Parar envios em massa (trava geral do WhatsApp)", pararEnviosEmMassa],
    ["Regiões e municípios", garantirRegioes],
    // ANTES da limpeza: senão ela apagaria de novo o comprador que a palavra
    // retirada ainda pegava.
    ["Lista de bloqueio sem prefeitura, transportadora, frete, brasil e central", async () => { await retirarPalavrasQueBloqueiamCompradores(); }],
    ["Limpeza de contatos bloqueados (contabilidade, bancos, hotéis…)", async () => { await limparContatosIndesejados(); }],
    ["Data de corte do WhatsApp (conversas antigas)", async () => { await aplicarCorteInicialWhatsApp(); }],
    ["Colunas do funil de negociações", async () => { await garantirColunasFunil(); }],
    ["Funil novo: Oportunidade → Proposta → Negociação → Faturado", async () => { await reestruturarFunilOportunidade(); }],
    ["Cidades inventadas pela IA (fora do ES)", async () => { await limparMunicipiosInventados(); }],
    ["Identificador do WhatsApp no lugar do telefone", async () => { await limparTelefonesFalsos(); }],
    ["Conversas ligadas a outro cadastro (nome do contato de volta)", async () => { await marcarVinculosManuaisAntigos(); }],
    ["Máquinas novas (pós-seed)", garantirMaquinasNovas],
    ["Fichas técnicas verificadas", garantirFichasVerificadas],
  ];

  const relatorio: EtapaManutencao[] = [];
  for (const [etapa, fn] of etapas) {
    try {
      await fn();
      relatorio.push({ etapa, ok: true });
    } catch (e) {
      relatorio.push({ etapa, ok: false, erro: e instanceof Error ? e.message : String(e) });
    }
  }
  return relatorio;
}

// A marca desta versão no banco: "ok", nada, ou "falhou:<vezes>:<quando>:<erro>".
// Um SELECT, memoizado por request.
const marcaAtual = cache(async () => {
  const cfg = await db.configuracao.findUnique({ where: { chave: CHAVE_MANUTENCAO } }).catch(() => null);
  return lerMarca(cfg?.valor);
});

// Chamado no layout, antes de qualquer tela. Faz no máximo 1 SELECT quando a
// manutenção já rodou (caso normal). Na primeira vez em um banco novo, grava
// a chave ANTES de rodar (lock otimista — evita duas lambdas rodando juntas
// ao mesmo tempo) e então executa a manutenção completa uma única vez.
//
// Falhou? A marca guarda a falha e a PRÓXIMA tentativa espera: 5 min, 30 min,
// 2 h, depois 1 vez por dia. Antes ela apagava a marca e rodava tudo de novo
// na tela seguinte — por horas, oito tabelas reescritas a cada clique. Foi
// isso que esgotou a cota do banco e deixou o CRM uma semana fora do ar.
export async function garantirManutencaoSeNecessario(): Promise<void> {
  const marca = await marcaAtual();
  if (!deveRodar(marca, Date.now())) return;
  const vezesAntes = marca.estado === "falhou" ? marca.vezes : 0;
  try {
    // O lock: quem consegue gravar "ok" primeiro, roda. As outras lambdas
    // leem "ok" e seguem. Se a rodada falhar, o "ok" é trocado pela falha.
    if (marca.estado === "nunca") {
      await db.configuracao.create({ data: { chave: CHAVE_MANUTENCAO, valor: "ok" } });
    } else {
      // Já existe (falhou antes): só ganha o lock quem trocar o valor ANTIGO.
      const r = await db.configuracao.updateMany({
        where: { chave: CHAVE_MANUTENCAO, valor: { startsWith: "falhou:" } },
        data: { valor: "ok" },
      });
      if (r.count === 0) return; // outra lambda já pegou
    }
  } catch {
    return; // outra lambda já está cuidando disso ou o banco não está pronto
  }
  const relatorio = await rodarManutencao().catch((e) => {
    console.error("[manutencao] falhou inteira:", e);
    return [{ etapa: "geral", ok: false, erro: String(e) }] as EtapaManutencao[];
  });
  const falhou = relatorio.filter((e) => !e.ok);
  if (falhou.length) {
    const resumo = falhou.map((e) => `${e.etapa}: ${e.erro}`).join(" | ");
    console.error("[manutencao] etapas com erro:", resumo);
    await db.configuracao
      .update({ where: { chave: CHAVE_MANUTENCAO }, data: { valor: marcaDeFalha(vezesAntes, Date.now(), resumo) } })
      .catch(() => {});
  }
}

/** Para a tela: em dia, nunca rodou, ou falhou (quantas vezes, quando, por quê). */
export async function situacaoDaManutencao() {
  return marcaAtual();
}
