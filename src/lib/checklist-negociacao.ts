// Checklist do card de negociação: itens que o vendedor marca, edita, acrescenta
// e apaga direto no card do funil ("levar proposta", "pedir IR", "conferir
// cadastro no banco"...). Gravado em Negociacao.checklist (JSON).
//
// As Demandas já têm checklist (lib/demandas.ts), mas lá é texto "um item por
// linha" editado num formulário: aqui cada item tem id, porque o vendedor mexe
// em UM item de cada vez, no card, no celular.
//
// Módulo PURO (sem banco): a tela importa daqui e o teste prova cada regra.

export type ItemChecklist = { id: string; texto: string; feito: boolean };

export type OperacaoChecklist =
  | { tipo: "adicionar"; texto: string }
  | { tipo: "editar"; id: string; texto: string }
  | { tipo: "alternar"; id: string }
  | { tipo: "remover"; id: string };

/** Teto de itens por card e de letras por item — o card mora no celular. */
export const MAX_ITENS_CHECKLIST = 40;
export const MAX_TEXTO_ITEM = 200;

const limparTexto = (t: unknown) =>
  (typeof t === "string" ? t : "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXTO_ITEM);

/** Lê o que está gravado. Qualquer coisa estranha vira lista vazia ou item descartado — nunca derruba o funil. */
export function lerChecklist(bruto: unknown): ItemChecklist[] {
  let v = bruto;
  if (typeof v === "string") {
    try { v = JSON.parse(v); } catch { return []; }
  }
  if (!Array.isArray(v)) return [];
  const vistos = new Set<string>();
  const itens: ItemChecklist[] = [];
  for (const i of v) {
    if (!i || typeof i !== "object") continue;
    const o = i as Record<string, unknown>;
    const id = typeof o.id === "string" && o.id.trim() ? o.id.trim() : null;
    const texto = limparTexto(o.texto);
    if (!id || !texto || vistos.has(id)) continue;
    vistos.add(id);
    itens.push({ id, texto, feito: o.feito === true });
    if (itens.length >= MAX_ITENS_CHECKLIST) break;
  }
  return itens;
}

export type ResultadoOperacao = { ok: true; itens: ItemChecklist[] } | { ok: false; erro: string };

/**
 * Aplica UMA operação sobre a lista. `novoId` só é usado no "adicionar" (o
 * servidor gera; o teste passa um fixo). Item que não existe mais (apagado em
 * outro aparelho) devolve erro claro em vez de fingir que deu certo.
 */
export function aplicarOperacao(lista: ItemChecklist[], op: OperacaoChecklist, novoId: string): ResultadoOperacao {
  if (op.tipo === "adicionar") {
    const texto = limparTexto(op.texto);
    if (!texto) return { ok: false, erro: "Escreva o item antes de adicionar." };
    if (lista.length >= MAX_ITENS_CHECKLIST) return { ok: false, erro: `O checklist já tem ${MAX_ITENS_CHECKLIST} itens — apague algum antes.` };
    return { ok: true, itens: [...lista, { id: novoId, texto, feito: false }] };
  }
  const existe = lista.some((i) => i.id === op.id);
  if (!existe) return { ok: false, erro: "Este item não existe mais (foi apagado em outra tela). A lista foi atualizada." };
  if (op.tipo === "remover") return { ok: true, itens: lista.filter((i) => i.id !== op.id) };
  if (op.tipo === "alternar") return { ok: true, itens: lista.map((i) => (i.id === op.id ? { ...i, feito: !i.feito } : i)) };
  const texto = limparTexto(op.texto);
  if (!texto) return { ok: false, erro: "O item não pode ficar em branco — para tirar, use o X." };
  return { ok: true, itens: lista.map((i) => (i.id === op.id ? { ...i, texto } : i)) };
}

/** "3/5" do card. */
export function progressoChecklist(lista: ItemChecklist[]): { feitos: number; total: number } {
  return { feitos: lista.filter((i) => i.feito).length, total: lista.length };
}
