// Formatação de preço na tela — corrige três defeitos que aparecem
// juntos na tabela de cotações e minam a confiança em qualquer número
// que o app mostre. Todos conferidos em produção (21/09/2026):
//
// 1) SÍMBOLO DE MOEDA ERRADO. A célula era escrita como
//    `R$ {price.toFixed(2)} {unit}`, com "R$" fixo no código. As
//    cotações do comparativo internacional (Scot "Boi no Mundo") são em
//    DÓLAR, e apareciam como "R$ 67.93 US$/@" — um produtor lendo
//    rápido vê "R$ 67,93 a arroba" e conclui que o boi desabou de
//    R$ 350 pra R$ 68. É o pior tipo de erro possível numa tela de
//    preço: não parece um defeito, parece um mercado.
//
// 2) SEPARADOR DECIMAL AMERICANO. `.toFixed(2)` devolve "1497.50", com
//    ponto. Em português o ponto é separador de MILHAR, então
//    "R$ 1497.50" se lê como um número diferente do que é. Um app que
//    escreve preço em formato americano não passa confiança nenhuma
//    pra quem vai usar aquilo pra negociar.
//
// 3) MOEDA DUPLICADA. Várias fontes já trazem a moeda dentro da
//    unidade ("R$/@ (15kg)"), e o "R$" fixo do código era somado a
//    isso: "R$ 352.90 R$/@ (15kg)".
//
// Uma única função resolve os três, e passa a ser o caminho por onde
// todo preço numérico é escrito na tela.

export type Moeda = 'BRL' | 'USD';

const SIMBOLO: Record<Moeda, string> = { BRL: 'R$', USD: 'US$' };

/**
 * Moeda declarada no texto da unidade, quando há uma. null = a unidade
 * não diz nada sobre moeda ("Saca 60kg", "@").
 */
function moedaDaUnidade(unidade?: string | null): Moeda | null {
  const u = String(unidade || '');
  if (/us\$|usd/i.test(u)) return 'USD';
  if (/r\$|brl/i.test(u)) return 'BRL';
  return null;
}

function moedaDoCampo(currency?: string | null): Moeda | null {
  const c = String(currency || '').trim().toUpperCase();
  if (c === 'USD') return 'USD';
  if (c === 'BRL') return 'BRL';
  return null; // comparação tolerante: "usd" minúsculo não pode virar BRL em silêncio
}

/**
 * Descobre em que moeda o valor está. A unidade que a fonte publica tem
 * prioridade sobre o campo `currency`: se a fonte escreveu "US$/@", o
 * número é em dólar mesmo que algum normalizador tenha deixado
 * `currency` como BRL — na dúvida, vale o que a fonte disse.
 */
export function moedaExibida(unidade?: string | null, currency?: string | null): Moeda {
  return moedaDaUnidade(unidade) || moedaDoCampo(currency) || 'BRL';
}

/**
 * Unidade e campo `currency` discordando (ex: currency "USD" com
 * unidade "R$/@") é defeito de dado, não algo pra adivinhar. Quando
 * acontece, a tela não afirma moeda nenhuma: escreve o número sem
 * símbolo e mantém a unidade exatamente como a fonte publicou, pra que
 * quem lê veja os dois sinais e possa conferir — em vez de receber uma
 * moeda escolhida por desempate silencioso, que é justamente como um
 * preço em dólar acabou exibido como real.
 */
export function moedasConflitam(unidade?: string | null, currency?: string | null): boolean {
  const daUnidade = moedaDaUnidade(unidade);
  const doCampo = moedaDoCampo(currency);
  return !!daUnidade && !!doCampo && daUnidade !== doCampo;
}

/**
 * Remove do texto da unidade a moeda que já vai no símbolo, pra não
 * sair "R$ 352,90 R$/@". Mantém o resto ("/@", "(15kg)", "Saca 60kg").
 *
 * Algumas fontes não publicam uma unidade limpa: o que chega aqui é o
 * CABEÇALHO da coluna, como "Preço (R$/@)" ou "Fechamento (R$/@)".
 * Tirar só o "R$" do meio deixava parêntese órfão na tela
 * ("Preço (/@)"), então quando a moeda aparece dentro de parênteses é
 * esse trecho que vira a unidade — "Fechamento (R$/@)" vira "/@".
 */
export function unidadeSemMoeda(unidade?: string | null): string {
  let u = String(unidade || '').trim();
  const entreParenteses = u.match(/\(([^)]*(?:r\$|us\$)[^)]*)\)/i);
  if (entreParenteses) u = entreParenteses[1];
  return u
    .replace(/\b(?:r\$|us\$|usd|brl)\s*/gi, '')
    .replace(/\(\s*\)/g, '')   // parêntese que ficou vazio
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Preço formatado em português, com o símbolo da moeda CERTA.
 * Ex.: formatarPreco(1497.5) → "R$ 1.497,50"
 *      formatarPreco(67.93, 'USD') → "US$ 67,93"
 * Devolve null quando não há valor — quem chama decide o que escrever
 * no lugar (nunca "0,00", que se lê como preço de verdade).
 */
export function formatarPreco(
  valor: number | null | undefined,
  moeda: Moeda = 'BRL',
  casas = 2,
): string | null {
  if (valor == null || !isFinite(valor)) return null;
  const numero = valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  return `${SIMBOLO[moeda]} ${numero}`;
}

/**
 * Preço + unidade prontos pra uma célula de tabela, sem moeda repetida
 * e sem risco de trocar dólar por real.
 * Ex.: { valor: 67.93, unidade: 'US$/@ (15kg)' } → "US$ 67,93 /@ (15kg)"
 */
export function precoComUnidade(
  valor: number | null | undefined,
  unidade?: string | null,
  currency?: string | null,
  casas = 2,
): { preco: string | null; unidade: string; moeda: Moeda; conflito: boolean } {
  const moeda = moedaExibida(unidade, currency);
  const conflito = moedasConflitam(unidade, currency);
  if (conflito) {
    // Nem "R$" nem "US$": só o número e a unidade crua da fonte.
    const numero = valor == null || !isFinite(valor)
      ? null
      : valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
    return { preco: numero, unidade: String(unidade || '').trim(), moeda, conflito };
  }
  return { preco: formatarPreco(valor, moeda, casas), unidade: unidadeSemMoeda(unidade), moeda, conflito };
}

/**
 * Para preço que a fonte já entregou como TEXTO em formato brasileiro
 * ("1.497,50") — só acrescenta o símbolo, sem reformatar o número, pra
 * não correr o risco de reinterpretar a pontuação da fonte.
 */
export function precoTextoComMoeda(texto: string | null | undefined, moeda: Moeda = 'BRL'): string | null {
  const t = String(texto ?? '').trim();
  if (!t) return null;
  if (/^(r\$|us\$)/i.test(t)) return t;  // a fonte já mandou com símbolo
  return `${SIMBOLO[moeda]} ${t}`;
}

/**
 * Lê um valor digitado no formato brasileiro: "1.500" = 1500,
 * "1.500,50" = 1500.5, "342,5" = 342.5. `Number("1.500")` daria 1,5, e
 * `Number("1.500,00")`, NaN. Devolve NaN quando não dá para ler.
 */
export function parseValorBR(texto: string): number {
  const s = String(texto ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) {
    if (!/^\d{1,3}(\.\d{3})*,\d+$|^\d+,\d+$/.test(s)) return NaN;
    return Number(s.replace(/\./g, '').replace(',', '.'));
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''));
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  return NaN;
}
