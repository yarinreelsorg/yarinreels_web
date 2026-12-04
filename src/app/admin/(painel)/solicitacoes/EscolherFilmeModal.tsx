"use client";

import { useState } from "react";
import type { FilmeCatalogo } from "./actions";
import { normalizarTitulo } from "./normalizar";

const MAXIMO_RESULTADOS = 30;

function buscarFilmes(catalogo: FilmeCatalogo[], busca: string, pedido: string) {
  const termos = normalizarTitulo(busca).split(" ").filter(Boolean);
  if (termos.length > 0) {
    return catalogo.filter((f) => {
      const nome = normalizarTitulo(f.nm_titulo);
      return termos.every((t) => nome.includes(t));
    });
  }

  // Sem busca digitada: sugere os que dividem 2+ palavras com o pedido.
  const palavras = normalizarTitulo(pedido)
    .split(" ")
    .filter((p) => p.length > 3);
  return catalogo
    .map((f) => {
      const nome = new Set(normalizarTitulo(f.nm_titulo).split(" "));
      return { filme: f, pontos: palavras.filter((p) => nome.has(p)).length };
    })
    .filter((r) => r.pontos >= 2)
    .sort((a, b) => b.pontos - a.pontos)
    .map((r) => r.filme);
}

export default function EscolherFilmeModal({
  pedido,
  catalogo,
  desabilitado,
  onEscolher,
  onFechar,
}: {
  pedido: string;
  catalogo: FilmeCatalogo[];
  desabilitado: boolean;
  onEscolher: (filme: FilmeCatalogo) => void;
  onFechar: () => void;
}) {
  const [busca, setBusca] = useState("");
  const resultados = buscarFilmes(catalogo, busca, pedido).slice(0, MAXIMO_RESULTADOS);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onFechar}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-escolher-filme"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onFechar()}
        className="flex max-h-[80vh] w-full max-w-lg flex-col gap-4 rounded-lg border border-[rgba(139,92,246,0.3)] bg-[#0D0A1A] p-5 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="titulo-escolher-filme" className="text-lg font-black text-white">
              Qual filme do catálogo é esse?
            </h2>
            <p className="mt-1 text-xs text-[#A78BFA]">Pedido: {pedido}</p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="cursor-pointer text-[#A78BFA] hover:text-white"
          >
            ✕
          </button>
        </div>

        <input
          type="text"
          autoFocus
          placeholder="Buscar no catálogo..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          className="w-full rounded-[6px] border border-[rgba(139,92,246,0.3)] bg-[#050208] px-4 py-2 text-sm text-white focus:border-[#9D4EDD] focus:outline-none"
        />

        {resultados.length === 0 ? (
          <p className="py-6 text-center text-xs text-[#A78BFA]">
            {busca.trim()
              ? "Nenhum filme com esse nome. Se ainda não foi cadastrado, cadastre no Catálogo primeiro."
              : "Nenhuma sugestão parecida. Digite parte do nome para buscar."}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-[rgba(139,92,246,0.15)] overflow-y-auto">
            {resultados.map((f) => (
              <li key={f.cd_conteudo}>
                <button
                  type="button"
                  disabled={desabilitado}
                  onClick={() => onEscolher(f)}
                  className="w-full cursor-pointer px-2 py-2.5 text-left text-sm font-semibold text-white hover:bg-[rgba(139,92,246,0.15)] disabled:opacity-50"
                >
                  {f.nm_titulo}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
