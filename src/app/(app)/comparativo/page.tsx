import { redirect } from "next/navigation";

// A tela Comparativo saiu do CRM a pedido do vendedor. O endereço continua
// existindo ("as rotas ficam como estão") e leva às Fichas Técnicas, onde
// moram as máquinas e os concorrentes cadastrados.
export default function ComparativoPage() {
  redirect("/maquinas/fichas");
}
