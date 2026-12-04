"use server";

import { pool } from "@/lib/db";
import { getSessaoAdmin } from "@/lib/admin-auth";
import { normalizarTitulo } from "./normalizar";
import { revalidatePath } from "next/cache";

// Chave SQL: ignora maiúsculas/minúsculas e espaços sobrando (inclusive
// duplos no meio). É o "nome exato" de um pedido — usada igual no SELECT, no
// DELETE e no aviso. A junção de nomes parecidos é feita depois, em JS.
const CHAVE_TITULO = `lower(regexp_replace(trim(ds_titulo), '\\s+', ' ', 'g'))`;

export type FilmeCatalogo = { cd_conteudo: string; nm_titulo: string };

export type SolicitacaoAgrupada = {
  /** Identificador estável do grupo na UI (= primeira chave SQL). */
  chave: string;
  /** Todas as chaves SQL (nomes exatos) que caem neste grupo. */
  chaves: string[];
  ds_titulo: string;
  /** Outras grafias/títulos pedidos que foram juntados neste grupo. */
  variacoes: string[];
  total: number;
  ultima_solicitacao: string;
  /** Filme do catálogo que bate com o pedido, se houver. */
  filme: FilmeCatalogo | null;
};

async function exigirAdmin() {
  if (!(await getSessaoAdmin())) {
    throw new Error("Sessão expirada — faça login novamente.");
  }
}

export async function listarCatalogoParaAviso(): Promise<FilmeCatalogo[]> {
  await exigirAdmin();
  const { rows } = await pool.query<FilmeCatalogo>(
    `SELECT cd_conteudo, nm_titulo FROM "CONTEUDOS" ORDER BY ts_criacao DESC`
  );
  return rows;
}

/** Procura os nomes pedidos no catálogo: primeiro o nome igual, depois um
 * título que contenha o pedido inteiro. A segunda regra exige 3+ palavras,
 * senão um pedido como "minha esposa" bateria com um filme qualquer. */
function acharFilme(
  pedidos: string[],
  catalogo: (FilmeCatalogo & { norm: string })[]
): FilmeCatalogo | null {
  const normas = pedidos.map(normalizarTitulo).filter(Boolean);
  const achado =
    catalogo.find((f) => normas.includes(f.norm)) ??
    catalogo.find((f) =>
      normas.some((n) => n.split(" ").length >= 3 && ` ${f.norm} `.includes(` ${n} `))
    );
  return achado ? { cd_conteudo: achado.cd_conteudo, nm_titulo: achado.nm_titulo } : null;
}

export async function listarSolicitacoesAgrupadas(): Promise<SolicitacaoAgrupada[]> {
  await exigirAdmin();
  const catalogo = (await listarCatalogoParaAviso()).map((f) => ({
    ...f,
    norm: normalizarTitulo(f.nm_titulo),
  }));
  const { rows } = await pool.query<{
    chave: string;
    ds_titulo: string;
    total: string;
    ultima_solicitacao: string;
  }>(
    `SELECT ${CHAVE_TITULO} AS chave,
            (array_agg(ds_titulo ORDER BY ts_criacao))[1] AS ds_titulo,
            COUNT(*) AS total,
            MAX(ts_criacao) AS ultima_solicitacao
     FROM "SOLICITACOES_DRAMA"
     GROUP BY chave`
  );

  const nomes = rows
    .map((r) => ({
      chave: r.chave,
      ds_titulo: r.ds_titulo,
      total: Number(r.total),
      ultima: new Date(r.ultima_solicitacao).getTime(),
      norm: normalizarTitulo(r.ds_titulo),
    }))
    // Mais curtos primeiro: o nome curto vira a "raiz" e os mais longos
    // ("X" e "X e seu marido bilionário") são anexados a ele.
    .sort((a, b) => a.norm.length - b.norm.length);

  const grupos: { raiz: string; membros: typeof nomes }[] = [];
  for (const n of nomes) {
    // Mesmo título sem acento/pontuação, ou começa com um título de 2+
    // palavras já existente (limite de palavra, pra "mae solo" não engolir
    // "mae soloista"). 2+ palavras evita que "A" ou "Amor" juntem tudo.
    const grupo = grupos.find(
      (g) =>
        n.norm === g.raiz ||
        (g.raiz.includes(" ") && n.norm.startsWith(`${g.raiz} `))
    );
    if (grupo) grupo.membros.push(n);
    else grupos.push({ raiz: n.norm, membros: [n] });
  }

  return grupos
    .map(({ membros }) => {
      // Título exibido: o nome mais pedido (empate: o mais recente).
      const principal = [...membros].sort((a, b) => b.total - a.total || b.ultima - a.ultima)[0];
      return {
        chave: membros[0].chave,
        chaves: membros.map((m) => m.chave),
        ds_titulo: principal.ds_titulo,
        variacoes: membros
          .filter((m) => m !== principal)
          .map((m) => m.ds_titulo),
        total: membros.reduce((soma, m) => soma + m.total, 0),
        ultima: Math.max(...membros.map((m) => m.ultima)),
        filme: acharFilme(
          [principal, ...membros.filter((m) => m !== principal)].map((m) => m.ds_titulo),
          catalogo
        ),
      };
    })
    .sort((a, b) => b.ultima - a.ultima)
    .map(({ ultima, ...g }) => ({ ...g, ultima_solicitacao: new Date(ultima).toISOString() }));
}

/** Remove todos os pedidos daquele(s) título(s) — usado quando o drama já
 * foi trazido pro catálogo (ou quando o pedido era spam/duplicata de grafia). */
export async function excluirSolicitacao(chaves: string[]) {
  await exigirAdmin();
  if (chaves.length === 0) return;
  await pool.query(
    `DELETE FROM "SOLICITACOES_DRAMA" WHERE ${CHAVE_TITULO} = ANY($1::text[])`,
    [chaves]
  );
  revalidatePath("/admin/solicitacoes");
}

/** Avisa por Telegram todo mundo que pediu aquele(s) título(s) (já trazido
 * pro catálogo) e remove os pedidos da lista. Aceita várias chaves (grafias
 * diferentes do mesmo drama): cada cliente recebe UM aviso só, mesmo que
 * tenha pedido mais de uma das grafias — mesmo bot do Mini App legado,
 * chamando a API HTTP do Telegram direto (esse app não roda o bot).
 *
 * O botão do aviso abre direto o filme escolhido (`?start=`), igual o /start
 * do bot já faz pros links de divulgação manuais.
 *
 * Erros esperados voltam em `erro`: em produção o Next esconde a mensagem de
 * exceções lançadas por Server Actions. */
export async function avisarSolicitacao(
  chaves: string[],
  cdConteudo: string
): Promise<{ erro?: string; enviados?: number; falhas?: number }> {
  await exigirAdmin();
  if (chaves.length === 0) return { erro: "Nenhum pedido selecionado." };
  const botToken = process.env.BOT_TOKEN;
  if (!botToken) {
    return { erro: "Falta a variável BOT_TOKEN nas Variables do serviço do site no Railway." };
  }

  const { rows: filmes } = await pool.query<{ nm_titulo: string }>(
    `SELECT nm_titulo FROM "CONTEUDOS" WHERE cd_conteudo = $1`,
    [cdConteudo]
  );
  const titulo = filmes[0]?.nm_titulo;
  if (!titulo) {
    return { erro: "Esse filme não está mais no catálogo. Atualize a página e escolha de novo." };
  }

  const { rows } = await pool.query<{ nr_id_telegram: number }>(
    `SELECT DISTINCT nr_id_telegram FROM "SOLICITACOES_DRAMA" WHERE ${CHAVE_TITULO} = ANY($1::text[])`,
    [chaves]
  );

  const botUsername = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;
  const texto = `🎬 Boas notícias! O drama que você pediu, "${titulo}", já está disponível no Melreels!\n\nAbra o app e aproveite 🍿`;

  const respostas = await Promise.all(
    rows.map(({ nr_id_telegram }) =>
      fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: nr_id_telegram,
          text: texto,
          ...(botUsername
            ? { reply_markup: { inline_keyboard: [[{ text: "🚀 Abrir Melreels", url: `https://t.me/${botUsername}?start=${cdConteudo}` }]] } }
            : {}),
        }),
      })
        .then(async (r) => ({
          ok: r.ok,
          motivo: r.ok ? "" : ((await r.json().catch(() => null))?.description ?? `HTTP ${r.status}`),
        }))
        // Cliente pode ter bloqueado o bot — não deve travar o aviso dos outros.
        .catch(() => ({ ok: false, motivo: "falha de conexão com o Telegram" }))
    )
  );

  // Se ninguém recebeu (token errado, Telegram fora), o pedido fica na lista.
  const enviados = respostas.filter((r) => r.ok).length;
  if (rows.length > 0 && enviados === 0) {
    return {
      erro: `Nenhum aviso foi entregue (Telegram: ${respostas[0].motivo}). O pedido continua na lista.`,
    };
  }

  await pool.query(`DELETE FROM "SOLICITACOES_DRAMA" WHERE ${CHAVE_TITULO} = ANY($1::text[])`, [chaves]);
  revalidatePath("/admin/solicitacoes");
  return { enviados, falhas: respostas.length - enviados };
}
