"use client";

import { useState, useTransition } from "react";
import { X, DollarSign } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { marcarComissoesPagas } from "@/lib/actions";

type Pendente = {
  id: string;
  clienteNome: string;
  maquina: string | null;
  valor: number | null;
  comissao: number;
};

// Confirmar comissões pagas.
//
// 12/12, pedido do vendedor: "abrir só quando ele clicar, sem nenhuma venda
// marcada de antemão". Antes a janela abria sozinha depois do 5º dia útil,
// com TODAS as vendas já marcadas — um "Confirmar" apressado dava como paga
// comissão que ele não recebeu. Agora ela só abre pelo botão, vazia, e ele
// marca uma a uma o que caiu na conta. Depois do 5º dia útil o botão ganha
// destaque (é o lembrete), mas não abre nada por conta própria.
export function PopupComissoesPendentes({
  pendentes,
  lembrete,
  mesReferencia,
}: {
  pendentes: Pendente[];
  /** Depois do 5º dia útil: o botão fica em destaque. */
  lembrete: boolean;
  mesReferencia: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [erro, setErro] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (pendentes.length === 0) return null;

  function abrir() {
    setSelecionados(new Set());
    setErro(null);
    setAberto(true);
  }

  function toggle(id: string) {
    setSelecionados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function confirmar() {
    const ids = [...selecionados];
    if (!ids.length) return;
    setErro(null);
    startTransition(async () => {
      try {
        const r = await marcarComissoesPagas(ids, mesReferencia);
        if (!r?.ok) { setErro("Não consegui gravar. Nada foi marcado como pago — tente de novo."); return; }
        setAberto(false);
      } catch {
        setErro("Não consegui gravar (sem conexão?). Nada foi marcado como pago — tente de novo.");
      }
    });
  }

  const totalSelecionado = pendentes.filter((p) => selecionados.has(p.id)).reduce((s, p) => s + p.comissao, 0);

  return (
    <>
      <div className={`mb-6 flex flex-col gap-3 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center ${lembrete ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white"}`}>
        <div className="flex min-w-0 flex-1 items-start gap-3 text-sm sm:items-center">
          <DollarSign size={18} className="mt-0.5 shrink-0 text-emerald-600 sm:mt-0" />
          <div className="min-w-0">
            <div className="font-semibold text-slate-800">{pendentes.length} comissão(ões) aguardando confirmação de pagamento</div>
            <div className="text-xs text-slate-500">
              {lembrete ? "Já passou o 5º dia útil — confira o que caiu na conta." : "Marque como paga só o que já caiu na conta."}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={abrir}
          className="w-full shrink-0 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-agro-400 hover:bg-slate-800 transition-colors sm:w-auto"
        >
          Confirmar comissões pagas
        </button>
      </div>

      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => !pending && setAberto(false)}>
          <div className="w-full max-w-lg rounded-3xl bg-white shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-slate-900 to-slate-800 px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <DollarSign size={18} className="text-emerald-400" /> Pagamento de comissões
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">Marque só as comissões que já foram pagas</p>
              </div>
              <button onClick={() => setAberto(false)} aria-label="Fechar" className="rounded-xl p-2 text-slate-400 hover:bg-white/10 hover:text-white transition-all">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-2 max-h-[50vh] overflow-y-auto">
              {pendentes.map((p) => (
                <label key={p.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5 cursor-pointer hover:bg-slate-50 transition-colors">
                  <input
                    type="checkbox"
                    checked={selecionados.has(p.id)}
                    onChange={() => toggle(p.id)}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-400"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-800 truncate">{p.clienteNome}</div>
                    <div className="text-xs text-slate-500 truncate">{p.maquina ?? "—"}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-slate-800">{formatCurrency(p.valor)}</div>
                    <div className="text-xs text-emerald-600">+{formatCurrency(p.comissao)}</div>
                  </div>
                </label>
              ))}
            </div>

            {erro && <p className="mx-5 mb-1 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{erro}</p>}

            <div className="p-5 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
              <div className="flex-1 text-sm">
                <span className="text-slate-500">Selecionado: </span>
                <span className="font-bold text-emerald-600">{formatCurrency(totalSelecionado)}</span>
              </div>
              <button onClick={() => setAberto(false)} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-gray-50 transition-colors">
                Depois
              </button>
              <button
                onClick={confirmar}
                disabled={pending || selecionados.size === 0}
                className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-agro-400 hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                {pending ? "Confirmando..." : selecionados.size === 0 ? "Marque o que foi pago" : `Confirmar pagamento (${selecionados.size})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
