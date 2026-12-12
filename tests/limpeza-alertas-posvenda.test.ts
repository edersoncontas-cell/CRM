// Pedido do vendedor de 12/12: alertas sem negociação encerrada e sem
// repetição, pós-venda só nos Alertas, e visita só conta como feita quando
// ele marca.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  alertasQueValem, tirarRepetidos, ehDemandaDePosVenda, SEM_DEMANDA_DE_POSVENDA, TIPOS_DA_NEGOCIACAO,
} from "@/lib/central-alertas-regra";
import { visitaDoRoteiroPeloCrm } from "@/lib/orientador-fatos";

const alerta = (id: string, clienteId: string, tipo: string) => ({ id, clienteId, tipo });

describe("alertas do ZEUS que entram na Central", () => {
  const dePe = new Set(["ana"]);

  it("negociação esfriando ou concorrente só de quem tem negociação de pé", () => {
    const r = alertasQueValem([
      alerta("1", "ana", "esfriando"),   // tem negociação aberta: fica
      alerta("2", "bia", "esfriando"),   // só vendida/faturada/perdida: sai
      alerta("3", "bia", "concorrente"), // idem
      alerta("4", "bia", "orientador"),  // não depende de negociação: fica
    ], dePe);
    expect(r.map((a) => a.id)).toEqual(["1", "4"]);
  });

  it("visita amanhã sai: o grupo de visitas já mostra", () => {
    expect(alertasQueValem([alerta("1", "ana", "visita_amanha")], dePe)).toEqual([]);
  });

  it("um por cliente e tipo — o primeiro da lista (mais grave, mais novo)", () => {
    const r = alertasQueValem([alerta("1", "ana", "esfriando"), alerta("2", "ana", "esfriando"), alerta("3", "ana", "concorrente")], dePe);
    expect(r.map((a) => a.id)).toEqual(["1", "3"]);
  });

  it("os tipos de negociação são os dois que o robô cria a partir de negociação", () => {
    expect([...TIPOS_DA_NEGOCIACAO]).toEqual(["esfriando", "concorrente"]);
  });
});

describe("o mesmo cliente não aparece duas vezes", () => {
  const item = (id: string, clienteId: string | null, tipoAlerta?: string) => ({ id, clienteId, tipoAlerta });

  it("30+ dias sem contato cede a qualquer outro grupo", () => {
    const r = tirarRepetidos([
      { id: "posvenda", itens: [item("pv:ana", "ana")] },
      { id: "semcontato", itens: [item("sc:ana", "ana"), item("sc:bia", "bia")] },
    ]);
    expect(r[1].itens.map((i) => i.id)).toEqual(["sc:bia"]);
    expect(r[0].itens).toHaveLength(1);
  });

  it("esfriando cede ao negócio que precisa de visita; concorrente não", () => {
    const r = tirarRepetidos([
      { id: "visitar", itens: [item("v:ana", "ana")] },
      { id: "comerciais", itens: [item("a1", "ana", "esfriando"), item("a2", "ana", "concorrente"), item("a3", "bia", "esfriando")] },
    ]);
    expect(r[1].itens.map((i) => i.id)).toEqual(["a2", "a3"]);
  });

  it("item repetido dentro do grupo entra uma vez só", () => {
    const r = tirarRepetidos([{ id: "visitas", itens: [item("x", "ana"), item("x", "ana")] }]);
    expect(r[0].itens).toHaveLength(1);
  });

  it("item sem cliente (licitação, meta) nunca é tirado", () => {
    const r = tirarRepetidos([
      { id: "licitacoes", itens: [item("l1", null)] },
      { id: "semcontato", itens: [item("s1", null)] },
    ]);
    expect(r.flatMap((g) => g.itens)).toHaveLength(2);
  });
});

describe("pós-venda só nos Alertas", () => {
  it("a demanda de pós-venda é reconhecida pela origem", () => {
    expect(ehDemandaDePosVenda({ origem: "posvenda" })).toBe(true);
    expect(ehDemandaDePosVenda({ origem: "manual" })).toBe(false);
    expect(ehDemandaDePosVenda({ origem: "orientador" })).toBe(false);
  });

  it("o filtro não usa a chave (nula nas demandas dele — NOT LIKE com nulo esconderia todas)", () => {
    expect(SEM_DEMANDA_DE_POSVENDA).toEqual({ origem: { not: "posvenda" } });
  });

  it("o robô não cria mais demanda de pós-venda", () => {
    const tick = readFileSync("src/lib/zeus/tick.ts", "utf8");
    expect(tick).not.toMatch(/garantirDemandaAutomatica/);
    expect(tick).not.toMatch(/origem:\s*"posvenda"/);
  });

  it("toda leitura de demandas deixa as de pós-venda de fora", () => {
    for (const arq of ["src/lib/demandas.ts", "src/lib/central-alertas.ts", "src/app/(app)/dashboard/page.tsx", "src/app/(app)/cerebro/page.tsx", "src/app/(app)/cerebro/zeus-aba.tsx"]) {
      const src = readFileSync(arq, "utf8");
      const leituras = src.match(/tarefaKanban\.(findMany|count)\(/g) ?? [];
      const filtradas = src.match(/SEM_DEMANDA_DE_POSVENDA/g) ?? [];
      // import + um uso por leitura
      expect(filtradas.length, arq).toBeGreaterThanOrEqual(leituras.length + 1);
    }
  });
});

describe("visita só é feita quando ele marca no CRM", () => {
  const roteiro = [
    { etapa: "Qualificar", status: "feito" },
    { etapa: "Visita", status: "feito" },     // a IA marcou sozinha
    { etapa: "Proposta", status: "agora" },
  ];

  it("sem visita realizada no CRM, a etapa volta a pendente", () => {
    const r = visitaDoRoteiroPeloCrm(roteiro, false);
    expect(r[1].status).toBe("depois");
    expect(r[2].status).toBe("agora");
  });

  it("sem ninguém em 'agora', a primeira pendente passa a ser", () => {
    const r = visitaDoRoteiroPeloCrm([{ etapa: "Visita técnica", status: "feito" }, { etapa: "Proposta", status: "depois" }], false);
    expect(r.map((e) => e.status)).toEqual(["agora", "depois"]);
  });

  it("com visita realizada no CRM, a etapa fica feita", () => {
    const r = visitaDoRoteiroPeloCrm([{ etapa: "Visita", status: "agora" }, { etapa: "Proposta", status: "depois" }], true);
    expect(r[0].status).toBe("feito");
    expect(r[1].status).toBe("agora");
  });

  it("roteiro sem etapa de visita não muda", () => {
    const sem = [{ etapa: "Proposta", status: "agora" }];
    expect(visitaDoRoteiroPeloCrm(sem, false)).toBe(sem);
  });

  it("a visita que a IA agenda não marca o cliente como visitado", () => {
    const tools = readFileSync("src/lib/zeus/cerebro-tools.ts", "utf8");
    expect(tools).toMatch(/adicionarVisita\(clienteId, fd, \{ porIA: true \}\)/);
    const criar = readFileSync("src/lib/visita-criar.ts", "utf8");
    expect(criar).toMatch(/if \(d\.marcarVisitado !== false\)/);
  });
});

describe("o CRM não aceita usada na troca (12/12)", () => {
  const ler = (p: string) => readFileSync(p, "utf8");

  it("o formulário não pede e o card não mostra", () => {
    expect(ler("src/components/FormNovaNegociacao.tsx")).not.toMatch(/usada/i);
    expect(ler("src/components/FunilNegociacoes.tsx")).not.toMatch(/usadaTroca|usadaModelo/);
    expect(ler("src/components/PropostaClient.tsx")).not.toMatch(/Usada na troca/);
  });

  it("criar e editar não mexem nos campos gravados, e faturar não manda usada para o estoque", () => {
    const actions = ler("src/lib/actions.ts");
    expect(actions).not.toMatch(/usadaTroca|lerUsadaDoForm|usadaDaTrocaParaEstoque/);
  });

  it("a IA sabe que não se aceita troca", () => {
    expect(ler("src/lib/ai/treino.ts")).toMatch(/Não se aceita máquina usada na troca/);
  });

  it("os dados antigos continuam no schema (nada apagado)", () => {
    expect(ler("prisma/schema.prisma")).toMatch(/usadaTroca\s+Boolean/);
  });
});
