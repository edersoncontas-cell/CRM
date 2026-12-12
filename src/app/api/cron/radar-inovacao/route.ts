import { NextRequest, NextResponse } from "next/server";
import { cronAutorizado } from "@/lib/whatsapp-settings";

export const dynamic = "force-dynamic";

// O radar de inovação saiu do CRM a pedido do vendedor (a tela e a pesquisa
// noturna, que gastava IA). O endereço continua respondendo — "as rotas ficam
// como estão" — para um agendador externo antigo não receber erro, mas não
// faz mais nada: nem pesquisa, nem IA, nem banco.
export async function GET(req: NextRequest) {
  if (!cronAutorizado(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, desligado: true, motivo: "O radar de inovação foi retirado do CRM." });
}
