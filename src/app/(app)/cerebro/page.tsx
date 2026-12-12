import { db } from "@/lib/db";
import { SEM_DEMANDA_DE_POSVENDA } from "@/lib/central-alertas-regra";
import { garantirManutencaoSeNecessario } from "@/lib/manutencao";
import { CerebroGrafo, type NoGrafo } from "@/components/CerebroGrafo";
import { PainelRelatorio, PainelMemoria } from "@/components/CentralCerebro";
import { SESSOES } from "@/lib/cerebro/sessoes";
import { lerRelatorios } from "@/lib/cerebro/relatorio-diario";
import { buscarMemoriasAction } from "@/lib/cerebro/acoes";
import { lerParametros } from "@/lib/parametros";
import { iaHabilitada } from "@/lib/ai";
import { lerRegrasNegocio } from "@/lib/contexto-negocio";
import { lerAprendizadoOrientador } from "@/lib/zeus/orientador-aprendizado";
import { RealidadeNegocioCard } from "@/components/RealidadeNegocioCard";
import { AprendizadoOrientadorCard } from "@/components/AprendizadoOrientadorCard";
import { TODAS_AULAS } from "@/lib/academia-trilha";
import { inicioDoDiaBrasilia } from "@/lib/utils";
import { Brain, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { ZeusAba } from "./zeus-aba";

export const dynamic = "force-dynamic";

// Um número por sessão do CRM — é o que pulsa no nó do grafo.
async function contagens(): Promise<Record<string, { total: number; rotulo: string }>> {
  const inicioSemana = new Date(Date.now() - 7 * 86_400_000);
  const hoje = inicioDoDiaBrasilia();
  const amanha = inicioDoDiaBrasilia(new Date(), 1);

  const [
    negociacoes, clientes, conversas, visitasSemana, alertas, demandas, posts, maquinas, faturadasAno, analises,
  ] = await Promise.all([
    db.negociacao.count({ where: { status: "aberta" } }),
    db.cliente.count(),
    db.whatsAppConversation.count({ where: { isGroup: false, lastMessageAt: { gte: inicioSemana } } }),
    db.visita.count({ where: { data: { gte: hoje, lt: new Date(amanha.getTime() + 6 * 86_400_000) } } }),
    db.alerta.count({ where: { resolvido: false } }),
    db.tarefaKanban.count({ where: { coluna: "demandas", ...SEM_DEMANDA_DE_POSVENDA } }),
    db.postMarketing.count().catch(() => 0),
    db.maquina.count({ where: { proprio: true } }),
    db.negociacao.count({ where: { status: "ganha" } }),
    db.orientadorAnalise.count(),
  ]);

  return {
    negociacoes: { total: negociacoes, rotulo: "em aberto" },
    clientes: { total: clientes, rotulo: "na carteira" },
    whatsapp: { total: conversas, rotulo: "conversas na semana" },
    visitas: { total: visitasSemana, rotulo: "na semana" },
    alertas: { total: alertas, rotulo: "abertos" },
    demandas: { total: demandas, rotulo: "para fazer" },
    marketing: { total: posts, rotulo: "posts criados" },
    maquinas: { total: maquinas, rotulo: "máquinas na linha" },
    financeiro: { total: faturadasAno, rotulo: "vendas faturadas" },
    orientador: { total: analises, rotulo: "clientes lidos" },
    academia: { total: TODAS_AULAS.length, rotulo: "aulas na trilha" },
    dashboard: { total: faturadasAno, rotulo: "vendas no placar" },
  };
}

function Cabecalho({ nomeCrm }: { nomeCrm?: string | null }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl" style={{ background: "rgba(56,189,248,0.15)", border: "1px solid rgba(56,189,248,0.35)" }}>
        <Brain size={24} style={{ color: "#38bdf8" }} />
      </div>
      <div className="min-w-0">
        <h1 className="text-xl font-bold text-white sm:text-2xl">Central Inteligente</h1>
        <p className="text-[11px] leading-snug text-zinc-500 sm:text-xs">
          O Cérebro do {nomeCrm ?? "CRM"} vê tudo, analisa tudo e conecta tudo: cada sessão manda o que aconteceu, ele devolve o que fazer.
        </p>
      </div>
    </div>
  );
}

// Duas abas: o Cérebro (o que ele analisa e aprende) e o ZEUS (a saúde do
// sistema e os provedores de IA), que até 05/11 era uma tela própria no menu.
// Cada aba só consulta o que ela mostra — abrir a Central não paga as
// consultas do ZEUS, e vice-versa (cota do banco grátis).
type Aba = "cerebro" | "zeus";

function Abas({ ativa }: { ativa: Aba }) {
  const abas: { id: Aba; label: string; href: string; icon: typeof Brain; cor: string }[] = [
    { id: "cerebro", label: "Cérebro", href: "/cerebro", icon: Brain, cor: "#38bdf8" },
    { id: "zeus", label: "ZEUS · centro de comando", href: "/cerebro?aba=zeus", icon: ShieldCheck, cor: "#BFDE4D" },
  ];
  return (
    <nav className="mb-5 flex gap-2 overflow-x-auto" aria-label="Abas da Central Inteligente">
      {abas.map(({ id, label, href, icon: Icon, cor }) => {
        const ativo = id === ativa;
        return (
          <Link
            key={id}
            href={href}
            aria-current={ativo ? "page" : undefined}
            className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition hover:brightness-125 sm:text-sm"
            style={{
              background: ativo ? "#111a24" : "transparent",
              border: `1px solid ${ativo ? cor : "#1e2a36"}`,
              color: ativo ? "#ffffff" : "#71809a",
            }}
          >
            <Icon size={16} style={{ color: ativo ? cor : "#71809a" }} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export default async function CerebroPage({ searchParams }: { searchParams?: { aba?: string } }) {
  const aba: Aba = searchParams?.aba === "zeus" ? "zeus" : "cerebro";

  if (aba === "zeus") {
    const parametros = await lerParametros().catch(() => null);
    return (
      <div style={{ background: "#09090b", minHeight: "100%" }} className="-m-4 p-4 sm:-m-6 sm:p-6 md:-m-8 md:p-8">
        <Cabecalho nomeCrm={parametros?.nomeCrm} />
        <Abas ativa="zeus" />
        <p className="mb-4 text-[11px] leading-snug text-zinc-500 sm:text-xs">
          Governança autônoma 24/7 · saúde do sistema · higiene de dados · alertas · provedores de IA
        </p>
        <ZeusAba />
      </div>
    );
  }

  await garantirManutencaoSeNecessario();

  const [numeros, relatorios, memorias, audits, parametros, regras, aprendizado] = await Promise.all([
    contagens().catch(() => ({}) as Record<string, { total: number; rotulo: string }>),
    lerRelatorios(14).catch(() => []),
    buscarMemoriasAction("", 10).catch(() => []),
    db.auditLog.findMany({
      orderBy: { criadoEm: "desc" },
      take: 24,
      select: { id: true, descricao: true, criadoEm: true, origem: true },
    }),
    lerParametros().catch(() => null),
    lerRegrasNegocio().catch(() => []),
    lerAprendizadoOrientador(),
  ]);

  const nos: NoGrafo[] = SESSOES.map((s) => ({
    ...s,
    total: numeros[s.id]?.total ?? 0,
    rotuloTotal: numeros[s.id]?.rotulo ?? "",
  }));

  return (
    <div style={{ background: "#09090b", minHeight: "100%" }} className="-m-4 p-4 sm:-m-6 sm:p-6 md:-m-8 md:p-8">
      <Cabecalho nomeCrm={parametros?.nomeCrm} />
      <Abas ativa="cerebro" />

      <div className="mb-5">
        <CerebroGrafo nos={nos} />
      </div>

      {/* Os cards têm a MESMA altura, a do mais alto da linha.

          Antes havia um items-start aqui, para cada card ficar do tamanho do
          próprio conteúdo. Na prática isso deixava o "Relatório do fim do dia"
          — que é curto — com um vão escuro embaixo, ao lado de cards altos:
          caixas desalinhadas em vez de uma linha. O radar de inovação saiu
          (pedido do vendedor): ficam dois cards, meio a meio.

          A altura igual sozinha só mudaria o vão de lugar (ficaria dentro do
          card curto); quem resolve é a lista de dentro, que agora estica para
          ocupar a sobra — ver quadroRolagem em CentralCerebro.tsx. */}
      <div className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PainelRelatorio inicial={relatorios} />
        <PainelMemoria inicial={memorias} />
      </div>

      {/* O que ensina o Cérebro: vieram de Configurações (01/10, pedido dele).
          A realidade do negócio é lida pelo Orientador, pela Academia e pelas
          IAs; o aprendizado é o que o Orientador tirou dos casos fechados e do
          jeito de falar dele. Cada card já traz a própria margem de cima (24 px). */}
      <RealidadeNegocioCard inicial={regras} temIA={iaHabilitada()} />

      <AprendizadoOrientadorCard inicial={aprendizado} />

      <div className="mt-6 rounded-2xl p-4" style={{ background: "#111a24", border: "1px solid #1e2a36" }}>
        <div className="mb-3 text-sm font-black text-white">O que o Cérebro fez</div>
        {audits.length === 0 ? (
          <p className="text-xs text-zinc-600">Nenhuma ação registrada ainda.</p>
        ) : (
          <div className="max-h-[52vh] space-y-2 overflow-y-auto pr-1">
            {audits.map((a) => (
              <div key={a.id} className="rounded-xl px-3 py-2 text-xs" style={{ background: "#0b1119" }}>
                <div className="mb-0.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wide" style={{ color: a.origem === "ia" || a.origem === "cerebro" ? "#38bdf8" : a.origem === "usuario" ? "#ffcb2d" : "#71809a" }}>
                    {a.origem === "ia" || a.origem === "cerebro" ? "Cérebro" : a.origem === "usuario" ? "Você" : "Sistema"}
                  </span>
                  <span className="shrink-0 text-zinc-600">{new Date(a.criadoEm).toLocaleDateString("pt-BR")}</span>
                </div>
                <p className="leading-relaxed text-zinc-400">{a.descricao}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
