// Regras da Central de alertas que decidem o que NÃO aparece. Módulo puro
// (sem banco), para o teste provar cada uma sem precisar de Postgres.
//
// Pedido do vendedor (12/12): "não alertar negociações já vendidas,
// faturadas ou perdidas, e tirar os alertas repetidos". E: "o pós-venda fica
// só nos Alertas, sem repetição".

/**
 * Tipos de alerta do ZEUS (tabela Alerta) que só fazem sentido com uma
 * negociação DE PÉ. "Negociação esfriando" de quem já comprou, ou
 * "concorrente citado" de quem já perdeu, é cobrança de coisa encerrada.
 */
export const TIPOS_DA_NEGOCIACAO = ["esfriando", "concorrente"] as const;

/**
 * Tipos que outro grupo da Central já mostra inteiros: "Visita amanhã" é o
 * mesmo aviso do grupo "Visitas de hoje e de amanhã" — aparecia duas vezes.
 */
export const TIPOS_JA_NUM_GRUPO = ["visita_amanha"] as const;

const daNegociacao = new Set<string>(TIPOS_DA_NEGOCIACAO);
const jaNumGrupo = new Set<string>(TIPOS_JA_NUM_GRUPO);

/**
 * Os alertas do ZEUS que entram na Central.
 *
 * - tira os que dependem de negociação quando o cliente não tem nenhuma de
 *   pé (todas vendidas, faturadas ou perdidas);
 * - tira os que outro grupo já mostra;
 * - um por cliente e tipo (o mais à frente na lista, que vem ordenada por
 *   severidade e data).
 */
export function alertasQueValem<T extends { clienteId: string; tipo: string }>(
  alertas: T[],
  clientesComNegocioDePe: Set<string>,
): T[] {
  const vistos = new Set<string>();
  return alertas.filter((a) => {
    if (jaNumGrupo.has(a.tipo)) return false;
    if (daNegociacao.has(a.tipo) && !clientesComNegocioDePe.has(a.clienteId)) return false;
    const chave = `${a.clienteId}:${a.tipo}`;
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

/**
 * Demanda de pós-venda criada pelo CRM. Desde 12/12 o pós-venda vive só no
 * grupo "Pós-venda" da Central: as que o robô criou antes continuam no banco
 * (nada é apagado), mas não aparecem mais na lista de Demandas nem no grupo
 * de demandas vencidas — senão o mesmo cliente seria cobrado duas vezes.
 */
//
// Pela ORIGEM, que nunca é nula (padrão "manual"). Pela chave não: ela é nula
// nas demandas anotadas à mão, e NOT (chave LIKE …) com chave nula dá NULL —
// o filtro esconderia justamente as demandas dele.
export function ehDemandaDePosVenda(d: { origem: string }): boolean {
  return d.origem === "posvenda";
}

/** Filtro Prisma equivalente, para as listas e contagens de demandas. */
export const SEM_DEMANDA_DE_POSVENDA = { origem: { not: "posvenda" } };

type ItemComCliente = { id: string; clienteId?: string | null; tipoAlerta?: string };
type GrupoComItens<I extends ItemComCliente> = { id: string; itens: I[] };

/**
 * O mesmo cliente não aparece em dois lugares para o mesmo assunto.
 *
 * - "Clientes com 30+ dias sem contato" é o grupo mais genérico: quem já está
 *   em outro grupo (negócio sem visita, pós-venda, alerta do ZEUS…) sai dele.
 * - "Negociação esfriando" diz o mesmo que "Negócio que precisa de visita"
 *   (negociação aberta, dias sem contato): fica só o da visita, que traz a
 *   ação.
 * - Dentro de um grupo, o mesmo item não entra duas vezes.
 *
 * Roda DEPOIS de tirar os itens que ele marcou como resolvidos: se resolveu
 * o da visita, o "esfriando" volta a aparecer, em vez de sumirem os dois.
 */
export function tirarRepetidos<I extends ItemComCliente, G extends GrupoComItens<I>>(grupos: G[]): G[] {
  const clientesEm = (pred: (g: G) => boolean) =>
    new Set(grupos.filter(pred).flatMap((g) => g.itens.map((i) => i.clienteId).filter((c): c is string => !!c)));
  const foraDoSemContato = clientesEm((g) => g.id !== "semcontato");
  const noVisitar = clientesEm((g) => g.id === "visitar");

  return grupos.map((g) => {
    const vistos = new Set<string>();
    const itens = g.itens.filter((i) => {
      if (vistos.has(i.id)) return false;
      vistos.add(i.id);
      if (g.id === "semcontato" && i.clienteId && foraDoSemContato.has(i.clienteId)) return false;
      if (g.id === "comerciais" && i.tipoAlerta === "esfriando" && i.clienteId && noVisitar.has(i.clienteId)) return false;
      return true;
    });
    return { ...g, itens };
  });
}
