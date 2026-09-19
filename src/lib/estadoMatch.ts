// Compara nomes sem acento/maiúscula e só como PALAVRA inteira. Antes era
// "contém": "Mato Grosso" casava com "Mato Grosso do Sul" (MT recebia o
// preço de MS), e a sigla era testada sem diferenciar maiúsculas — "SE"
// casava com a palavra "se", "TO" com "to" etc.
export const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function mencionaNome(cell: string, nome: string): boolean {
  const c = semAcento(cell);
  const n = semAcento(nome);
  const re = new RegExp(`(^|[^a-z])${escaparRegex(n)}(?![a-z])`);
  if (!re.test(c)) return false;
  // "Mato Grosso" não pode ser o começo de "Mato Grosso do Sul".
  if (n === 'mato grosso' && /mato grosso do sul/.test(c) && !/mato grosso(?! do sul)/.test(c)) return false;
  return true;
}
export function mencionaUf(cell: string, uf: string): boolean {
  return new RegExp(`(^|[^A-Za-z])${uf}(?![A-Za-z])`).test(cell);
}

