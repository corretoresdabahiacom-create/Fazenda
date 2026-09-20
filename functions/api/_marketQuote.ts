// FASE 4 do motor de cotações: schema normalizado + camada de
// normalização. O Firestore é um banco NoSQL (não relacional), então
// "banco normalizado" aqui significa: um formato de dado único e
// consistente que qualquer fonte precisa virar antes de ser exibida ou
// (futuramente) guardada — em vez de cada tela ter que saber o formato
// específico de cada uma das 10 fontes diferentes.
//
// IMPORTANTE — o que este arquivo NÃO faz: não persiste nada no
// Firestore ainda. Persistir histórico de cada consulta traria custo de
// escrita real (cada requisição de usuário viraria uma escrita), e essa
// é uma decisão de produto (quanto vale guardar histórico vs. custo)
// que precisa ser conversada antes de implementar — não é algo pra
// decidir sozinho. O que existe aqui é a normalização em si, usada pelo
// endpoint /api/quotes (Fase 4/5) na hora de responder.

export type PriceType = 'a_vista' | 'a_prazo' | 'futuro' | 'indicador' | 'desconhecido';
export type SourceKind = 'oficial' | 'mercado' | 'internacional';

// Regra da seção 16 do documento original: preço 0 ou negativo nunca
// deve ser tratado como um dado disponível — geralmente significa erro
// de leitura ou campo vazio disfarçado de número. Centralizado aqui e
// usado em TODOS os normalizadores, coberto por teste automatizado.
//
// Faixas de sanidade por produto — bug real encontrado em produção:
// sem isso, um valor claramente errado de leitura (ex: 18.211.009,00 ou
// 0,60 pra Boi Gordo, que deveria estar entre 150 e 600) passava como
// "válido" e aparecia como se fosse uma fonte divergente de verdade,
// gerando alertas de "divergência entre fontes" com a mesma fonte
// comparada contra ela mesma. Mesma ideia de src/lib/priceSanity.ts,
// duplicada aqui de propósito (não importada) porque functions/ e src/
// podem ter resolução de caminho diferente na build da Cloudflare
// Function — mais seguro manter uma cópia pequena e local.
//
// IMPORTANTE: estas faixas foram pensadas pra preço em REAL (BRL). Ver
// FAIXAS_SANIDADE_USD logo abaixo pra quem vem em dólar.
const FAIXAS_SANIDADE: Record<string, [number, number]> = {
  boi_gordo: [150, 600], vaca: [130, 550], novilho: [130, 550], novilha: [130, 550],
  soja: [60, 250], milho: [20, 130], cafe: [400, 3500], cafe_arabica: [400, 3500], cafe_conilon: [300, 2500],
  // algodão: R$/@ (~140) ou centavos de R$/libra-peso no CEPEA (~430 em set/2026)
  algodao: [60, 700], trigo: [30, 150], arroz: [40, 170], feijao: [100, 600], acucar: [50, 200],
  suinos: [2, 18], frango: [2, 15], leite: [0.8, 6], sorgo: [20, 100],
};

// BUG CRÍTICO ENCONTRADO E CORRIGIDO: normalizeBoiMundo() (Scot
// Consultoria — comparativo internacional) devolve preço em US$/@, mas
// isValidPrice() estava aplicando SEMPRE a faixa em R$ (150-600) — que
// é ~5x maior que qualquer valor em dólar. Resultado real observado em
// produção: dos 8 países da tabela, só a China (159,79 US$/@, que por
// coincidência cai dentro de 150-600) passava; Brasil (67,93), Argentina
// (82,11), Uruguai (87,00), Paraguai (82,65), Austrália (99,16), Irlanda
// (110,64) e Estados Unidos (114,37) eram todos descartados em silêncio
// como "preço inválido" — o comparativo internacional virava um único
// país sem nenhum aviso do motivo.
//
// Faixa em dólar com a mesma folga generosa da faixa em real (a faixa
// BRL do boi gordo vai de 150 a 600 pra um valor real de ~350, quase 4x
// de margem pra cima e pra baixo) — aqui, 30 a 300 US$/@ cobre com folga
// os 8 países realmente observados (67,93 a 159,79) sem deixar de pegar
// erro grosseiro de leitura. "Boi no Mundo" só publica preço de boi
// gordo (não tem série própria de vaca/novilho/novilha), por isso os
// quatro aliases apontam pra mesma faixa — mesmo critério já usado na
// tabela em real acima.
const FAIXAS_SANIDADE_USD: Record<string, [number, number]> = {
  boi_gordo: [30, 300], vaca: [30, 300], novilho: [30, 300], novilha: [30, 300],
};

export function isValidPrice(price: unknown, produto?: string, currency: 'BRL' | 'USD' = 'BRL'): price is number {
  if (typeof price !== 'number' || isNaN(price) || !isFinite(price) || price <= 0) return false;
  const tabela = currency === 'USD' ? FAIXAS_SANIDADE_USD : FAIXAS_SANIDADE;
  const faixa = produto ? tabela[produto] : undefined;
  if (faixa && (price < faixa[0] || price > faixa[1])) return false;
  return true;
}

// BUG CRÍTICO ENCONTRADO E CORRIGIDO: os normalizadores de AIBA, IEA-SP
// e Incaper percorriam TODAS as linhas devolvidas pela fonte (que trazem
// vários produtos por chamada — ex: AIBA devolve Soja, Milho, Sorgo,
// Café, Feijão, Arroz etc. numa única resposta) e atribuíam o produto
// PEDIDO pelo usuário a CADA linha, sem checar se a linha realmente
// representava aquele produto. Resultado: pedir "milho" podia devolver
// o preço da Soja, do Café etc., todos rotulados como "Milho" — o que
// também explica alertas de "divergência entre fontes" comparando
// produtos totalmente diferentes como se fossem o mesmo. Essa função
// filtra a linha ANTES de virar um MarketQuote; se não achar o nome do
// produto no texto da linha, descarta (nunca assume).
//
// BUG CRÍTICO ENCONTRADO E CORRIGIDO (auditoria externa, item 3): o \b
// (limite de palavra) do JavaScript só reconhece [A-Za-z0-9_] como
// "caractere de palavra" — uma letra acentuada como "é" NÃO conta. Por
// isso /\bcaf[ée]\b/i NUNCA casava com "Café" (a grafia real usada por
// toda fonte), porque o \b logo depois do "é" cai entre dois caracteres
// "não-palavra" (o "é" e o espaço/fim de texto seguinte) e a asserção
// falha silenciosamente — sem erro, só zero resultado. Consequência
// real em produção: /api/quotes?product=cafe sempre devolvia 0
// cotações (totalEncontradas: 0), mesmo com /api/cotacoes?produto=cafe
// trazendo Arábica, Robusta e 7 praças físicas de verdade — porque só o
// primeiro endpoint filtra linha/tabela pelo nome do produto usando
// este alias.
//
// limitePalavra() resolve isso tratando também as letras acentuadas
// latinas (À-ÿ, que cobre á é í ó ú â ê ô ã õ ç e maiúsculas) como
// "caractere de palavra" nas bordas do casamento, via lookaround em vez
// de \b.
function limitePalavra(padraoInterno: string): RegExp {
  return new RegExp(`(?<![\\wÀ-ÿ])(?:${padraoInterno})(?![\\wÀ-ÿ])`, 'i');
}

const PRODUTO_ALIASES: Record<string, RegExp> = {
  boi_gordo: /boi gordo(?!\s*\(china\))|indicador do boi\b/i,
  vaca: /vaca gorda|indicador da vaca/i,
  novilho: /\bgarrote\b|\bnovilho\b/i,
  novilha: /\bnovilha\b/i,
  soja: /\bsoja\b/i,
  milho: /\bmilho\b/i,
  sorgo: /\bsorgo\b/i,
  algodao: /algod[ãa]o/i,
  cafe: limitePalavra('caf[ée]'),
  cafe_arabica: /caf[ée].*ar[áa]bic[ao]/i,
  cafe_conilon: /caf[ée].*(conilon|robusta)/i,
  arroz: /\barroz\b/i,
  feijao: /feij[ãa]o/i,
  amendoim: /amendoim/i,
  trigo: /\btrigo\b/i,
  suinos: /su[íi]no/i,
  frango: /frango/i,
  leite: /\bleite\b/i,
  laranja: /laranja/i,
};

function rowMatchesProduct(textoLinha: string, productId: string): boolean {
  const alias = PRODUTO_ALIASES[productId];
  // Se não temos um alias configurado pra esse produto, não bloqueia
  // (evita quebrar produtos novos que ainda não foram mapeados) — mas
  // todo produto usado nos normalizadores abaixo já está na lista.
  if (!alias) return true;
  return alias.test(textoLinha);
}

// Campos do documento de spec original que NÃO incluímos aqui, e por
// quê: preco_bruto/preco_liquido/funrural/senar (nenhuma fonte ativa
// hoje fornece essa quebra); confidence_score numérico preciso (não
// temos uma metodologia real de cálculo — em vez disso usamos
// isOfficial como sinal binário, mais honesto que inventar um número de
// 0-100); raw_response completo (armazenaria HTML/JSON bruto de cada
// fonte sem necessidade prática agora).
export interface MarketQuote {
  productId: string;          // chave interna (ex: "boi_gordo")
  productLabel: string;       // nome pra exibição (ex: "Boi Gordo")
  state: string | null;       // nome do estado, quando a fonte for regional/estadual
  stateCode: string | null;   // sigla (ex: "SP")
  region: string | null;      // região dentro do estado, quando existir (ex: "Oeste da Bahia")
  municipality: string | null;
  marketPlace: string | null; // praça específica citada pela fonte, se houver
  price: number | null;       // null = sem cotação disponível (nunca 0 por padrão ausente)
  currency: 'BRL' | 'USD';
  unit: string;               // unidade tal como a fonte informou (ex: "R$/@", "Saca 60kg")
  priceType: PriceType;
  date: string | null;        // data da cotação em si (quando a fonte informar)
  fetchedAt: string;          // quando o app buscou o dado (sempre presente)
  source: string;             // nome da fonte
  sourceUrl: string;          // URL de onde veio
  sourceKind: SourceKind;
  isOfficial: boolean;
  isEstimated: false;         // sempre false — o app nunca estima/preenche lacuna
  isAvailable: boolean;       // false quando price é null
}

// ---- Normalizadores: um por fonte, cada um sabendo ler o formato
// específico daquela API e devolver MarketQuote[] ----

// BUG CRÍTICO ENCONTRADO E CORRIGIDO (auditoria externa, item 4): os
// normalizadores de IEA-SP, Incaper e AIBA convertiam preço BR pra
// número fazendo só `.replace(',', '.')`, sem antes remover o PONTO de
// milhar. Isso funciona pra preço pequeno tipo "342,50" (vira "342.50",
// certo), mas quebra qualquer preço com milhar: "1.497,50" (café real
// da AIBA) virava "1.497.50" — dois pontos — e Number() disso é NaN,
// então isValidPrice rejeita e a cotação some em silêncio (nenhum
// erro, só o valor nunca aparece). Confirmado com dado real em
// produção: Café R$ 1.497,50/sc e Caroço de Algodão R$ 1.000,00/t da
// AIBA nunca chegavam ao usuário.
//
// parsePrecoBR() centraliza a conversão certa: SÓ remove os pontos
// (tratando como milhar) quando o texto também tem vírgula — se não
// tiver vírgula nenhuma, mantém o ponto como está (pode já ser
// decimal), pra não corromper um valor que por acaso venha nesse
// formato de outra fonte no futuro.
function parsePrecoBR(texto: unknown): number {
  let limpo = String(texto ?? '').replace(/[^\d,.-]/g, '');
  if (limpo.includes(',')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  }
  return Number(limpo);
}

// Acha a célula de preço numa linha — prioriza formato "123,45" (preço
// de verdade), e só cai pro critério largo (qualquer célula com dígito)
// se não achar nenhuma assim. Sem essa prioridade, rótulos de contrato
// como "Out/2026" (que tem dígito, mas não é preço) eram confundidos
// com o valor real — bug encontrado testando com dado sintético antes
// de usar em produção.
export function findPriceCell(row: string[]): string | undefined {
  const decimalPrice = row.find(c => /\d+,\d{2}\b/.test(c));
  if (decimalPrice) return decimalPrice;
  return row.find(c => /\d/.test(c) && !/^[a-zà-ú]+$/i.test(c) && !/^\d{1,2}\/\d{2,4}$/.test(c.trim()));
}

// Detecta se o texto da primeira célula de uma linha é literalmente um
// nome de estado ou sigla — usado pra preencher "state" corretamente
// (antes ficava sempre null, mesmo quando a linha já dizia "Bahia" ou
// "SP", o que impedia montar um seletor de localização de verdade a
// partir dessa fonte).
const ESTADOS_E_UF: Record<string, string> = {
  'acre': 'Acre', 'ac': 'Acre', 'alagoas': 'Alagoas', 'al': 'Alagoas',
  'amapá': 'Amapá', 'amapa': 'Amapá', 'ap': 'Amapá',
  'amazonas': 'Amazonas', 'am': 'Amazonas', 'bahia': 'Bahia', 'ba': 'Bahia',
  'ceará': 'Ceará', 'ceara': 'Ceará', 'ce': 'Ceará',
  'distrito federal': 'Distrito Federal', 'df': 'Distrito Federal',
  'espírito santo': 'Espírito Santo', 'espirito santo': 'Espírito Santo', 'es': 'Espírito Santo',
  'goiás': 'Goiás', 'goias': 'Goiás', 'go': 'Goiás',
  'maranhão': 'Maranhão', 'maranhao': 'Maranhão', 'ma': 'Maranhão',
  'mato grosso do sul': 'Mato Grosso do Sul', 'ms': 'Mato Grosso do Sul',
  'mato grosso': 'Mato Grosso', 'mt': 'Mato Grosso',
  'minas gerais': 'Minas Gerais', 'mg': 'Minas Gerais',
  'pará': 'Pará', 'para': 'Pará', 'pa': 'Pará', 'paraíba': 'Paraíba', 'paraiba': 'Paraíba', 'pb': 'Paraíba',
  'paraná': 'Paraná', 'parana': 'Paraná', 'pr': 'Paraná',
  'pernambuco': 'Pernambuco', 'pe': 'Pernambuco', 'piauí': 'Piauí', 'piaui': 'Piauí', 'pi': 'Piauí',
  'rio de janeiro': 'Rio de Janeiro', 'rj': 'Rio de Janeiro',
  'rio grande do norte': 'Rio Grande do Norte', 'rn': 'Rio Grande do Norte',
  'rio grande do sul': 'Rio Grande do Sul', 'rs': 'Rio Grande do Sul',
  'rondônia': 'Rondônia', 'rondonia': 'Rondônia', 'ro': 'Rondônia',
  'roraima': 'Roraima', 'rr': 'Roraima',
  'santa catarina': 'Santa Catarina', 'sc': 'Santa Catarina',
  'são paulo': 'São Paulo', 'sao paulo': 'São Paulo', 'sp': 'São Paulo',
  'sergipe': 'Sergipe', 'se': 'Sergipe', 'tocantins': 'Tocantins', 'to': 'Tocantins',
};

function detectarEstado(texto: string): string | null {
  const chave = texto.trim().toLowerCase();
  return ESTADOS_E_UF[chave] || null;
}

// Cabeçalhos de tabela relevantes por produto — usado pra filtrar
// TABELAS inteiras (não só linhas) do Notícias Agrícolas, que organiza
// a resposta em várias tabelas por chamada (indicador nacional, futuro
// B3, variante "a prazo" de SP, etc.). Sem isso, o normalizador
// misturava TODAS as tabelas (até de produtos diferentes, e variantes
// como "a prazo" que são um número diferente por natureza, não uma
// fonte "discordando") na mesma lista, causando alertas de divergência
// completamente falsos — bug real reportado em produção.
//
// "cafe" usa limitePalavra() (definida acima, junto de PRODUTO_ALIASES)
// em vez de \b direto — é a MESMA causa raiz do item 3: \bcaf[ée]\b
// nunca casava com "Café" (grafia real das fontes) por causa do limite
// de palavra do JS não reconhecer "é" como caractere de palavra. Aqui
// o efeito era ainda mais direto: TODAS as tabelas de café ficavam de
// fora do filtro, e normalizeNoticiasAgricolas('cafe') sempre devolvia
// lista vazia.
const TABELA_ALIASES: Record<string, RegExp> = {
  boi_gordo: /\bboi gordo\b|indicador do boi\b/i,
  vaca: /vaca gorda|indicador da vaca/i,
  novilho: /\bgarrote\b|\bnovilho\b/i,
  novilha: /\bnovilha\b/i,
  soja: /\bsoja\b/i,
  milho: /\bmilho\b/i,
  sorgo: /\bsorgo\b/i,
  algodao: /algod[ãa]o/i,
  cafe: limitePalavra('caf[ée]'),
  arroz: /\barroz\b/i,
  feijao: /feij[ãa]o/i,
  trigo: /\btrigo\b/i,
  suinos: /su[íi]no/i,
  frango: /frango/i,
  laranja: /laranja/i,
};

export function normalizeNoticiasAgricolas(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.tables?.length) return [];

  const aliasTabela = TABELA_ALIASES[productId];
  const tabelasRelevantes = aliasTabela ? data.tables.filter((t: any) => aliasTabela.test(t.heading || '')) : data.tables;

  // Dentre as tabelas "à vista" (não-futuro), variantes como "a prazo"
  // ou de uma praça só representam um número FUNDAMENTALMENTE diferente
  // do indicador nacional — não é a mesma coisa medida por duas fontes.
  // Pra evitar comparar isso como se fosse "divergência", só a tabela
  // com "indicador" no título (a referência oficial CEPEA/ESALQ) entra
  // como cotação "à vista" quando existir mais de uma candidata; as
  // demais tabelas à vista sem "indicador" só entram se NENHUMA tabela
  // com "indicador" foi encontrada (evita perder dado quando a fonte
  // não tiver a tabela principal disponível).
  const tabelasAtual = tabelasRelevantes.filter((t: any) => !/pregão|futuro|vencimento/i.test(t.heading || ''));
  const temIndicador = tabelasAtual.some((t: any) => /indicador/i.test(t.heading || ''));
  const tabelasAtualFiltradas = temIndicador
    ? tabelasAtual.filter((t: any) => /indicador/i.test(t.heading || ''))
    : tabelasAtual;
  const tabelasFuturo = tabelasRelevantes.filter((t: any) => /pregão|futuro|vencimento/i.test(t.heading || ''));

  const quotes: MarketQuote[] = [];
  for (const table of [...tabelasAtualFiltradas, ...tabelasFuturo]) {
    const isFuturo = /pregão|futuro|vencimento/i.test(table.heading || '');
    for (const row of (table.rows || []).slice(1)) {
      const priceCell = findPriceCell(row);
      // Usa parsePrecoBR() (mesmo motivo do item 4: essa linha já
      // tratava o ponto de milhar antes, mas só o PRIMEIRO — sem /g —
      // então um valor de 7 dígitos como "1.234.567,89" ainda quebraria.
      const price = priceCell ? parsePrecoBR(priceCell) : null;
      const localTexto = row[0] || '';
      const estadoDetectado = detectarEstado(localTexto);
      quotes.push({
        productId, productLabel,
        state: estadoDetectado, stateCode: null, region: null,
        // Se a célula era literalmente um nome de estado, não faz
        // sentido repetir o mesmo texto como "município" — só preenche
        // município/praça quando for de fato um local mais específico.
        municipality: estadoDetectado ? null : (localTexto || null),
        marketPlace: estadoDetectado ? null : (localTexto || null),
        price: isValidPrice(price, productId) ? price : null,
        currency: 'BRL',
        unit: (table.rows?.[0] || []).find((h: string) => /r\$|us\$/i.test(h)) || 'R$',
        priceType: isFuturo ? 'futuro' : 'indicador',
        date: data.fetchedAt || null,
        fetchedAt: data.fetchedAt || new Date().toISOString(),
        source: table.source || 'Notícias Agrícolas',
        sourceUrl: data.sourceUrl,
        sourceKind: 'mercado',
        isOfficial: false,
        isEstimated: false,
        isAvailable: isValidPrice(price, productId),
      });
    }
  }
  return quotes;
}

export function normalizeIeaSp(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.recebidosPelosProdutores) return [];
  return data.recebidosPelosProdutores
    .filter((row: any) => rowMatchesProduct(String(row.produto || ''), productId))
    .map((row: any) => {
    const price = parsePrecoBR(row.preco); // item 4: "1.546,58" não virava mais NaN
    return {
      productId, productLabel,
      state: 'São Paulo', stateCode: 'SP', region: null, municipality: null, marketPlace: null,
      price: isValidPrice(price, productId) ? price : null,
      currency: 'BRL', unit: row.unidade || '@',
      priceType: 'a_vista' as PriceType,
      date: null, fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'IEA-SP', sourceUrl: data.sourceUrl, sourceKind: 'oficial' as SourceKind,
      isOfficial: true, isEstimated: false, isAvailable: isValidPrice(price, productId),
    };
  });
}

export function normalizeIncaperEs(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.precos) return [];
  return data.precos
    .filter((row: any) => rowMatchesProduct(String(row.produto || ''), productId))
    .map((row: any) => {
    // parsePrecoBR já remove "R$", espaços e qualquer outro símbolo —
    // não precisa mais tirar "R$" manualmente antes (item 4).
    const price = parsePrecoBR(row.medio);
    return {
      productId, productLabel,
      state: 'Espírito Santo', stateCode: 'ES', region: null, municipality: null, marketPlace: row.produto || null,
      price: isValidPrice(price, productId) ? price : null,
      currency: 'BRL', unit: '@',
      priceType: 'a_vista' as PriceType,
      date: null, fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'Incaper', sourceUrl: data.sourceUrl, sourceKind: 'oficial' as SourceKind,
      isOfficial: true, isEstimated: false, isAvailable: isValidPrice(price, productId),
    };
  });
}

export function normalizeEpagriSc(data: any, productId: string, productLabel: string): MarketQuote[] {
  const quotes: MarketQuote[] = [];
  for (const key of ['boiGordo', 'vacaGorda'] as const) {
    const row = data?.[key];
    if (!row) continue;
    quotes.push({
      productId, productLabel,
      state: 'Santa Catarina', stateCode: 'SC', region: null, municipality: null, marketPlace: row.praca || null,
      price: isValidPrice(row.preco, productId) ? row.preco : null,
      currency: 'BRL', unit: '@',
      priceType: 'a_vista', date: row.data || null, fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'Epagri/Cepa', sourceUrl: data.sourceUrl, sourceKind: 'oficial',
      isOfficial: true, isEstimated: false, isAvailable: isValidPrice(row.preco, productId),
    });
  }
  return quotes;
}

export function normalizeAiba(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.rows) return [];
  return data.rows
    .filter((row: any) => rowMatchesProduct(String(row.produto || ''), productId))
    .map((row: any) => {
    // Item 4: valores reais da AIBA como "1.497,50" (Café) e "1.000,00"
    // (Caroço de Algodão) viravam NaN aqui e a cotação sumia — confirmado
    // em produção. parsePrecoBR corrige.
    const price = parsePrecoBR(row.preco);
    return {
      productId, productLabel,
      state: 'Bahia', stateCode: 'BA', region: 'Oeste da Bahia', municipality: null, marketPlace: null,
      price: isValidPrice(price, productId) ? price : null,
      currency: 'BRL', unit: row.unidade || 'Saca 60kg',
      priceType: 'a_vista' as PriceType,
      date: row.data || null, fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'AIBA', sourceUrl: data.sourceUrl, sourceKind: 'mercado' as SourceKind,
      isOfficial: false, isEstimated: false, isAvailable: isValidPrice(price, productId),
    };
  });
}

// BUG CRÍTICO ENCONTRADO E CORRIGIDO: esta função rotulava a cotação
// como marketPlace "Estados Unidos" e sourceKind "internacional" — mas
// a TradingEconomics (ver comentário no topo de tradingeconomics.ts)
// não publica preço de boi americano nenhum: ela espelha o MESMO
// indicador brasileiro B3/CEPEA (a página tem "Beef" só porque é como o
// site em inglês chama o contrato de Boi Gordo da B3), convertido pra
// R$/@. Ou seja, o valor aqui é sempre idêntico (ou quase) ao de
// Cepea/Esalq, só que buscado por um agregador diferente.
//
// Rotulado como "Estados Unidos" ao lado do comparativo internacional
// real (Scot "Boi no Mundo", que TEM China/Argentina/EUA/etc. de
// verdade), isso criava a falsa impressão de uma segunda fonte
// internacional independente confirmando o preço — quando na prática é
// o MESMO dado nacional contado duas vezes. Agora: sourceKind "mercado"
// (é dado nacional, como Notícias Agrícolas) e marketPlace null (não é
// uma praça/local — é o indicador nacional inteiro, sem localização
// própria). O nome da fonte ("TradingEconomics") e a URL continuam
// aparecendo normalmente pra quem quiser conferir a origem.
export function normalizeTradingEconomics(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!isValidPrice(data?.preco, productId)) return [];
  return [{
    productId, productLabel,
    state: null, stateCode: null, region: null, municipality: null, marketPlace: null,
    price: data.preco,
    currency: 'BRL', unit: data.unidade || 'R$/@',
    priceType: 'indicador',
    date: null, fetchedAt: data.fetchedAt || new Date().toISOString(),
    source: 'TradingEconomics', sourceUrl: data.sourceUrl, sourceKind: 'mercado',
    isOfficial: false, isEstimated: false, isAvailable: true,
  }];
}

// Scot Consultoria "Boi no Mundo" — comparativo internacional real
// (Brasil, Argentina, Uruguai, Paraguai, Austrália, Irlanda, EUA,
// China) em US$/@. Cada país vira um MarketQuote com moeda USD (a
// fonte já publica em dólar, não convertemos pra não introduzir erro
// de câmbio sem necessidade).
export function normalizeBoiMundo(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.paises?.length) return [];
  return data.paises.map((p: any): MarketQuote => {
    // Mesma correção do item 4 aplicada por consistência (nenhum valor
    // real observado aqui passou de milhar até agora, mas evita o
    // mesmo bug se um país aparecer com preço maior no futuro).
    const price = parsePrecoBR(p.atual);
    return {
      productId, productLabel,
      state: null, stateCode: null, region: null, municipality: null, marketPlace: p.pais,
      // Preço vem em US$/@ — precisa validar contra a faixa em dólar
      // (FAIXAS_SANIDADE_USD), não a faixa em real. Antes usava a faixa
      // padrão em BRL (150-600), que descartava 7 dos 8 países da tabela.
      price: isValidPrice(price, productId, 'USD') ? price : null,
      currency: 'USD', unit: data.unidade || 'US$/@',
      priceType: 'indicador',
      date: null, fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'Scot Consultoria (Boi no Mundo)', sourceUrl: data.sourceUrl, sourceKind: 'internacional',
      isOfficial: false, isEstimated: false, isAvailable: isValidPrice(price, productId, 'USD'),
    };
  });
}

// ---- Unidade canônica ----
// As fontes escrevem a unidade de jeitos diferentes ("R$/@", "@",
// "Saca 60kg", "sc 60 kg", "R$/kg", "US$/@"...). Para não misturar numa
// mesma série preços em arroba com preços em saca ou em kg (o que
// aparecia no gráfico como quedas/saltos falsos de dezenas de vezes),
// toda série de histórico passa a guardar esta chave canônica e só junta
// pontos com a mesma chave. "?" = unidade não identificada.
export function unidadeCanonica(unit: string | null | undefined, currency: string | null | undefined = 'BRL'): string {
  const u = String(unit || '').toLowerCase().replace(/\s+/g, ' ');
  const moeda = /us\$|usd|d[óo]lar/.test(u) || currency === 'USD' ? 'USD' : 'BRL';
  let medida = '?';
  if (/@|arroba/.test(u)) medida = '@';
  else if (/sa(c|ca)\b|sc\b|saca|60 ?kg/.test(u)) medida = 'saca60';
  else if (/\bton|\/t\b/.test(u)) medida = 't';
  else if (/litro|\/l\b|\blt\b/.test(u)) medida = 'l';
  else if (/d[úu]zia|dz/.test(u)) medida = 'dz';
  else if (/\bkg\b|quilo/.test(u)) medida = 'kg';
  else if (/cx|caixa/.test(u)) medida = 'cx';
  return `${moeda}/${medida}`;
}

export interface PontoHistorico { data: string; preco: number; unidade?: string; fonte?: string }

/**
 * Com `referencia`: mantém só os pontos exatamente nessa unidade canônica
 * (pontos antigos sem unidade gravada ficam de fora).
 * Sem referência: usa a unidade do ponto mais recente que tenha unidade.
 * Se nenhum ponto tiver unidade (histórico antigo), devolve tudo — não há
 * como separar.
 */
export function filtrarPorUnidade<T extends { unidade?: string }>(pontos: T[], referencia?: string | null): { pontos: T[]; unidade: string | null } {
  if (referencia) return { pontos: pontos.filter(p => p.unidade === referencia), unidade: referencia };
  const comUnidade = pontos.filter(p => p.unidade);
  if (comUnidade.length === 0) return { pontos, unidade: null };
  const ref = referencia || comUnidade[comUnidade.length - 1].unidade!;
  return { pontos: pontos.filter(p => p.unidade === ref), unidade: ref };
}
