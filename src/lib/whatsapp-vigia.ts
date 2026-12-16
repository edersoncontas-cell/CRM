// Vigia da conexão do WhatsApp (servidor). Regras puras em
// whatsapp-vigia-regra.ts.
//
// Roda de 5 em 5 minutos pelo cron mestre. Se a conexão caiu, religa sozinho
// (connect → restart) e só pede o QR Code depois de esgotar as tentativas.
// Também reaponta o webhook quando ele sai do lugar: instância "conectada"
// com webhook errado é o mesmo que estar fora do ar — as mensagens não chegam.

import { db } from "@/lib/db";
import { getConfig, setConfig } from "@/lib/config";
import * as zapi from "@/lib/zapi";
import { registrarZeusEvent } from "@/lib/zeus/eventos";
import { enviarPushNotificacao } from "@/lib/push";
import {
  decidirAcao, memoriaAposLeitura, memoriaAposTentativa, precisaMesmoDeQr, precisaAvisarServidorFora, descreverConexao,
  MEMORIA_VAZIA, type MemoriaVigia, type EstadoConexao, type AcaoVigia,
} from "@/lib/whatsapp-vigia-regra";
import { vigiaPausado } from "@/lib/whatsapp-vigia-pausa";
import { servidorEvolutionFora } from "@/lib/evolution-servidor-regra";

export const CHAVE_VIGIA = "whatsapp.vigia";
const TITULO_ALERTA_QR = "WhatsApp desconectado — escaneie o QR em /conexao";
const TITULO_ALERTA_SERVIDOR = "Servidor do WhatsApp (Evolution) fora do ar — reinicie a VPS no painel da hospedagem";

export async function lerMemoriaVigia(): Promise<MemoriaVigia> {
  const raw = await getConfig(CHAVE_VIGIA).catch(() => null);
  if (!raw) return MEMORIA_VAZIA;
  try { return { ...MEMORIA_VAZIA, ...(JSON.parse(raw) as Partial<MemoriaVigia>) }; }
  catch { return MEMORIA_VAZIA; }
}

async function gravarMemoria(m: MemoriaVigia): Promise<void> {
  await setConfig(CHAVE_VIGIA, JSON.stringify(m)).catch(() => {});
}

export type ResultadoVigia = {
  estado: EstadoConexao | "nao_configurado";
  acao: AcaoVigia | "nenhuma";
  conectado: boolean;
  religou: boolean;
  webhookCorrigido: boolean;
  precisaQr: boolean;
  /** A Evolution nem atendeu: é a VPS, não o WhatsApp. */
  servidorFora: boolean;
  descricao: string;
  erro?: string | null;
};

// `forcar` = pedido manual do vendedor ("Verificar e religar agora"): ignora a
// pausa da tela do QR, porque aí é ele mesmo mandando mexer na instância.
export async function vigiarConexao({ agora = new Date(), forcar = false }: { agora?: Date; forcar?: boolean } = {}): Promise<ResultadoVigia> {
  const urlWebhook = await zapi.urlWebhookCrm();
  const status = await zapi.statusConexao(urlWebhook).catch(() => null);

  if (!status?.configurado) {
    return { estado: "nao_configurado", acao: "nenhuma", conectado: false, religou: false, webhookCorrigido: false, precisaQr: false, servidorFora: false, descricao: "WhatsApp não configurado." };
  }

  const estado: EstadoConexao = status.conectado ? "aberta" : status.instanciaNaoExiste ? "sem_instancia" : "fechada";
  // Servidor que nem atende (02/10, VPS fora 2h+): connect/restart vão para
  // o mesmo vazio, e o aviso "escaneie o QR" mandava fazer o que não resolve.
  const servidorFora = !status.conectado && servidorEvolutionFora(status.erro);
  const memoriaAntes = await lerMemoriaVigia();
  const leitura = memoriaAposLeitura(memoriaAntes, estado, agora, servidorFora);
  let memoria = leitura.memoria;

  // Webhook fora do lugar: reaponta na hora, mesmo com a conexão de pé.
  //
  // Antes de trocar, confere se o endereço que está na instância já entrega
  // NESTE banco (o teste deixa uma marca aqui). Se entrega, é ele que vale: o
  // endereço guardado no banco pode ser de outra época — depois da volta para
  // o Neon, o vigia trocava um webhook que funcionava pelo endereço que o Neon
  // tinha guardado em 23/09, sem saber se ele ainda respondia.
  let webhookCorrigido = false;
  if (status.conectado && status.webhookOk === false && urlWebhook) {
    const atual = await zapi.lerWebhookEvolution().catch(() => null);
    const urlAtual = atual?.enabled ? atual.url ?? "" : "";
    const baseAtual = urlAtual.replace(/\/api\/webhooks\/evolution.*$/, "");
    const entregaAqui = !!baseAtual && (await zapi.testarWebhookDeFora(urlAtual).catch(() => null))?.ok === true;
    let destino = urlWebhook;
    if (entregaAqui) {
      await zapi.confirmarUrlPublica(baseAtual).catch(() => {});
      // Mesmo endereço, só com a chave na URL do jeito que o CRM monta: assim
      // a próxima leitura já bate e o teste não se repete a cada 5 min.
      destino = (await zapi.urlWebhookCrm()) ?? urlWebhook;
    }
    const r = await zapi.configurarWebhookEvolution(destino).catch(() => ({ ok: false }));
    webhookCorrigido = r.ok === true;
    if (webhookCorrigido) {
      await registrarZeusEvent({
        tipo: "health",
        titulo: entregaAqui ? "Webhook do WhatsApp: o endereço que já entregava aqui passou a ser o oficial" : "Webhook do WhatsApp reapontado para o CRM",
        severidade: "baixa",
      }).catch(() => {});
    }
  }

  // Tela do QR aberta: não mexe na instância (cada restart invalida o código
  // que o vendedor está escaneando naquele instante).
  const pausado = !forcar && (await vigiaPausado(agora).catch(() => false));
  const acao = pausado || servidorFora ? "esperar" : decidirAcao(estado, memoria, agora);
  let religou = false;
  let erro: string | null = null;

  if (acao === "conectar" || acao === "reiniciar" || acao === "criar_instancia") {
    memoria = memoriaAposTentativa(memoria, agora);
    if (acao === "criar_instancia") {
      const r = await zapi.criarInstanciaEvolution(urlWebhook).catch(() => ({ ok: false, erro: "falhou" }));
      if (!r.ok) erro = r.erro ?? null;
    } else if (acao === "conectar") {
      const r = await zapi.reconectar();
      religou = r.conectado;
      if (!r.ok) erro = r.erro ?? null;
    } else {
      await zapi.reiniciar().catch(() => false);
      // Depois do restart o socket sobe sozinho; um connect logo em seguida
      // encurta a volta quando a credencial ainda está lá.
      const r = await zapi.reconectar().catch(() => ({ ok: false, conectado: false }));
      religou = r.conectado;
    }

    if (religou) {
      const pos = memoriaAposLeitura({ ...memoria, ultimoEstado: estado }, "aberta", agora);
      memoria = { ...pos.memoria, reconexoesAutomaticas: memoria.reconexoesAutomaticas + 1 };
      await registrarZeusEvent({ tipo: "health", titulo: "WhatsApp religado automaticamente", severidade: "baixa", detalhe: { acao } }).catch(() => {});
      await db.zeusEvent.updateMany({ where: { titulo: TITULO_ALERTA_QR, resolvido: false }, data: { resolvido: true } }).catch(() => {});
    }
  }

  // Servidor fora: um aviso por queda, dizendo o que é de verdade.
  if (servidorFora && precisaAvisarServidorFora(memoria, agora)) {
    memoria = { ...memoria, avisouServidorFora: true };
    await registrarZeusEvent({ tipo: "health", titulo: TITULO_ALERTA_SERVIDOR, severidade: "alta", detalhe: { desde: memoria.servidorForaDesde, erro: status.erro ?? null } }).catch(() => {});
    await enviarPushNotificacao({
      title: "⚠️ Servidor do WhatsApp fora do ar",
      body: "A VPS da Evolution não responde — não é o QR. Abra /conexao: ele diz o que tocar no painel da hospedagem.",
      url: "/conexao", tag: "zeus-wa-servidor",
    }).catch(() => {});
  }
  if (memoriaAntes.servidorForaDesde && !servidorFora) {
    await db.zeusEvent.updateMany({ where: { titulo: TITULO_ALERTA_SERVIDOR, resolvido: false }, data: { resolvido: true } }).catch(() => {});
  }

  // Só avisa o vendedor quando o religamento automático se esgotou.
  const precisaQr = !religou && estado !== "aberta" && !servidorFora && precisaMesmoDeQr(memoria, agora);
  if (precisaQr && !memoria.avisouQr) {
    memoria = { ...memoria, avisouQr: true };
    await registrarZeusEvent({ tipo: "health", titulo: TITULO_ALERTA_QR, severidade: "alta", detalhe: { tentativas: memoria.tentativas, erro: status.erro ?? erro ?? null } }).catch(() => {});
    await enviarPushNotificacao({
      title: "⚠️ WhatsApp fora do ar",
      body: "Tentei religar sozinho e não deu. Escaneie o QR em /conexao.",
      url: "/conexao", tag: "zeus-wa-desconectado",
    }).catch(() => {});
  }

  if (estado === "aberta" || religou) {
    await db.zeusEvent.updateMany({ where: { titulo: TITULO_ALERTA_QR, resolvido: false }, data: { resolvido: true } }).catch(() => {});
  }

  await gravarMemoria(memoria);

  // O que o vigia viu, no registro do servidor. Conexão de pé não escreve nada
  // (seria ruído a cada 5 min); qualquer outra coisa escreve UMA linha com o
  // estado, o que o servidor respondeu e o que foi feito. Antes disto uma queda
  // não deixava rastro nenhum no registro, e a causa só se descobria olhando a
  // VPS (12/2026: "caiu de novo" sem ninguém conseguir dizer por quê).
  if (estado !== "aberta" || religou) {
    console.warn(`[whatsapp-vigia] estado=${estado} servidorFora=${servidorFora} acao=${acao} religou=${religou} pausado=${pausado} erro=${(erro ?? status.erro ?? "-").toString().slice(0, 200)}`);
  }

  return {
    estado, acao, conectado: status.conectado || religou, religou, webhookCorrigido, precisaQr, servidorFora,
    descricao: descreverConexao(memoria, agora), erro: erro ?? status.erro ?? null,
  };
}
