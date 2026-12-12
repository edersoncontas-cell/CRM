import { describe, it, expect } from "vitest";
import {
  lerChecklist, aplicarOperacao, progressoChecklist, MAX_ITENS_CHECKLIST, MAX_TEXTO_ITEM,
  type ItemChecklist,
} from "../src/lib/checklist-negociacao";

const base: ItemChecklist[] = [
  { id: "a", texto: "Pedir IR", feito: false },
  { id: "b", texto: "Mandar proposta", feito: true },
];

describe("lerChecklist", () => {
  it("coluna vazia, texto quebrado ou formato errado vira lista vazia — o funil não cai", () => {
    expect(lerChecklist(null)).toEqual([]);
    expect(lerChecklist("{quebrado")).toEqual([]);
    expect(lerChecklist({ id: "a" })).toEqual([]);
  });
  it("descarta item sem id, sem texto ou repetido; feito só com true de verdade", () => {
    const r = lerChecklist([
      { id: "a", texto: "  Pedir   IR ", feito: "sim" },
      { id: "", texto: "sem id" },
      { id: "c", texto: "   " },
      { id: "a", texto: "repetido" },
      { id: "d", texto: "ok", feito: true },
    ]);
    expect(r).toEqual([{ id: "a", texto: "Pedir IR", feito: false }, { id: "d", texto: "ok", feito: true }]);
  });
  it("aceita o JSON gravado como texto", () => {
    expect(lerChecklist(JSON.stringify(base))).toEqual(base);
  });
});

describe("aplicarOperacao", () => {
  it("adiciona no fim, desmarcado, com o id dado", () => {
    const r = aplicarOperacao(base, { tipo: "adicionar", texto: "Conferir cadastro" }, "novo");
    expect(r).toEqual({ ok: true, itens: [...base, { id: "novo", texto: "Conferir cadastro", feito: false }] });
  });
  it("não adiciona item em branco nem passa do teto", () => {
    expect(aplicarOperacao(base, { tipo: "adicionar", texto: "   " }, "x").ok).toBe(false);
    const cheia = Array.from({ length: MAX_ITENS_CHECKLIST }, (_, i) => ({ id: `i${i}`, texto: "t", feito: false }));
    const r = aplicarOperacao(cheia, { tipo: "adicionar", texto: "mais um" }, "x");
    expect(r.ok).toBe(false);
  });
  it("corta texto longo", () => {
    const r = aplicarOperacao([], { tipo: "adicionar", texto: "x".repeat(500) }, "n");
    expect(r.ok && r.itens[0].texto.length).toBe(MAX_TEXTO_ITEM);
  });
  it("marca e desmarca", () => {
    const r = aplicarOperacao(base, { tipo: "alternar", id: "a" }, "");
    expect(r.ok && r.itens[0].feito).toBe(true);
    const r2 = aplicarOperacao(base, { tipo: "alternar", id: "b" }, "");
    expect(r2.ok && r2.itens[1].feito).toBe(false);
  });
  it("edita o texto e mantém o marcado", () => {
    const r = aplicarOperacao(base, { tipo: "editar", id: "b", texto: "Mandar proposta revisada" }, "");
    expect(r.ok && r.itens[1]).toEqual({ id: "b", texto: "Mandar proposta revisada", feito: true });
  });
  it("editar para vazio é recusado (apagar é pelo X)", () => {
    expect(aplicarOperacao(base, { tipo: "editar", id: "a", texto: "  " }, "").ok).toBe(false);
  });
  it("remove só o item pedido", () => {
    const r = aplicarOperacao(base, { tipo: "remover", id: "a" }, "");
    expect(r.ok && r.itens).toEqual([base[1]]);
  });
  it("item que não existe mais devolve erro, não finge que deu certo", () => {
    for (const op of [{ tipo: "remover", id: "z" }, { tipo: "alternar", id: "z" }, { tipo: "editar", id: "z", texto: "t" }] as const) {
      const r = aplicarOperacao(base, op, "");
      expect(r.ok).toBe(false);
    }
  });
});

describe("progressoChecklist", () => {
  it("conta feitos e total", () => {
    expect(progressoChecklist(base)).toEqual({ feitos: 1, total: 2 });
    expect(progressoChecklist([])).toEqual({ feitos: 0, total: 0 });
  });
});
