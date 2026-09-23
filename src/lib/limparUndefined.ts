/**
 * Remove valores `undefined` de um registro antes de gravar no Firestore,
 * INCLUSIVE dentro de objetos e listas aninhados. O Firestore recusa a
 * gravação inteira se achar `undefined` em qualquer nível — a venda de
 * lote Próprio/Aluguel falhava por saleDetails.partnershipFarmShare.
 * Só entra em objetos "simples" (não mexe em Date, Timestamp etc.).
 */
export function limparUndefined<T>(v: T): T {
  if (Array.isArray(v)) return v.filter(x => x !== undefined).map(limparUndefined) as unknown as T;
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const k in v as Record<string, unknown>) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = limparUndefined(x);
    }
    return out as T;
  }
  return v;
}
