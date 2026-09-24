/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Prepara os dados da fazenda que vão para a IA do Consultor Rural.
// - Nunca envia arquivos: texto longo (foto/PDF em base64, anotações
//   enormes) é retirado.
// - O servidor recusa mais de 60.000 caracteres; se passar do limite,
//   cada lista é encurtada até caber, e isso é informado ao produtor.

export const LIMITE_CONTEXTO_IA = 58000; // margem abaixo dos 60.000 do servidor
const MAX_TEXTO = 400;
// Campos que só levam arquivo ou dado pessoal e não ajudam a responder.
const CAMPOS_FORA = new Set(['fileUrl', 'photoUrl', 'imageUrl', 'foto', 'fotoUrl', 'mapaUrl', 'farmMapUrl', 'base64', 'image', 'attachments']);

function limpar(v: unknown): unknown {
  if (typeof v === 'string') return v.length > MAX_TEXTO ? undefined : v;
  if (Array.isArray(v)) return v.map(limpar).filter(x => x !== undefined);
  if (v && typeof v === 'object') {
    const saida: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (CAMPOS_FORA.has(k)) continue;
      const l = limpar(x);
      if (l !== undefined) saida[k] = l;
    }
    return saida;
  }
  return v;
}

export interface ContextoIA {
  contexto: Record<string, unknown>;
  // true = alguma lista foi encurtada para caber no limite
  cortado: boolean;
}

export function prepararContextoIA(dados: Record<string, unknown>, limite = LIMITE_CONTEXTO_IA): ContextoIA | null {
  const limpo = limpar(dados) as Record<string, unknown>;
  if (JSON.stringify(limpo).length <= limite) return { contexto: limpo, cortado: false };
  // Mantém os ÚLTIMOS itens de cada lista (os cadastros mais novos
  // costumam ficar no fim), diminuindo até caber.
  for (const n of [200, 100, 50, 20, 10, 5]) {
    const curto: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(limpo)) curto[k] = Array.isArray(v) ? v.slice(-n) : v;
    if (JSON.stringify(curto).length <= limite) return { contexto: curto, cortado: true };
  }
  return null; // nem assim cabe: a IA não é chamada
}
