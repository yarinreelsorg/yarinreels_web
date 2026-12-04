import { listarCatalogoParaAviso, listarSolicitacoesAgrupadas } from "./actions";
import SolicitacoesAdminClient from "./SolicitacoesAdminClient";

export const revalidate = 0;

export default async function SolicitacoesAdminPage() {
  const [solicitacoes, catalogo] = await Promise.all([
    listarSolicitacoesAgrupadas(),
    listarCatalogoParaAviso(),
  ]);

  return <SolicitacoesAdminClient solicitacoesIniciais={solicitacoes} catalogo={catalogo} />;
}
