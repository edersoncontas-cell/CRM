"use client";

// Checklist visível no card do funil: marcar, editar (toque no texto),
// adicionar e apagar, sem abrir formulário. Regras em lib/checklist-negociacao.ts.
//
// A tela muda NA HORA (o vendedor está na rua, no celular) e as gravações vão
// para o servidor em fila, uma de cada vez. Se uma falha, a lista volta para o
// que está no banco e o card DIZ que não salvou — nunca fica marcado algo que
// não foi gravado.
//
// Mora FORA da área de arrasto do card (o dnd-kit marca aquele bloco como
// role="button" e botão dentro dele não recebe clique — CLAUDE.md, item 11).

import { useEffect, useRef, useState } from "react";
import { Check, ListChecks, Plus, X, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  aplicarOperacao, progressoChecklist, MAX_TEXTO_ITEM,
  type ItemChecklist, type OperacaoChecklist,
} from "@/lib/checklist-negociacao";
import { alterarChecklistAction } from "@/lib/checklist-negociacao-actions";

const parar = {
  onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onTouchStart: (e: React.SyntheticEvent) => e.stopPropagation(),
  onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation(),
};

export function ChecklistNegociacao({ negociacaoId, inicial }: { negociacaoId: string; inicial: ItemChecklist[] }) {
  const [itens, setItens] = useState<ItemChecklist[]>(inicial);
  const [editando, setEditando] = useState<string | null>(null);
  const [textoEdicao, setTextoEdicao] = useState("");
  const [adicionando, setAdicionando] = useState(false);
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(0);

  // O que o banco confirmou por último, a fila de gravações e a tradução do id
  // provisório (item recém-adicionado) para o id que o servidor deu.
  const confirmados = useRef<ItemChecklist[]>(inicial);
  const naTela = useRef<ItemChecklist[]>(inicial);
  const pendentes = useRef(0);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const idReal = useRef(new Map<string, string>());

  function mostrar(lista: ItemChecklist[]) {
    naTela.current = lista;
    setItens(lista);
  }

  // Tela recarregada pelo servidor (outra aba, outro aparelho): adota a lista
  // nova se não há nada pendente.
  const chaveInicial = JSON.stringify(inicial);
  useEffect(() => {
    if (pendentes.current === 0) { confirmados.current = inicial; mostrar(inicial); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveInicial]);

  function executar(op: OperacaoChecklist) {
    const tmp = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const local = aplicarOperacao(naTela.current, op, tmp);
    if (!local.ok) { setErro(local.erro); return; }
    setErro(null);
    mostrar(local.itens);
    pendentes.current += 1;
    setSalvando(pendentes.current);

    fila.current = fila.current.then(async () => {
      const traduzida: OperacaoChecklist = "id" in op ? { ...op, id: idReal.current.get(op.id) ?? op.id } : op;
      const r = await alterarChecklistAction(negociacaoId, traduzida).catch(() => ({ ok: false as const, erro: "Não deu para salvar o checklist (sem conexão com o CRM?). Tente de novo.", itens: undefined }));
      if (r.ok) {
        if (op.tipo === "adicionar") {
          const criado = r.itens.find((i) => !confirmados.current.some((c) => c.id === i.id));
          if (criado) idReal.current.set(tmp, criado.id);
        }
        confirmados.current = r.itens;
      } else {
        if (r.itens) confirmados.current = r.itens;
        setErro(r.erro);
      }
    }).finally(() => {
      pendentes.current -= 1;
      setSalvando(pendentes.current);
      // Fila vazia: a tela passa a mostrar exatamente o que o banco tem (com os
      // ids de verdade), acertando qualquer falha no meio do caminho.
      if (pendentes.current === 0) mostrar(confirmados.current);
    });
  }

  function salvarEdicao() {
    const id = editando;
    setEditando(null);
    if (!id) return;
    const atual = naTela.current.find((i) => i.id === id);
    const texto = textoEdicao.trim();
    if (!atual || texto === atual.texto) return;
    if (!texto) { setErro("O item não pode ficar em branco — para tirar, use o X."); return; }
    executar({ tipo: "editar", id, texto });
  }

  function adicionar() {
    const texto = novo.trim();
    if (!texto) { setAdicionando(false); return; }
    executar({ tipo: "adicionar", texto });
    setNovo("");
  }

  const { feitos, total } = progressoChecklist(itens);

  return (
    <div {...parar} className="mt-2.5 border-t border-[var(--funil-card-borda)] pt-2 cursor-default">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--funil-card-texto2)]">
        <ListChecks size={12} />
        <span>Checklist</span>
        {total > 0 && (
          <span className={cn("rounded-full px-1.5 text-[10px] font-bold", feitos === total ? "bg-emerald-500/20 text-emerald-500" : "bg-[var(--menu-hover)]")}>
            {feitos}/{total}
          </span>
        )}
        {salvando > 0 && <Loader2 size={11} className="ml-auto animate-spin" aria-label="Salvando" />}
      </div>
      {total > 0 && (
        <div className="mb-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--funil-card-borda)]">
          <div className="h-full rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${(feitos / total) * 100}%` }} />
        </div>
      )}

      {total > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto overscroll-contain pr-0.5">
          {itens.map((i) => (
            <li key={i.id} className="group/item flex items-start gap-1.5 rounded-md px-0.5 py-0.5 hover:bg-[var(--menu-hover)]">
              <button
                type="button"
                role="checkbox"
                aria-checked={i.feito}
                aria-label={i.feito ? `Desmarcar: ${i.texto}` : `Marcar como feito: ${i.texto}`}
                onClick={() => executar({ tipo: "alternar", id: i.id })}
                // min-h-0/min-w-0: no celular a regra global dá 44 px a todo
                // botão, e a caixinha virava um bloco que escondia a lista. A
                // área de toque fica em 28 px; a caixinha visível, pequena.
                className="group/caixa -my-1.5 -ml-1.5 flex h-7 min-h-0 w-7 min-w-0 shrink-0 items-center justify-center"
              >
                <span
                  className={cn(
                    "flex h-4 w-4 items-center justify-center rounded border transition-colors",
                    i.feito ? "border-emerald-500 bg-emerald-500 text-white" : "border-[var(--funil-card-texto2)] group-hover/caixa:border-agro-400",
                  )}
                >
                  {i.feito && <Check size={11} strokeWidth={3} />}
                </span>
              </button>
              {editando === i.id ? (
                <input
                  autoFocus
                  value={textoEdicao}
                  maxLength={MAX_TEXTO_ITEM}
                  onChange={(e) => setTextoEdicao(e.target.value)}
                  onBlur={salvarEdicao}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") { e.preventDefault(); salvarEdicao(); }
                    if (e.key === "Escape") setEditando(null);
                  }}
                  className="min-w-0 flex-1 rounded border border-agro-400 bg-transparent px-1 text-xs text-[var(--funil-card-texto)] outline-none"
                />
              ) : (
                <button
                  type="button"
                  title="Toque para editar"
                  onClick={() => { setEditando(i.id); setTextoEdicao(i.texto); }}
                  className={cn(
                    "min-h-0 min-w-0 flex-1 break-words text-left text-xs leading-snug",
                    i.feito ? "text-[var(--funil-card-texto2)] line-through opacity-70" : "text-[var(--funil-card-texto)]",
                  )}
                >
                  {i.texto}
                </button>
              )}
              <button
                type="button"
                aria-label={`Apagar item: ${i.texto}`}
                title="Apagar item"
                onClick={() => executar({ tipo: "remover", id: i.id })}
                className="-my-1 flex h-6 min-h-0 w-6 min-w-0 shrink-0 items-center justify-center rounded text-[var(--funil-card-texto2)] opacity-80 hover:bg-red-500/15 hover:text-red-500 hover:opacity-100"
              >
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {adicionando ? (
        <div className="mt-1 flex items-center gap-1">
          <input
            autoFocus
            value={novo}
            maxLength={MAX_TEXTO_ITEM}
            placeholder="Novo item…"
            onChange={(e) => setNovo(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") { e.preventDefault(); adicionar(); }
              if (e.key === "Escape") { setAdicionando(false); setNovo(""); }
            }}
            className="min-w-0 flex-1 rounded-md border border-[var(--funil-card-borda)] bg-transparent px-1.5 py-1 text-xs text-[var(--funil-card-texto)] outline-none focus:border-agro-400"
          />
          <button type="button" onClick={adicionar} className="min-h-0 min-w-0 shrink-0 rounded-md bg-agro-400 px-2.5 py-1.5 text-[11px] font-bold text-slate-900">OK</button>
          <button type="button" aria-label="Cancelar" onClick={() => { setAdicionando(false); setNovo(""); }} className="flex h-7 min-h-0 w-7 min-w-0 shrink-0 items-center justify-center rounded-md text-[var(--funil-card-texto2)] hover:bg-[var(--menu-hover)]"><X size={12} /></button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdicionando(true)}
          className="mt-1 flex min-h-0 min-w-0 items-center gap-1 rounded-md px-1 py-1 text-[11px] font-medium text-[var(--funil-card-texto2)] hover:bg-[var(--menu-hover)] hover:text-agro-500"
        >
          <Plus size={12} /> Adicionar item
        </button>
      )}

      {erro && <p role="alert" className="mt-1 rounded-md bg-red-500/10 px-1.5 py-1 text-[11px] leading-snug text-red-500">{erro}</p>}
    </div>
  );
}
