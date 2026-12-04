/** Forma comparável do título: sem acento, sem pontuação, minúsculo. */
export function normalizarTitulo(titulo: string) {
  return titulo
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
