/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Faixas de referência pra detectar preço fora do esperado antes de
// mostrar — não são calculadas de um histórico (o app ainda não guarda
// isso), são limites amplos baseados no comportamento real de mercado
// dos últimos anos, com bastante margem pra não acusar falso positivo
// numa alta/baixa forte real. O objetivo é só pegar erro grosseiro de
// leitura da fonte (ex: vírgula decimal lida errada), não julgar se um
// preço é "bom" ou "ruim" — revisar periodicamente conforme o mercado
// muda de patamar. Compartilhado entre a tela de Cotações e o
// Consultor Rural IA, pra manter a mesma regra nos dois lugares.
export const PRICE_SANITY_RANGES: Record<string, [number, number]> = {
  boi_gordo: [200, 500],
  vaca: [180, 450],
  novilho: [180, 450],
  novilha: [180, 450],
  soja: [80, 220],
  milho: [30, 110],
  cafe_arabica: [800, 3000],
  cafe_conilon: [500, 2200],
  // Algodão aparece em duas unidades: R$/@ (~R$ 120-160) e centavos de
  // R$/libra-peso no indicador CEPEA (~R$ 350-500 em 2026). A faixa antiga
  // (80-250) marcava o indicador CEPEA como "fora do normal" sempre.
  algodao: [60, 700],
  trigo: [40, 130],
  arroz: [50, 150],
  feijao: [120, 550],
  acucar: [60, 180],
  suinos: [3, 15],
  frango: [3, 12],
  leite: [1, 5],
  sorgo: [25, 90],
  // Cacau despencou em 2025-26: BA ~R$ 257/@ em set/2026. A faixa antiga
  // (mín. 500) marcava o preço real como erro. Obs.: ES cota em saca e PA
  // em kg — esses continuam fora da faixa porque a unidade é outra.
  cacau: [100, 2000],
};

// Extrai o primeiro número plausível de uma célula/texto de preço
// (aceita "345,50", "R$ 345,50", "4700,00", "4.700,00" etc).
export function extractNumber(cell: string): number | null {
  // Prefere um número no formato brasileiro com vírgula decimal ("1.234,56"
  // ou "345,50"). Antes pegava sempre o PRIMEIRO número da célula — numa
  // célula como "Saca 60kg: 161,89" o valor lido era 60.
  const brasileiro = cell.match(/\d{1,3}(?:\.\d{3})+,\d+|\d+,\d+/);
  const match = brasileiro || cell.match(/[\d]+(?:[.,]\d+)*/);
  if (!match) return null;
  let raw = match[0];
  if (raw.includes(',')) {
    raw = raw.replace(/\./g, '').replace(',', '.');
  } else {
    const dotCount = (raw.match(/\./g) || []).length;
    if (dotCount > 1 || !/\.\d{2}$/.test(raw)) {
      raw = raw.replace(/\./g, '');
    }
  }
  const num = Number(raw);
  return isNaN(num) ? null : num;
}

// Tabelas em unidade diferente da usual do produto (ex: trigo em
// R$/tonelada, algodão em centavos/libra, preço por kg de algo cotado em
// saca) não devem ser julgadas pela faixa — seria "anomalia" falsa.
const UNIDADE_ALTERNATIVA = /tonelada|\bR\$\s*\/\s*t\b|\/ton\b|libra|centavos|\/\s*kg\b|por kg/i;

export function isPriceAnomalous(produto: string, priceStr: string | undefined | null, contextoUnidade?: string): boolean {
  const range = PRICE_SANITY_RANGES[produto];
  if (!range || !priceStr) return false;
  if (contextoUnidade && UNIDADE_ALTERNATIVA.test(contextoUnidade) && !['suinos', 'frango', 'leite'].includes(produto)) return false;
  const value = extractNumber(priceStr);
  if (value === null) return false;
  return value < range[0] || value > range[1];
}

// Acha a célula de preço numa linha de tabela — prioriza formato
// "123,45" (preço de verdade), só cai pro critério largo (qualquer
// célula com dígito) se não achar nenhuma assim, e explicitamente
// ignora células que parecem mês/ano de contrato (ex: "Out/2026"),
// que têm dígito mas não são preço — bug real encontrado testando
// contra dado sintético de tabela de Futuro B3 antes de usar em
// produção (o rótulo do contrato estava sendo lido como se fosse o
// valor).
export function findPriceCell(row: string[] | undefined): string | undefined {
  if (!row) return undefined;
  const decimalPrice = row.find(c => /\d+,\d{2}\b/.test(c));
  if (decimalPrice) return decimalPrice;
  return row.find(c => /\d/.test(c) && !/^[a-zà-ú]+$/i.test(c) && !/^\d{1,2}\/\d{2,4}$/.test(c.trim()));
}
