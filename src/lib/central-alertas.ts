// Central de alertas: reúne num lugar só tudo o que pede ação do vendedor e
// hoje ficava espalhado (ou invisível): rascunhos da IA esperando revisão,
// clientes aguardando resposta, alertas comerciais gerados pelo ZEUS, marcos
// de pós-venda vencidos, visitas de hoje/amanhã, demandas com prazo e eventos
// críticos do sistema. Usada pela página /alertas e pelo contador do menu.

import { db } from "@/lib/db";
import { obterLicitacoes, type LicitacoesGuardadas } from "@/lib/licitacoes";
import { inicioDoDiaBrasilia, formatDateTime } from "@/lib/utils";
import { listarClientesPosVenda } from "@/lib/actions";
import { calcularRitmoMetas } from "@/lib/metas";
import { criarCategorizadorColunas, ehFunilAberto } from "@/lib/pipeline";
import { estaResolvido, chaveEstavel } from "@/lib/alerta-chave";
import { posVendaVoltou } from "@/lib/pos-venda-marcos";
import { alertasQueValem, tirarRepetidos, SEM_DEMANDA_DE_POSVENDA, TIPOS_DA_NEGOCIACAO } from "@/lib/central-alertas-regra";

export type SeveridadeAlerta = "alta" | "media" | "baixa";

export type ItemCentral = {
  id: string;
  titulo: string;
  detalhe: string | null;
  severidade: SeveridadeAlerta;
  href: string;
  hrefLabel: string;
  quando: string | null;
  // Só nos alertas comerciais do ZEUS: id na tabela Alerta (botão "Resolvido").
  alertaId?: string;
  // Só no grupo pós-venda: dados completos para o modal de histórico/contato.
  posVenda?: ItemPosVenda;
  telefone?: string | null;
  clienteNome?: string | null;
  // Cliente ligado ao item (quando há): o "Resolvido" some até o cliente
  // mandar mensagem nova.
  clienteId?: string | null;
  // Só nos alertas do ZEUS: o tipo (esfriando, concorrente…), para tirar o
  // repetido de outro grupo (lib/central-alertas-regra.ts).
  tipoAlerta?: string;
};

// Descobre o cliente de um item pelo href (/clientes/<id>) quando o grupo não
// preencheu clienteId explicitamente.
function clienteIdDoItem(i: ItemCentral): string | null {
  const m = i.href.match(/^\/clientes\/([^/?#]+)/);
  return m ? m[1] : null;
}

export type ItemPosVenda = Awaited<ReturnType<typeof listarClientesPosVenda>>[number];

export type GraficosCentral = {
  tendencia: { dia: string; criados: number; resolvidos: number }[];
};

export type GrupoCentral = {
  id: string;
  titulo: string;
  descricao: string;
  itens: ItemCentral[];
};

const HORA = 60 * 60 * 1000;

function horasDesde(d: Date | null): number | null {
  return d ? Math.floor((Date.now() - d.getTime()) / HORA) : null;
}

const ROTULO_TIPO_ALERTA: Record<string, string> = {
  esfriando: "Negociação esfriando",
  visita_amanha: "Visita amanhã",
  concorrente: "Concorrente citado",
  aguardando_resposta: "Aguardando resposta",
};

export async function listarCentralAlertas(): Promise<{ grupos: GrupoCentral[]; total: number; alta: number; graficos: GraficosCentral }> {
  const hoje = inicioDoDiaBrasilia();
  const amanha = inicioDoDiaBrasilia(new Date(), 1);
  const depoisDeAmanha = inicioDoDiaBrasilia(new Date(), 2);
  const seteDiasAtras = new Date(Date.now() - 7 * 24 * HORA);

  const trintaDiasAtras = new Date(Date.now() - 30 * 24 * HORA);
  const umaHoraAtras = new Date(Date.now() - HORA);

  // Sem os eventos do ZEUS: o grupo "Sistema" saiu da Central (ver abaixo), e
  // a consulta ia junto — a página não paga mais por dado que não mostra.
  const [aguardando, alertas, posVenda, visitas, demandas, ritmo, semContato, negAbertas, colunasFunil, ocultos, licitacoes] = await Promise.all([
    // Só entra na lista depois de 1h sem resposta — antes disso ainda está
    // dentro do tempo normal de resposta, não precisa virar alerta.
    db.cliente.findMany({
      where: { aguardandoResposta: true, OR: [{ ultimoContato: null }, { ultimoContato: { lte: umaHoraAtras } }] },
      orderBy: { ultimoContato: "asc" },
      take: 500,
      select: { id: true, nome: true, ultimoContato: true, telefone: true },
    }),
    db.alerta.findMany({
      where: { resolvido: false, tipo: { not: "aguardando_resposta" } },
      orderBy: [{ severidade: "asc" }, { criadoEm: "desc" }],
      take: 200,
      include: { cliente: { select: { nome: true, telefone: true } } },
    }),
    listarClientesPosVenda().catch(() => []),
    db.visita.findMany({
      where: { data: { gte: hoje, lt: depoisDeAmanha } },
      orderBy: { data: "asc" },
      include: { cliente: { select: { nome: true, telefone: true, municipio: { select: { nome: true } } } } },
    }),
    // Sem as de pós-venda: o pós-venda tem grupo próprio aqui (abaixo), e a
    // demanda dele era o mesmo cliente cobrado duas vezes.
    db.tarefaKanban.findMany({
      where: { dueDate: { lt: amanha }, coluna: { not: "demandas_concluida" }, ...SEM_DEMANDA_DE_POSVENDA },
      orderBy: { dueDate: "asc" },
      take: 50,
      include: { cliente: { select: { nome: true } } },
    }),
    calcularRitmoMetas().catch(() => null),
    // Clientes com 30+ dias sem contato (antes no Dashboard).
    db.cliente.findMany({
      where: { ultimoContato: { lt: trintaDiasAtras }, status: { not: "nao_cliente" } },
      orderBy: { ultimoContato: "asc" },
      take: 400,
      select: { id: true, nome: true, ultimoContato: true, telefone: true, municipio: { select: { nome: true } } },
    }),
    // Negócios em aberto sem visita marcada (antes no Dashboard).
    db.negociacao.findMany({
      where: { status: "aberta", dataVisita: null },
      orderBy: { ultimoContato: "asc" },
      take: 300,
      select: { id: true, estagio: true, maquinaModelo: true, valor: true, proximaAcao: true, ultimoContato: true, clienteId: true, cliente: { select: { nome: true, telefone: true, municipio: { select: { nome: true } } } } },
    }),
    db.colunaFunil.findMany({ select: { titulo: true, papel: true, probabilidade: true } }),
    // Itens que o vendedor marcou como resolvidos. Resolvido é de vez: a
    // chave de cada item carrega a SITUAÇÃO (marco pendente, período sem
    // contato…), então ele só volta se a situação mudar — antes, qualquer
    // mensagem do cliente reabria tudo e "Resolvido" parecia não pegar.
    db.alertaOculto.findMany({ orderBy: { ocultoEm: "desc" }, take: 3000, select: { chave: true, ocultoEm: true } }).catch(() => [] as { chave: string; ocultoEm: Date }[]),
    // Licitações já gravadas pelo robô de mercado. Leitura barata (uma
    // linha em Configuracao) e nunca bate no portal daqui: a Central não
    // pode depender de site externo para abrir.
    obterLicitacoes().catch(() => ({ em: null, itens: [], cidadesOlhadas: 0, erro: null } as LicitacoesGuardadas)),
  ]);
  const categorizar = criarCategorizadorColunas(colunasFunil);
  const chavesOcultas = new Set(ocultos.map((o) => o.chave));
  const ocultoEmPorChave = new Map(ocultos.map((o) => [o.chave, o.ocultoEm] as const));
  // Resolvido é de vez — menos o pós-venda quando vence um marco novo depois
  // do clique (lib/pos-venda-marcos.ts: posVendaVoltou).
  const resolvido = (i: { id: string; posVenda?: { dataCompra: string | null; marcoPendente: { tipo: string } | null } }) => {
    if (!estaResolvido(i.id, chavesOcultas)) return false;
    if (!i.posVenda) return true;
    const quando = ocultoEmPorChave.get(chaveEstavel(i.id)) ?? ocultoEmPorChave.get(i.id) ?? null;
    return !posVendaVoltou(i.posVenda, quando);
  };
  const precisamDeVisita = negAbertas.filter((n) => ehFunilAberto(categorizar(n.estagio)));

  // Alerta de negociação ("esfriando", "concorrente") só de quem tem uma DE
  // PÉ: status aberta e coluna de funil aberto. Vendida, faturada ou perdida
  // não é mais negociação para cobrar.
  const clientesDosAlertas = Array.from(new Set(alertas.filter((a) => (TIPOS_DA_NEGOCIACAO as readonly string[]).includes(a.tipo)).map((a) => a.clienteId)));
  const negDosAlertas = clientesDosAlertas.length
    ? await db.negociacao.findMany({ where: { status: "aberta", clienteId: { in: clientesDosAlertas } }, select: { clienteId: true, estagio: true } })
    : [];
  const clientesComNegocioDePe = new Set(negDosAlertas.filter((n) => ehFunilAberto(categorizar(n.estagio))).map((n) => n.clienteId));
  const alertasValidos = alertasQueValem(alertas, clientesComNegocioDePe);
  const diasSem = (d: Date | null) => (d ? Math.floor((Date.now() - d.getTime()) / (24 * HORA)) : null);
  const catorzeDias = new Date(Date.now() - 14 * 24 * HORA);
  const [alertasRecentes, telefones] = await Promise.all([
    db.alerta.findMany({ where: { criadoEm: { gte: catorzeDias } }, select: { criadoEm: true, resolvido: true } }),
    db.cliente.findMany({ where: { id: { in: posVenda.map((p) => p.clienteId) } }, select: { id: true, telefone: true } }),
  ]);
  const telefonePorCliente = new Map(telefones.map((t) => [t.id, t.telefone]));

  // Conversa de cada cliente aguardando resposta (para o link ir direto ao chat).
  const convsAguardando = aguardando.length
    ? await db.whatsAppConversation.findMany({
        where: { clienteId: { in: aguardando.map((c) => c.id) }, isGroup: false },
        orderBy: { lastMessageAt: "desc" },
        select: { id: true, clienteId: true },
      })
    : [];
  const convPorCliente = new Map<string, string>();
  for (const c of convsAguardando) if (c.clienteId && !convPorCliente.has(c.clienteId)) convPorCliente.set(c.clienteId, c.id);

  const gruposBrutos: GrupoCentral[] = [
    {
      id: "aguardando",
      titulo: "Clientes aguardando a sua resposta",
      descricao: "A última mensagem é do cliente. Quanto mais tempo passa, mais frio fica.",
      itens: aguardando.map((c) => {
        const h = horasDesde(c.ultimoContato);
        const conv = convPorCliente.get(c.id);
        return {
          id: `aguardando:${c.id}`,
          titulo: c.nome,
          detalhe: h == null ? "Sem horário do último contato." : h < 1 ? "Há menos de 1 hora." : h < 24 ? `Há ${h} h sem resposta.` : `Há ${Math.floor(h / 24)} dia(s) sem resposta.`,
          severidade: (h ?? 0) >= 24 ? ("alta" as const) : (h ?? 0) >= 4 ? ("media" as const) : ("baixa" as const),
          href: conv ? `/atendimento?conversa=${conv}` : `/clientes/${c.id}`,
          hrefLabel: conv ? "Responder" : "Abrir cliente",
          quando: c.ultimoContato ? formatDateTime(c.ultimoContato) : null,
          telefone: c.telefone,
          clienteNome: c.nome,
          clienteId: c.id,
        };
      }),
    },
    {
      id: "semcontato",
      titulo: "Clientes com 30+ dias sem contato",
      descricao: "Ninguém falou com eles há mais de um mês. Uma mensagem curta já reaquece.",
      itens: semContato.map((c) => {
        const dias = diasSem(c.ultimoContato) ?? 0;
        return {
          // O último contato faz parte da chave: resolvido agora, volta só se
          // passar mais um período sem contato depois de um contato novo.
          id: `semcontato:${c.id}:${c.ultimoContato?.getTime() ?? 0}`,
          titulo: c.nome,
          clienteNome: c.nome,
          detalhe: [`há ${dias} dias sem contato`, c.municipio?.nome].filter(Boolean).join(" · "),
          severidade: dias >= 90 ? ("alta" as const) : dias >= 60 ? ("media" as const) : ("baixa" as const),
          href: `/clientes/${c.id}`,
          hrefLabel: "Abrir cliente",
          quando: c.ultimoContato ? formatDateTime(c.ultimoContato) : null,
          telefone: c.telefone,
        };
      }),
    },
    {
      id: "visitar",
      titulo: "Negócios que precisam de visita",
      descricao: "Negociações em aberto sem visita marcada. Quem é visitado fecha; quem não é, esfria.",
      itens: precisamDeVisita.map((n) => {
        const dias = diasSem(n.ultimoContato);
        return {
          id: `visitar:${n.id}`,
          titulo: n.cliente.nome,
          clienteNome: n.cliente.nome,
          telefone: n.cliente.telefone,
          detalhe: [n.maquinaModelo, n.proximaAcao ?? "Agendar visita", n.cliente.municipio?.nome, dias != null ? `${dias}d sem contato` : null].filter(Boolean).join(" · "),
          severidade: (dias ?? 0) >= 30 ? ("alta" as const) : (dias ?? 0) >= 14 ? ("media" as const) : ("baixa" as const),
          href: `/clientes/${n.clienteId}`,
          hrefLabel: "Abrir cliente",
          quando: n.ultimoContato ? formatDateTime(n.ultimoContato) : null,
        };
      }),
    },
    {
      id: "comerciais",
      titulo: "Alertas comerciais do ZEUS",
      descricao: "Negociação esfriando e concorrente citado (só de negociação em andamento) e os avisos do Orientador. Marque como resolvido depois de agir.",
      itens: alertasValidos.map((a) => ({
        id: `alerta:${a.id}`,
        alertaId: a.id,
        tipoAlerta: a.tipo,
        clienteId: a.clienteId,
        titulo: `${ROTULO_TIPO_ALERTA[a.tipo] ?? a.tipo}: ${a.cliente.nome}`,
        clienteNome: a.cliente.nome,
        telefone: a.cliente.telefone,
        detalhe: a.mensagem,
        severidade: a.severidade === "alta" ? ("alta" as const) : a.severidade === "media" ? ("media" as const) : ("baixa" as const),
        href: `/clientes/${a.clienteId}`,
        hrefLabel: "Abrir cliente",
        quando: formatDateTime(a.criadoEm),
      })),
    },
    {
      id: "posvenda",
      titulo: "Pós-venda",
      descricao: "Quem já comprou e precisa de atenção: marco de 30/60/180/365 dias vencido ou 90+ dias sem contato. Registre o contato ou mande a mensagem daqui.",
      itens: posVenda
        .filter((p) => p.marcoPendente || (p.diasSemContato ?? 0) >= 90 || !p.entregaTecnica)
        .slice(0, 80)
        .map((p) => ({
          // A situação faz parte da chave: resolvido este marco, o cliente só
          // volta quando vencer o próximo (ou ficar 90+ dias sem contato).
          id: `posvenda:${p.clienteId}:${p.marcoPendente?.tipo ?? "-"}:${p.entregaTecnica ? "et" : "-"}:${(p.diasSemContato ?? 0) >= 90 ? "frio" : "-"}`,
          titulo: `${p.nome}${p.maquina ? ` · ${p.maquina}` : ""}`,
          clienteNome: p.nome,
          detalhe: [
            p.marcoPendente ? `Marco de ${p.marcoPendente.label} pendente` : null,
            !p.entregaTecnica ? "Entrega técnica não registrada" : null,
            p.diasSemContato != null ? `${p.diasSemContato} dia(s) sem contato` : null,
            p.dataCompra ? `faturado em ${new Date(p.dataCompra).toLocaleDateString("pt-BR")}` : null,
            p.municipio,
          ].filter(Boolean).join(" · "),
          severidade: (p.diasSemContato ?? 0) >= 120 ? ("alta" as const) : p.marcoPendente ? ("media" as const) : ("baixa" as const),
          href: `/clientes/${p.clienteId}`,
          hrefLabel: "Abrir cliente",
          quando: null,
          posVenda: p,
          telefone: telefonePorCliente.get(p.clienteId) ?? null,
        })),
    },
    {
      id: "visitas",
      titulo: "Visitas de hoje e de amanhã",
      descricao: "Confirme a presença e prepare a proposta antes de sair.",
      itens: visitas.map((v) => {
        const ehHoje = v.data < amanha;
        return {
          id: `visita:${v.id}`,
          titulo: `${ehHoje ? "Hoje" : "Amanhã"}: ${v.cliente.nome}`,
          clienteNome: v.cliente.nome,
          telefone: v.cliente.telefone,
          detalhe: [v.cliente.municipio?.nome, v.observacao].filter(Boolean).join(" · ") || null,
          severidade: ehHoje ? ("alta" as const) : ("media" as const),
          href: `/clientes/${v.clienteId}`,
          hrefLabel: "Abrir cliente",
          quando: formatDateTime(v.data),
        };
      }),
    },
    {
      id: "demandas",
      titulo: "Demandas vencidas ou para hoje",
      descricao: "Tarefas do quadro de Demandas com prazo até hoje que ainda não foram concluídas.",
      itens: demandas.map((d) => {
        const vencida = !!d.dueDate && d.dueDate < hoje;
        return {
          id: `demanda:${d.id}`,
          titulo: d.titulo,
          detalhe: [vencida ? "Prazo vencido" : "Vence hoje", d.cliente?.nome, d.cidade].filter(Boolean).join(" · "),
          severidade: vencida ? ("alta" as const) : ("media" as const),
          href: "/pipeline",
          hrefLabel: "Abrir demandas",
          quando: d.dueDate ? formatDateTime(d.dueDate) : null,
        };
      }),
    },
    {
      // "Deixar as licitações então na central de alertas."
      //
      // E faz mais sentido aqui do que num painel do Dashboard: edital de
      // máquina é raro e tem PRAZO. Num painel, depende de o vendedor lembrar
      // de olhar no dia certo; na Central, ele é cobrado como qualquer outra
      // coisa que vence. O que fecha em até 7 dias entra como alta.
      id: "licitacoes",
      titulo: "Licitações de máquinas nas suas cidades",
      descricao: "Prefeitura comprando máquina é venda na porta — e tem prazo para entregar a proposta. Fonte: PNCP.",
      itens: licitacoes.itens.map((l) => {
        const dias = l.encerramento ? Math.ceil((Date.parse(l.encerramento) - Date.now()) / (24 * HORA)) : null;
        const prazo = dias == null ? null : dias < 0 ? "encerrada" : dias === 0 ? "encerra hoje" : `${dias} dia(s) para propor`;
        return {
          id: `licitacao:${l.id}`,
          titulo: `${l.cidade}: ${l.termos.join(", ") || "máquina"}`,
          detalhe: [l.objeto, l.orgao, prazo].filter(Boolean).join(" · "),
          severidade: (dias != null && dias >= 0 && dias <= 7 ? "alta" : "media") as SeveridadeAlerta,
          href: l.link ?? "/dashboard",
          hrefLabel: l.link ? "Abrir o edital" : "Ver no painel",
          quando: l.encerramento ? formatDateTime(new Date(l.encerramento)) : null,
        };
      }),
    },
    {
      id: "meta",
      titulo: "Meta do ano",
      descricao: "Ritmo necessário por semana para bater a meta. Aparece só quando está atrasado.",
      itens: ritmo && ritmo.situacao === "atrasado" && ritmo.faltamAno > 0
        ? [{
            id: "meta:ano",
            titulo: `Meta atrasada: ${ritmo.vendasAno} de ${ritmo.esperadoAteHoje.toFixed(1)} esperadas até hoje`,
            detalhe: ritmo.resumo,
            severidade: "media" as const,
            href: "/dashboard",
            hrefLabel: "Ver ritmo",
            quando: null,
          }]
        : [],
    },
    // O grupo "Sistema" (erros do servidor detectados pelo ZEUS) saiu daqui a
    // pedido do vendedor: "essa parte de alertas do sistema pode deixar fora,
    // o ZEUS já registra isso". E é verdade — os mesmos eventos aparecem
    // inteiros na tela do ZEUS, com histórico e detalhe. Aqui eles só
    // empurravam para baixo o que a Central existe para mostrar: cliente
    // esperando resposta, negócio sem visita, pós-venda, meta. Erro de
    // servidor não é tarefa de vendedor.
  ];

  // Itens resolvidos pelo vendedor saem da relação (e cada item leva o
  // clienteId para o "Resolvido" saber quando reabrir).
  // Por último, o mesmo cliente não aparece em dois grupos para o mesmo
  // assunto (lib/central-alertas-regra.ts: tirarRepetidos).
  const grupos: GrupoCentral[] = tirarRepetidos(gruposBrutos.map((g) => ({
    ...g,
    itens: g.itens.filter((i) => !resolvido(i)).map((i) => ({ ...i, clienteId: i.clienteId ?? clienteIdDoItem(i) })),
  })));
  const todos = grupos.flatMap((g) => g.itens);

  // Contagem de criados/resolvidos por dia nos últimos 14 dias (vira os dois
  // números do topo da Central — os gráficos foram removidos a pedido).
  const porDia = new Map<string, { criados: number; resolvidos: number }>();
  for (let i = 13; i >= 0; i--) porDia.set(new Date(Date.now() - i * 24 * HORA).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }), { criados: 0, resolvidos: 0 });
  for (const a of alertasRecentes) {
    const k = a.criadoEm.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
    const p = porDia.get(k);
    if (!p) continue;
    p.criados++;
    if (a.resolvido) p.resolvidos++;
  }
  const graficos: GraficosCentral = {
    tendencia: Array.from(porDia.entries()).map(([dia, v]) => ({ dia, ...v })),
  };
  return { grupos, total: todos.length, alta: todos.filter((i) => i.severidade === "alta").length, graficos };
}
