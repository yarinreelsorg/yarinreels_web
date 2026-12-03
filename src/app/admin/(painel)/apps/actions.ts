"use server";

import { revalidatePath } from "next/cache";
import { put } from "@vercel/blob";
import { pool } from "@/lib/db";
import { getSessaoAdmin } from "@/lib/admin-auth";
import { registrarLog } from "@/lib/auditoria";

// Gestão de Apps de Navegação é tarefa do dia a dia da equipe de suporte
// (cadastro de conteúdo, reordenar a barrinha) — não precisa ser exclusivo
// de SUPER_ADMIN como outras áreas mais sensíveis (financeiro, afiliados).
async function exigirAdmin() {
  const sessao = await getSessaoAdmin();
  if (!sessao) {
    throw new Error("Sessão expirada — faça login novamente.");
  }
  return sessao;
}

const TAMANHO_MAXIMO_LOGO = 2 * 1024 * 1024; // 2MB
const TIPOS_ACEITOS = ["image/png", "image/jpeg", "image/webp", "image/svg+xml", "image/gif"];

// Erros esperados voltam como { erro } em vez de throw: em produção o Next
// mascara a mensagem de exceções e o admin ficava sem saber o que deu errado.
export async function enviarLogoApp(formData: FormData): Promise<{ url?: string; erro?: string }> {
  await exigirAdmin();

  const arquivo = formData.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return { erro: "Selecione um arquivo de imagem." };
  }
  if (!TIPOS_ACEITOS.includes(arquivo.type)) {
    return { erro: "Formato não aceito. Use PNG, JPG, WEBP, SVG ou GIF." };
  }
  if (arquivo.size > TAMANHO_MAXIMO_LOGO) {
    return { erro: "Imagem muito grande — o limite é 2MB." };
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return {
      erro: "Armazenamento não configurado — falta a variável BLOB_READ_WRITE_TOKEN (crie um Blob Store no painel da Vercel).",
    };
  }

  const extensao = arquivo.name.split(".").pop() || "png";
  const nomeArquivo = `apps-logos/${crypto.randomUUID()}.${extensao}`;

  try {
    const blob = await put(nomeArquivo, arquivo, { access: "public" });
    return { url: blob.url };
  } catch (err) {
    console.error("[apps] falha ao enviar logo:", err);
    const motivo = err instanceof Error ? err.message : "erro desconhecido";
    return { erro: `O armazenamento recusou o envio: ${motivo}` };
  }
}

function revalidarTudo() {
  revalidatePath("/admin/apps");
  revalidatePath("/");
  revalidatePath("/catalogo");
}

export async function criarApp(nmApp: string, dsIcone: string): Promise<{ erro?: string }> {
  await exigirAdmin();

  const nome = nmApp.trim();
  if (!nome) return { erro: "Informe o nome do app." };

  const { rows: maxOrdem } = await pool.query<{ max: number | null }>(
    'SELECT MAX(nr_ordem) AS max FROM "APPS_NAVEGACAO"'
  );
  const proximaOrdem = (maxOrdem[0]?.max ?? -1) + 1;

  try {
    await pool.query(
      'INSERT INTO "APPS_NAVEGACAO" (nm_app, ds_icone, nr_ordem) VALUES ($1, $2, $3)',
      [nome, dsIcone.trim() || "▶️", proximaOrdem]
    );
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "23505") {
      return { erro: "Já existe um app com esse nome." };
    }
    throw err;
  }

  await registrarLog({ tp_acao: "CRIACAO", nm_entidade: "APPS_NAVEGACAO", ds_detalhes: { nome } });
  revalidarTudo();
  return {};
}

export async function editarApp(cdApp: string, nmApp: string, dsIcone: string, nomeAntigo: string) {
  await exigirAdmin();

  const nome = nmApp.trim();
  if (!nome) throw new Error("Informe o nome do app.");

  await pool.query('UPDATE "APPS_NAVEGACAO" SET nm_app = $1, ds_icone = $2 WHERE cd_app = $3', [
    nome,
    dsIcone.trim() || "▶️",
    cdApp,
  ]);

  // Se o nome mudou, atualiza também o que já foi marcado nos conteúdos —
  // senão o filtro por esse app para de bater com o conteúdo existente.
  if (nome !== nomeAntigo) {
    await pool.query('UPDATE "CONTEUDOS" SET nm_app_origem = $1 WHERE nm_app_origem = $2', [
      nome,
      nomeAntigo,
    ]);
  }

  await registrarLog({
    tp_acao: "EDICAO",
    nm_entidade: "APPS_NAVEGACAO",
    cd_entidade: cdApp,
    ds_detalhes: { de: nomeAntigo, para: nome },
  });
  revalidarTudo();
}

export async function removerApp(cdApp: string) {
  await exigirAdmin();

  await pool.query('DELETE FROM "APPS_NAVEGACAO" WHERE cd_app = $1', [cdApp]);

  await registrarLog({ tp_acao: "EXCLUSAO", nm_entidade: "APPS_NAVEGACAO", cd_entidade: cdApp });
  revalidarTudo();
}

export async function alternarVisibilidadeApp(cdApp: string, visivel: boolean) {
  await exigirAdmin();

  await pool.query('UPDATE "APPS_NAVEGACAO" SET sn_visivel = $1 WHERE cd_app = $2', [
    visivel,
    cdApp,
  ]);
  revalidarTudo();
}

export async function atualizarOrdemApps(ordem: string[]) {
  await exigirAdmin();

  await Promise.all(
    ordem.map((cdApp, indice) =>
      pool.query('UPDATE "APPS_NAVEGACAO" SET nr_ordem = $1 WHERE cd_app = $2', [indice, cdApp])
    )
  );
  revalidarTudo();
}
