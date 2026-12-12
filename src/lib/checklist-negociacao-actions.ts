"use server";

// Grava o checklist do card de negociação, UMA operação por vez (marcar,
// editar, adicionar, apagar). A regra mora em lib/checklist-negociacao.ts.
//
// Lê e grava dentro da mesma transação, com a linha travada (FOR UPDATE):
// dois toques rápidos no celular, ou o PC e o celular ao mesmo tempo, não
// apagam o item um do outro.

import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { lerChecklist, aplicarOperacao, type ItemChecklist, type OperacaoChecklist } from "@/lib/checklist-negociacao";

export async function alterarChecklistAction(
  negociacaoId: string,
  op: OperacaoChecklist,
): Promise<{ ok: true; itens: ItemChecklist[] } | { ok: false; erro: string; itens?: ItemChecklist[] }> {
  try {
    const r = await db.$transaction(async (tx) => {
      const linhas = await tx.$queryRaw<{ checklist: unknown }[]>`SELECT "checklist" FROM "Negociacao" WHERE "id" = ${negociacaoId} FOR UPDATE`;
      if (!linhas.length) return { ok: false as const, erro: "Esta negociação não existe mais (foi excluída)." };
      const atual = lerChecklist(linhas[0].checklist);
      const res = aplicarOperacao(atual, op, randomUUID().slice(0, 12));
      // Devolve a lista do banco junto com o erro: a tela se acerta com ela.
      if (!res.ok) return { ok: false as const, erro: res.erro, itens: atual };
      await tx.negociacao.update({
        where: { id: negociacaoId },
        data: { checklist: res.itens.length ? (res.itens as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
      });
      return { ok: true as const, itens: res.itens };
    });
    // Ação que grava revalida a tela: é o que renova a cópia do modo sem sinal.
    if (r.ok) revalidatePath("/negociacoes");
    return r;
  } catch (e) {
    console.error("[checklist-negociacao]", e);
    return { ok: false, erro: "Não deu para salvar o checklist (sem conexão com o CRM?). Tente de novo." };
  }
}
