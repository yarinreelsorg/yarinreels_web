"use client";

import { useState, useTransition } from "react";
import { motion } from "motion/react";
import { useToast } from "@/components/admin/ToastProvider";
import Reveal from "@/components/motion/Reveal";
import {
  avisarSolicitacao,
  excluirSolicitacao,
  type FilmeCatalogo,
  type SolicitacaoAgrupada,
} from "./actions";
import EscolherFilmeModal from "./EscolherFilmeModal";

function formatarData(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mensagemEnvio({ enviados = 0, falhas = 0 }: { enviados?: number; falhas?: number }) {
  const base = `${enviados} cliente(s) avisado(s).`;
  return falhas > 0 ? `${base} ${falhas} não receberam (podem ter bloqueado o bot).` : base;
}

export default function SolicitacoesAdminClient({
  solicitacoesIniciais,
  catalogo,
}: {
  solicitacoesIniciais: SolicitacaoAgrupada[];
  catalogo: FilmeCatalogo[];
}) {
  const toast = useToast();
  const [isPending, startTransition] = useTransition();
  const [solicitacoes, setSolicitacoes] = useState(solicitacoesIniciais);
  const [busca, setBusca] = useState("");
  const [selecionadas, setSelecionadas] = useState<string[]>([]);

  const alternarSelecao = (chave: string) =>
    setSelecionadas((atual) =>
      atual.includes(chave) ? atual.filter((c) => c !== chave) : [...atual, chave]
    );

  const [soNoCatalogo, setSoNoCatalogo] = useState(false);
  // Pedidos aguardando o admin escolher o filme na busca do catálogo.
  const [escolhendo, setEscolhendo] = useState<SolicitacaoAgrupada[] | null>(null);

  // Várias grafias viram um aviso só: quem pediu mais de uma recebe uma única
  // mensagem (o dedupe é feito no servidor).
  const enviarAviso = (pedidos: SolicitacaoAgrupada[], filme: FilmeCatalogo) => {
    const total = pedidos.reduce((soma, s) => soma + s.total, 0);
    if (
      !window.confirm(
        `Avisar por Telegram (${total} pedido(s)) que "${filme.nm_titulo}" já está disponível? Isso remove da lista.`
      )
    )
      return;

    const removidas = pedidos.map((s) => s.chave);
    startTransition(async () => {
      try {
        const resultado = await avisarSolicitacao(
          pedidos.flatMap((s) => s.chaves),
          filme.cd_conteudo
        );
        if (resultado.erro) {
          toast.erro(resultado.erro);
          return;
        }
        setSolicitacoes((atual) => atual.filter((s) => !removidas.includes(s.chave)));
        setSelecionadas((atual) => atual.filter((c) => !removidas.includes(c)));
        setEscolhendo(null);
        toast.sucesso(mensagemEnvio(resultado));
      } catch (err) {
        toast.erro(err instanceof Error ? err.message : "Erro ao avisar os clientes.");
      }
    });
  };

  const aoAvisarSelecionadas = () => {
    const escolhidas = solicitacoes.filter((s) => selecionadas.includes(s.chave));
    if (escolhidas.length > 0) setEscolhendo(escolhidas);
  };

  const aoExcluir = (s: SolicitacaoAgrupada) => {
    if (
      !window.confirm(
        `Remover todos os pedidos de "${s.ds_titulo}"? Use isso depois de trazer o título pro catálogo.`
      )
    )
      return;

    startTransition(async () => {
      try {
        await excluirSolicitacao(s.chaves);
        setSolicitacoes(solicitacoes.filter((item) => item.chave !== s.chave));
        toast.sucesso("Pedido removido da lista.");
      } catch {
        toast.erro("Erro ao remover o pedido.");
      }
    });
  };

  const aoAvisar = (s: SolicitacaoAgrupada) => {
    if (s.filme) enviarAviso([s], s.filme);
    else setEscolhendo([s]);
  };

  const totalNoCatalogo = solicitacoes.filter((s) => s.filme).length;
  const filtradas = solicitacoes.filter(
    (s) =>
      (!soNoCatalogo || s.filme) && s.ds_titulo.toLowerCase().includes(busca.toLowerCase())
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-black text-white flex items-center gap-3">
          📩 Solicitações de Drama
        </h1>
        <p className="text-sm text-[#A78BFA] mt-1">
          Títulos pedidos pelos clientes no Mini App. Pedidos com o mesmo nome ficam agrupados,
          e os mais recentes aparecem primeiro.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <input
          type="text"
          placeholder="Buscar título..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="w-full max-w-md bg-[#0D0A1A] border border-[rgba(139,92,246,0.3)] focus:border-[#9D4EDD] focus:outline-none rounded-[6px] py-2 px-4 text-white text-sm"
        />
        <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#A78BFA]">
          <input
            type="checkbox"
            checked={soNoCatalogo}
            onChange={(e) => {
              setSoNoCatalogo(e.target.checked);
              setSelecionadas([]);
            }}
            className="h-4 w-4 cursor-pointer accent-[#9D4EDD]"
          />
          Só os que já estão no catálogo ({totalNoCatalogo})
        </label>
      </div>

      {selecionadas.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
          <span className="text-sm font-semibold text-emerald-300">
            {selecionadas.length} selecionado(s)
          </span>
          <button
            type="button"
            disabled={isPending}
            onClick={aoAvisarSelecionadas}
            className="rounded border border-emerald-500/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50"
          >
            📢 Avisar selecionados (1 aviso por cliente)
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => setSelecionadas([])}
            className="text-xs font-semibold text-[#A78BFA] hover:text-white cursor-pointer disabled:opacity-50"
          >
            Limpar seleção
          </button>
        </div>
      )}

      <Reveal>
        {filtradas.length === 0 ? (
          <div className="rounded-lg border border-[rgba(139,92,246,0.15)] bg-[#0D0A1A] p-12 text-center">
            <span className="text-4xl">📩</span>
            <h3 className="mt-3 text-lg font-bold text-white">Nenhuma solicitação encontrada</h3>
            <p className="mt-1 text-xs text-[#A78BFA]">
              Assim que clientes pedirem títulos pelo Mini App, eles aparecem aqui.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-[rgba(139,92,246,0.15)] bg-[#0D0A1A] overflow-hidden shadow-lg">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[rgba(139,92,246,0.15)] bg-[#050208]/50 text-xs font-semibold text-[#A78BFA] uppercase tracking-wider">
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os títulos filtrados"
                        checked={
                          filtradas.length > 0 &&
                          filtradas.every((s) => selecionadas.includes(s.chave))
                        }
                        onChange={(e) =>
                          setSelecionadas(e.target.checked ? filtradas.map((s) => s.chave) : [])
                        }
                        className="cursor-pointer accent-[#9D4EDD]"
                      />
                    </th>
                    <th className="px-6 py-3">Título</th>
                    <th className="px-6 py-3">Pedidos</th>
                    <th className="px-6 py-3">Último pedido</th>
                    <th className="px-6 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <motion.tbody
                  initial="hidden"
                  animate="show"
                  variants={{ show: { transition: { staggerChildren: 0.03 } } }}
                  className="divide-y divide-[rgba(139,92,246,0.15)] text-sm text-white"
                >
                  {filtradas.map((s) => (
                    <motion.tr
                      key={s.chave}
                      variants={{
                        hidden: { opacity: 0, y: 12 },
                        show: { opacity: 1, y: 0 },
                      }}
                      className="hover:bg-[rgba(139,92,246,0.05)] transition-colors"
                    >
                      <td className="px-4 py-4">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${s.ds_titulo}`}
                          checked={selecionadas.includes(s.chave)}
                          onChange={() => alternarSelecao(s.chave)}
                          className="cursor-pointer accent-[#9D4EDD]"
                        />
                      </td>
                      <td className="px-6 py-4">
                        <span className="font-semibold">{s.ds_titulo}</span>
                        {s.filme && (
                          <span className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                              ✓ No catálogo: {s.filme.nm_titulo}
                            </span>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => setEscolhendo([s])}
                              className="cursor-pointer text-[11px] font-semibold text-[#A78BFA] underline hover:text-white disabled:opacity-50"
                            >
                              é outro filme
                            </button>
                          </span>
                        )}
                        {s.variacoes.length > 0 && (
                          <span className="mt-0.5 block text-[11px] text-[#A78BFA]/70">
                            Também pedido como: {s.variacoes.join(" · ")}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-4">
                        <span className="bg-[#7B2FBE]/20 border border-[#7B2FBE]/40 px-2.5 py-1 rounded-full text-xs font-bold text-[#A78BFA]">
                          {s.total}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs text-[#A78BFA]">{formatarData(s.ultima_solicitacao)}</td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => aoAvisar(s)}
                            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-400 hover:bg-emerald-500/20 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            📢 Avisar
                          </button>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => aoExcluir(s)}
                            className="rounded border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-bold text-red-400 hover:bg-red-500/20 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            🗑️ Remover
                          </button>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </motion.tbody>
              </table>
            </div>
          </div>
        )}
      </Reveal>

      {escolhendo && (
        <EscolherFilmeModal
          pedido={escolhendo.map((s) => s.ds_titulo).join(" · ")}
          catalogo={catalogo}
          desabilitado={isPending}
          onEscolher={(filme) => enviarAviso(escolhendo, filme)}
          onFechar={() => setEscolhendo(null)}
        />
      )}
    </div>
  );
}
