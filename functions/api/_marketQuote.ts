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

// MESMA CLASSE DE BUG DA FAIXA EM DÓLAR, encontrada ao ligar a tabela
// de praças da Scot: as praças do Rio Grande do Sul (RS Oeste, RS
// Pelotas) são cotadas em R$/KG, não em R$/arroba — R$ 12,55/kg em vez
// de R$ 346,00/@. Validadas contra a faixa da arroba (150 a 600), as
// duas seriam descartadas em silêncio como "preço inválido" e o
// gaúcho simplesmente não veria cotação nenhuma do seu estado.
//
// 1 arroba = 15 kg, então a faixa por quilo é a faixa da arroba
// dividida por 15, com a mesma folga.
const FAIXAS_SANIDADE_KG: Record<string, [number, number]> = {
  boi_gordo: [8, 45], vaca: [7, 40], novilho: [7, 40], novilha: [7, 40],
};

function ehUnidadePorQuilo(unidade?: string | null): boolean {
  const u = String(unidade || '').toLowerCase();
  // "Saca 60kg" tem "kg" no texto mas NÃO é preço por quilo.
  if (/saca|sc\b|60\s*kg/.test(u)) return false;
  return /\/\s*kg|\bkg\b|quilo/.test(u);
}

export function isValidPrice(
  price: unknown,
  produto?: string,
  currency: 'BRL' | 'USD' = 'BRL',
  unidade?: string | null,
): price is number {
  if (typeof price !== 'number' || isNaN(price) || !isFinite(price) || price <= 0) return false;
  const porQuilo = currency === 'BRL' && ehUnidadePorQuilo(unidade) && !!produto && !!FAIXAS_SANIDADE_KG[produto];
  const tabela = porQuilo ? FAIXAS_SANIDADE_KG : currency === 'USD' ? FAIXAS_SANIDADE_USD : FAIXAS_SANIDADE;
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
  acucar: /a[çc][úu]car/i,
  cacau: /cacau/i,
  ovos: /\bovos?\b/i,
  banana: /banana/i,
  tomate: /tomate/i,
  mandioca: /mandioca|aipim|macaxeira/i,
  mandioca_raiz: /^(?!.*(farinha|f[ée]cula|amido)).*(mandioca|aipim|macaxeira)/i,
  mandioca_farinha: /farinha de mandioca/i,
};

function rowMatchesProduct(textoLinha: string, productId: string): boolean {
  const alias = PRODUTO_ALIASES[productId];
  // Sem alias, NÃO aceita a linha. Antes aceitava ("não bloqueia produto
  // novo"), e o efeito real era rotular a tabela inteira do IEA-SP, da
  // AIBA ou do Incaper com o nome do produto pedido — ex.: Açúcar
  // mostrando o preço do boi gordo de SP. Produto sem alias fica sem
  // cotação dessas fontes, o que é verdade, em vez de com a de outro.
  if (!alias) return false;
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
  // Rótulo que a fonte usa na primeira coluna quando ele NÃO é um lugar
  // — hoje só o mês do contrato futuro ("Setembro/2026"). Antes esse
  // texto era gravado como se fosse município/praça (item 6); agora ele
  // tem um campo próprio, então a informação não se perde nem
  // contamina o seletor de localização.
  referenceLabel: string | null;
  price: number | null;       // null = sem cotação disponível (nunca 0 por padrão ausente)
  currency: 'BRL' | 'USD';
  unit: string;               // unidade tal como a fonte informou (ex: "R$/@", "Saca 60kg")
  priceType: PriceType;
  // Data em que a FONTE publicou este preço, em ISO "AAAA-MM-DD"
  // (item 5). null = a fonte não informa data — nunca preencher com a
  // hora da busca, que é o que `fetchedAt` significa.
  date: string | null;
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
export function parsePrecoBR(texto: unknown): number {
  let limpo = String(texto ?? '').replace(/[^\d,.-]/g, '');
  if (limpo.includes(',')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    // "1.500" sem vírgula é mil e quinhentos no formato brasileiro, não
    // 1,5. Antes virava 1.5 e a cotação saía mil vezes menor.
    limpo = limpo.replace(/\./g, '');
  }
  return Number(limpo);
}

// ---- Data da cotação (itens 5, 6, 7 e 8 da auditoria externa) ----
//
// CONTEXTO DO BUG (item 5): o campo `date` do MarketQuote era preenchido
// com `data.fetchedAt` — ou seja, com a hora em que O APP BUSCOU o dado,
// não com a data em que A FONTE publicou aquele preço. Na prática isso
// fazia a tela dizer "Atualizado em 21/09/2026 14:15" pra um Indicador
// CEPEA que a própria página do Notícias Agrícolas rotula como
// "Atualizado em: 18/09/2026" — três dias mais velho. Pra quem usa o
// preço pra negociar boi, essa diferença é o tipo de coisa que faz o
// produtor fechar negócio com um número errado achando que é de hoje.
//
// A data real SEMPRE existe no dado bruto: cada tabela do Notícias
// Agrícolas termina com uma linha de rodapé no formato
// ["Atualizado em: 18/09/2026", "Ver histórico"], e algumas variam pra
// "Valores do dia: 18/09/2026" ou "Última atualização: 14:02 (21/09)".
// Tabelas do tipo indicador ainda trazem a data na PRIMEIRA COLUNA da
// própria linha de preço (["18/09/2026", "352,90", "0,10%"]).
//
// Formatos observados de verdade nas respostas de produção — nenhum
// destes é hipotético:
//   "Atualizado em: 18/09/2026"            (maioria das tabelas)
//   "Valores do dia: 18/09/2026"           (INDICADORES CEPEA)
//   "Última atualização: 14:02 (21/09)"    (CHICAGO/NYBOT/B3 — sem ano)
//   "... prazo de 20 dias Atualizado em: 17/09/2026"  (nota longa + data)
const MESES_PT: Record<string, number> = {
  janeiro: 1, fevereiro: 2, março: 3, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

const DATA_COMPLETA_RE = /(\d{1,2})\/(\d{1,2})\/(\d{4})/;
const DATA_ANO_CURTO_RE = /(\d{1,2})\/(\d{1,2})\/(\d{2})(?!\d)/;
// "(21/09)" de "Última atualização: 14:02 (21/09)" — dia/mês sem ano.
const DATA_SEM_ANO_RE = /\((\d{1,2})\/(\d{1,2})\)/;

function montarIso(ano: number, mes: number, dia: number): string | null {
  if (!(mes >= 1 && mes <= 12) || !(dia >= 1 && dia <= 31)) return null;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  // Rejeita data que "estoura" o mês (ex: 31/02 viraria 03/03).
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

// Converte o horário UTC pro dia do calendário no Brasil (UTC-3) antes
// de extrair só a parte da data. Sem isso, uma consulta feita às 22h de
// Brasília (01h UTC do dia seguinte) seria comparada como se fosse do
// dia seguinte, criando um "1 dia de atraso" que não existe.
export function diaLocalBR(iso?: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return null;
  return new Date(t - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Extrai a data da cotação de um texto solto da fonte e devolve no
 * formato ISO "AAAA-MM-DD" (ou null quando não há data reconhecível).
 *
 * `referencia` é o instante da busca (fetchedAt), usado só pra decidir o
 * ANO quando a fonte publica a data sem ele (caso do "(21/09)"): usa o
 * ano da referência e, se isso jogar a data pra mais de 2 dias no
 * futuro, assume que é do ano anterior (vira a virada de ano, quando a
 * página ainda mostra "(30/12)" e já estamos em janeiro).
 */
export function parseDataCotacao(texto: unknown, referencia?: string | null): string | null {
  const s = String(texto ?? '');
  if (!s) return null;

  const completa = s.match(DATA_COMPLETA_RE);
  if (completa) return montarIso(Number(completa[3]), Number(completa[2]), Number(completa[1]));

  const anoCurto = s.match(DATA_ANO_CURTO_RE);
  if (anoCurto) return montarIso(2000 + Number(anoCurto[3]), Number(anoCurto[2]), Number(anoCurto[1]));

  const semAno = s.match(DATA_SEM_ANO_RE);
  if (semAno) {
    const base = diaLocalBR(referencia) || new Date().toISOString().slice(0, 10);
    const anoBase = Number(base.slice(0, 4));
    const candidata = montarIso(anoBase, Number(semAno[2]), Number(semAno[1]));
    if (!candidata) return null;
    const diff = (Date.parse(candidata) - Date.parse(base)) / 86400000;
    if (diff > 2) return montarIso(anoBase - 1, Number(semAno[2]), Number(semAno[1]));
    return candidata;
  }
  return null;
}

/**
 * Normaliza pra ISO uma data que a fonte já entrega em campo próprio
 * (AIBA, Epagri). Se o formato não for reconhecido, devolve o texto
 * original limpo em vez de null — melhor mostrar "18-set" do que
 * esconder a informação. Quem compara datas (resumirAtualidade) só
 * considera valores no formato ISO, então texto solto nunca vira conta
 * errada.
 */
export function normalizarDataIso(texto: unknown, referencia?: string | null): string | null {
  const s = String(texto ?? '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  return parseDataCotacao(s, referencia) || s;
}

// BUG ENCONTRADO E CORRIGIDO (item 6): a primeira célula da linha era
// copiada direto pra `municipality` e `marketPlace` sem nenhuma checagem
// de que aquilo era mesmo um LUGAR. Como várias tabelas do Notícias
// Agrícolas usam a primeira coluna pra data ("18/09/2026") ou pro mês do
// contrato futuro ("Setembro/2026"), o app acabava oferecendo "18/09/2026"
// e "Setembro/2026" como se fossem praças/municípios — inclusive dentro
// do seletor de localização montado a partir de /api/quotes.
//
// Só considera "rótulo de data/período" quando o texto INTEIRO é isso —
// "SP Barretos", "MG Triângulo" e "Rio Grande do Sul" continuam sendo
// tratados como local normalmente.
export function textoEhDataOuPeriodo(texto: unknown): boolean {
  const s = String(texto ?? '').trim();
  if (!s) return false;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) return true;          // 18/09/2026
  if (/^\(?\d{1,2}\/\d{1,2}\)?$/.test(s)) return true;             // (21/09) ou 21/09
  if (/^\d{1,2}\/\d{4}$/.test(s)) return true;                     // 09/2026
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return true;                  // 2026-09-18
  // "Setembro/2026", "Set/26", "SET 2026", "Out 2026"
  const mesAno = s.match(/^([a-zà-ÿ]{3,9})[\s/\-.]*(\d{2,4})$/i);
  if (mesAno && MESES_PT[mesAno[1].toLowerCase()] !== undefined) return true;
  return false;
}

// Linhas de rodapé que as fontes colocam DENTRO da <table> — não são
// cotação nenhuma, são a legenda/data da tabela. Antes elas viravam uma
// "cotação" fantasma: findPriceCell() pegava "Atualizado em: 18/09/2026"
// como se fosse a célula de preço, parsePrecoBR() devolvia 18092026, e o
// registro só não aparecia na tela porque a faixa de sanidade do produto
// descartava o número. Pra produto SEM faixa cadastrada (ovos, cacau,
// mandioca, laranja...) não havia nada segurando: o número da data
// entrava como preço de verdade. Agora a linha é descartada antes disso.
const RODAPE_RE = /atualizad[oa] em|[úu]ltima atualiza[çc][ãa]o|valores do dia|ver hist[óo]rico|mais cota[çc]|^fonte:/i;

export function isLinhaRodape(row: string[]): boolean {
  return RODAPE_RE.test((row || []).join(' '));
}

/**
 * Data que a própria tabela declara ("Atualizado em: 18/09/2026" e
 * variantes), procurada de baixo pra cima porque o rodapé é sempre a
 * última linha. Devolve ISO ou null — nunca inventa a data de hoje.
 */
export function extrairDataTabela(table: any, referencia?: string | null): string | null {
  const linhas: string[][] = table?.rows || [];
  for (let i = linhas.length - 1; i >= 0; i--) {
    const texto = (linhas[i] || []).join(' ');
    const marcador = texto.match(/(?:atualizad[oa] em|[úu]ltima atualiza[çc][ãa]o|valores do dia)\s*:?\s*(.*)$/i);
    if (marcador) {
      const data = parseDataCotacao(marcador[1], referencia);
      if (data) return data;
    }
  }
  // Sem rodapé com data: tabela de indicador traz a data na 1ª coluna da
  // linha de preço. (Mesma ordem usada por dataDaTabela() em
  // src/lib/dataCotacao.ts — as duas cópias precisam concordar.)
  for (const linha of linhas.slice(1)) {
    if (isLinhaRodape(linha)) continue;
    const primeira = (linha[0] || '').trim();
    if (textoEhDataOuPeriodo(primeira)) {
      const data = parseDataCotacao(primeira, referencia);
      if (data) return data;
    }
  }
  return null;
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

// Sigla → nome, pra resolver o sufixo de UF das praças.
const NOME_POR_UF: Record<string, string> = {
  ac: 'Acre', al: 'Alagoas', ap: 'Amapá', am: 'Amazonas', ba: 'Bahia', ce: 'Ceará',
  df: 'Distrito Federal', es: 'Espírito Santo', go: 'Goiás', ma: 'Maranhão',
  mt: 'Mato Grosso', ms: 'Mato Grosso do Sul', mg: 'Minas Gerais', pa: 'Pará',
  pb: 'Paraíba', pr: 'Paraná', pe: 'Pernambuco', pi: 'Piauí', rj: 'Rio de Janeiro',
  rn: 'Rio Grande do Norte', rs: 'Rio Grande do Sul', ro: 'Rondônia', rr: 'Roraima',
  sc: 'Santa Catarina', sp: 'São Paulo', se: 'Sergipe', to: 'Tocantins',
};

const UF_POR_NOME: Record<string, string> = Object.fromEntries(
  Object.entries(NOME_POR_UF).map(([uf, nome]) => [nome, uf.toUpperCase()]),
);

/**
 * LACUNA DE COBERTURA CORRIGIDA (auditoria por estado): a detecção de
 * estado só aceitava a célula que fosse EXATAMENTE o nome do estado
 * ("Bahia") ou a sigla ("SP"). As tabelas de mercado físico — que são a
 * cobertura estadual de verdade — escrevem a praça com a UF colada:
 * "Guaxupé/MG", "Não-Me-Toque/RS", "Luís Eduardo Magalhães/BA",
 * "Brasília/DF", e às vezes o estado por extenso no meio da frase
 * ("Média Rio Grande do Sul", "Oeste da Bahia"). Sem reconhecer isso,
 * cada uma dessas praças virava cotação SEM estado, caía no balaio
 * nacional e o estado aparecia como "sem dado disponível".
 *
 * `ehSomenteEstado` distingue "Bahia" (a linha é o estado inteiro) de
 * "Oeste da Bahia" (é uma praça dentro dele) — no primeiro caso não faz
 * sentido repetir o texto como município.
 */
export function detectarLocal(texto: string): { estado: string | null; uf: string | null; ehSomenteEstado: boolean } {
  const limpo = String(texto || '').trim();
  if (!limpo) return { estado: null, uf: null, ehSomenteEstado: false };

  const exato = detectarEstado(limpo);
  if (exato) return { estado: exato, uf: UF_POR_NOME[exato] || null, ehSomenteEstado: true };

  // UF colada na praça. ATENÇÃO AO FORMATO REAL, conferido na página do
  // Notícias Agrícolas em 22/09/2026: a célula traz a cooperativa junto,
  // na MESMA célula —
  //   "Não-Me-Toque/RS (Cotrijal)"
  //   "Marechal Cândido Rondon/PR (Copagril)"
  //   "Castro/PR (Base - Ponta Grossa/PR)"
  // Uma regra ancorada no FIM do texto (que foi a minha primeira
  // tentativa) erraria em quase todas: leria o fim do nome da
  // cooperativa. E no caso do Castro há DUAS UFs na mesma célula — a
  // primeira é a da praça, a segunda é a da base de referência. Por
  // isso: primeira ocorrência de "/UF" logo após um nome de lugar.
  const comBarra = limpo.match(/[A-Za-zÀ-ÿ.'\-\s]{2,}\/\s*([A-Za-z]{2})(?![A-Za-zÀ-ÿ])/);
  if (comBarra) {
    const nome = NOME_POR_UF[comBarra[1].toLowerCase()];
    if (nome) return { estado: nome, uf: comBarra[1].toUpperCase(), ehSomenteEstado: false };
  }
  // "Sorriso - MT" e "Franca (SP)" — a UF isolada por traço/parênteses.
  const isolada = limpo.match(/[\-(]\s*([A-Za-z]{2})\s*\)?\s*$/);
  if (isolada) {
    const nome = NOME_POR_UF[isolada[1].toLowerCase()];
    if (nome) return { estado: nome, uf: isolada[1].toUpperCase(), ehSomenteEstado: false };
  }

  // Nome do estado por extenso dentro do texto ("Média Rio Grande do
  // Sul", "Oeste da Bahia"). Testa do nome mais longo pro mais curto
  // pra "Mato Grosso do Sul" não ser lido como "Mato Grosso".
  const nomes = Object.values(NOME_POR_UF).sort((a, b) => b.length - a.length);
  const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const alvo = semAcento(limpo);
  for (const nome of nomes) {
    const n = semAcento(nome);
    const i = alvo.indexOf(n);
    if (i === -1) continue;
    const antes = alvo[i - 1];
    const depois = alvo[i + n.length];
    const bordaOk = (c?: string) => c === undefined || !/[a-z0-9]/.test(c);
    if (bordaOk(antes) && bordaOk(depois)) {
      return { estado: nome, uf: UF_POR_NOME[nome] || null, ehSomenteEstado: false };
    }
  }

  return { estado: null, uf: null, ehSomenteEstado: false };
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
  // Sem estes, a página inteira da categoria era atribuída ao produto:
  // Banana recebia manga e limão, Tomate recebia outros legumes, e o
  // Café Conilon recebia as tabelas de arábica.
  cafe_arabica: /ar[áa]bica/i,
  cafe_conilon: /conilon|robusta/i,
  acucar: /a[çc][úu]car/i,
  banana: /banana/i,
  tomate: /tomate/i,
  mandioca_raiz: /^(?!.*(farinha|f[ée]cula|amido)).*(mandioca|aipim|macaxeira)/i,
  mandioca_farinha: /farinha/i,
};

export function normalizeNoticiasAgricolas(data: any, productId: string, productLabel: string): MarketQuote[] {
  if (!data?.tables?.length) return [];

  const aliasTabela = TABELA_ALIASES[productId];
  const tabelasRelevantes = aliasTabela ? data.tables.filter((t: any) => aliasTabela.test(t.heading || '')) : data.tables;

  // PERDA DE COBERTURA ENCONTRADA NA AUDITORIA POR ESTADO (22/09/2026),
  // conferida nas páginas reais da fonte:
  //
  // Existia aqui um filtro que, havendo qualquer tabela com "indicador"
  // no título, DESCARTAVA todas as outras tabelas à vista. A intenção
  // era boa (não comparar "a prazo" com o indicador nacional e gerar
  // alerta falso de divergência), mas o efeito foi jogar fora justamente
  // o dado por praça, que é o que o produtor procura:
  //
  //   Café  — 7 tabelas de mercado físico descartadas, com Guaxupé/MG,
  //           Poços de Caldas/MG, Patrocínio/MG, Varginha/MG,
  //           Machado/MG, Campos Gerais/MG, Franca/SP, Oeste da Bahia
  //           e Vitória/ES (conilon).
  //   Soja  — a tabela "Mercado Físico" com 29 praças em RS, PR, SC,
  //           MT, MS, GO, DF, BA, MG e SP, mais "Soja Disponível -
  //           IMEA" (8 municípios de MT) e "Mercado Físico - MS".
  //
  // Ou seja: o app buscava essas tabelas, recebia, e descartava —
  // enquanto mostrava ao usuário que aquele estado não tinha cotação.
  //
  // A proteção contra divergência falsa continua, mas pelo caminho
  // certo: cada tabela recebe o TIPO de preço certo, e a comparação
  // entre fontes (src/lib/alertLogic.ts) já agrupa por tipo — indicador
  // com indicador, à vista com à vista, a prazo com a prazo.
  const tipoDaTabela = (heading: string): PriceType => {
    // Tabela de bolsa é contrato futuro mesmo sem a palavra "futuro" no
    // título: "Café - Bolsa de Nova Iorque (NYBOT)", "Soja - Bolsa de
    // Chicago", "Bolsa de Londres (Ice Futures Europe)". Sem isso elas
    // entravam como preço À VISTA do produto.
    if (/pregão|futuro|vencimento|bolsa de|nybot|ice futures|\bcme\b|\bcbot\b/i.test(heading)) return 'futuro';
    if (/a\s*prazo|prazo\s*\d+/i.test(heading)) return 'a_prazo';
    if (/indicador/i.test(heading)) return 'indicador';
    return 'a_vista';
  };

  // Tabelas que casam o nome do produto mas NÃO são o preço dele:
  //  - "Prêmio Soja Paranaguá/PR" é diferencial de base (pode ser
  //    negativo), não preço;
  //  - "Farelo de Soja" e "Óleo de Soja" são outros produtos, que casam
  //    /\bsoja\b/ por conterem a palavra.
  // Hoje só as faixas de sanidade impediam esses números de vazarem — e
  // isso é coincidência de ordem de grandeza, não proteção.
  const ehOutraCoisa = (heading: string) => /pr[êe]mio|farelo|[óo]leo|biodiesel/i.test(heading);
  const tabelasDoProduto = tabelasRelevantes.filter((t: any) => !ehOutraCoisa(t.heading || ''));

  const tabelasAtualFiltradas = tabelasDoProduto.filter((t: any) => tipoDaTabela(t.heading || '') !== 'futuro');
  const tabelasFuturo = tabelasDoProduto.filter((t: any) => tipoDaTabela(t.heading || '') === 'futuro');

  const quotes: MarketQuote[] = [];
  for (const table of [...tabelasAtualFiltradas, ...tabelasFuturo]) {
    const tipo = tipoDaTabela(table.heading || '');
    // Data que a tabela declara no próprio rodapé (item 5) — vale pra
    // todas as linhas dela que não tenham data própria na 1ª coluna.
    const dataTabela = extrairDataTabela(table, data.fetchedAt);
    for (const row of (table.rows || []).slice(1)) {
      // Rodapé ("Atualizado em: …", "Ver histórico") não é cotação —
      // ver comentário em isLinhaRodape (itens 5 e 6).
      if (isLinhaRodape(row)) continue;
      const priceCell = findPriceCell(row);
      // Usa parsePrecoBR() (mesmo motivo do item 4: essa linha já
      // tratava o ponto de milhar antes, mas só o PRIMEIRO — sem /g —
      // então um valor de 7 dígitos como "1.234.567,89" ainda quebraria.
      const price = priceCell ? parsePrecoBR(priceCell) : null;
      const localTexto = (row[0] || '').trim();
      // Item 5: tabela de indicador traz a data da cotação na 1ª coluna
      // (["18/09/2026", "352,90", "0,10%"]) — essa é a data mais precisa
      // que existe pra essa linha, melhor até que a do rodapé.
      const dataDaLinha = textoEhDataOuPeriodo(localTexto) ? parseDataCotacao(localTexto, data.fetchedAt) : null;
      // Item 6: "18/09/2026" e "Setembro/2026" não são lugares.
      const ehRotuloDeData = textoEhDataOuPeriodo(localTexto);
      const local = ehRotuloDeData
        ? { estado: null, uf: null, ehSomenteEstado: false }
        : detectarLocal(localTexto);
      quotes.push({
        productId, productLabel,
        state: local.estado, stateCode: local.uf, region: null,
        // Se a célula era literalmente um nome de estado, não faz
        // sentido repetir o mesmo texto como "município" — mas
        // "Guaxupé/MG" é praça E estado ao mesmo tempo: aí o nome da
        // praça precisa ser preservado, senão o dado mais específico da
        // tabela se perde na hora de exibir.
        municipality: local.ehSomenteEstado || ehRotuloDeData ? null : (localTexto || null),
        marketPlace: local.ehSomenteEstado || ehRotuloDeData ? null : (localTexto || null),
        // Guarda o mês do contrato futuro ("Setembro/2026") sem fingir
        // que é uma praça; data pura não vira rótulo (já vai em `date`).
        referenceLabel: ehRotuloDeData && !dataDaLinha ? localTexto : null,
        price: isValidPrice(price, productId) ? price : null,
        currency: 'BRL',
        unit: (table.rows?.[0] || []).find((h: string) => /r\$|us\$/i.test(h)) || 'R$',
        priceType: tipo,
        // Item 5: data REAL da fonte (linha > rodapé da tabela), nunca
        // mais o fetchedAt disfarçado de data da cotação.
        date: dataDaLinha || dataTabela,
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
      state: 'São Paulo', stateCode: 'SP', region: null, municipality: null, marketPlace: null, referenceLabel: null,
      price: isValidPrice(price, productId, 'BRL', row.unidade) ? price : null,
      currency: 'BRL', unit: row.unidade || '@',
      priceType: 'a_vista' as PriceType,
      // Data do boletim do IEA (capturada em iea-sp.ts). Antes era
      // sempre null e a tela dizia "não informada" para um órgão que
      // publica a data todo dia.
      date: normalizarDataIso(data.dataPublicada, data.fetchedAt),
      fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'IEA-SP', sourceUrl: data.sourceUrl, sourceKind: 'oficial' as SourceKind,
      // A unidade também entra aqui: sem ela, uma linha em R$/kg teria
      // preço válido e isAvailable false, e sumiria da resposta.
      isOfficial: true, isEstimated: false, isAvailable: isValidPrice(price, productId, 'BRL', row.unidade),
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
      state: 'Espírito Santo', stateCode: 'ES', region: null, municipality: null, marketPlace: row.produto || null, referenceLabel: null,
      price: isValidPrice(price, productId) ? price : null,
      currency: 'BRL', unit: '@',
      priceType: 'a_vista' as PriceType,
      date: normalizarDataIso(data.dataPublicada, data.fetchedAt),
      fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'Incaper', sourceUrl: data.sourceUrl, sourceKind: 'oficial' as SourceKind,
      isOfficial: true, isEstimated: false, isAvailable: isValidPrice(price, productId),
    };
  });
}

export function normalizeEpagriSc(data: any, productId: string, productLabel: string): MarketQuote[] {
  const quotes: MarketQuote[] = [];
  // A planilha da Epagri usada aqui só tem boi gordo e vaca gorda. Antes
  // as duas linhas saíam para QUALQUER produto pedido — o preço do boi
  // de SC aparecia como Feijão, Milho etc. em Santa Catarina.
  const chave = productId === 'boi_gordo' ? 'boiGordo' : productId === 'vaca' ? 'vacaGorda' : null;
  if (!chave) return quotes;
  for (const key of [chave] as const) {
    const row = data?.[key];
    if (!row) continue;
    quotes.push({
      productId, productLabel,
      state: 'Santa Catarina', stateCode: 'SC', region: null, municipality: null, marketPlace: row.praca || null,
      referenceLabel: null,
      price: isValidPrice(row.preco, productId) ? row.preco : null,
      currency: 'BRL', unit: '@',
      // Item 5/8: a planilha da Epagri já traz a data da cotação —
      // padronizada aqui pra ISO, pra poder ser comparada com a das
      // outras fontes em resumirAtualidade().
      priceType: 'a_vista', date: normalizarDataIso(row.data, data.fetchedAt), fetchedAt: data.fetchedAt || new Date().toISOString(),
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
      referenceLabel: null,
      price: isValidPrice(price, productId) ? price : null,
      currency: 'BRL', unit: row.unidade || 'Saca 60kg',
      priceType: 'a_vista' as PriceType,
      // Item 7: a AIBA devolvia `data: ""` em TODAS as linhas (bug no
      // adapter, corrigido em aiba-ba.ts). Aqui aceita a data da linha e,
      // quando a página só publica uma data geral, a de referência —
      // sem nunca cair no fetchedAt.
      date: normalizarDataIso(row.data, data.fetchedAt) || normalizarDataIso(data.dataReferencia, data.fetchedAt),
      fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'AIBA', sourceUrl: data.sourceUrl, sourceKind: 'mercado' as SourceKind,
      isOfficial: false, isEstimated: false, isAvailable: isValidPrice(price, productId),
    };
  });
}

// Scot Consultoria — tabela "Mercado Físico" por PRAÇA (33 praças em 20
// estados), publicada de graça pelo Notícias Agrícolas.
//
// LACUNA DE COBERTURA ENCONTRADA NA AUDITORIA DE FONTES: esta é a fonte
// com MAIS cobertura estadual que o app tem, e ela não aparecia em
// /api/quotes — só era usada pra montar a lista de produtos por estado
// e pro card de praça na tela de Cotações. Resultado conferido em
// produção: /api/quotes?product=boi_gordo&state=Goiás devolvia 2 fontes
// regionais (AgroBrazil e Datagro, ambas via Notícias Agrícolas),
// enquanto a Scot tinha GO Goiânia (R$ 333,50) e GO Reg. Sul
// (R$ 331,50) prontas e datadas. O usuário via menos fontes do que o
// app realmente tinha.
//
// Duas decisões deliberadas:
//  - Só entra o preço À VISTA. A mesma tabela traz "prazo 30 dias", que
//    é outra condição de negócio, não outra fonte — misturar os dois
//    reintroduz o alerta falso de "divergência entre fontes" que já foi
//    corrigido antes.
//  - A unidade vem da praça, não de um padrão: as praças do Rio Grande
//    do Sul são cotadas em R$/kg, e converter pra arroba sem a fonte
//    dizer isso seria inventar número.
export function normalizeScotPracas(
  data: any,
  productId: string,
  productLabel: string,
  estado?: string | null,
): MarketQuote[] {
  if (!data?.pracas?.length) return [];
  const campo = productId === 'vaca' ? 'vacaGorda' : productId === 'boi_gordo' ? 'boiGordoVista' : null;
  if (!campo) return []; // a tabela só publica boi gordo e vaca gorda
  // A data de fechamento é a data de publicação da tabela inteira —
  // é o que a Scot informa, então é o que mostramos.
  const dataPublicacao = normalizarDataIso(data.fechamento, data.fetchedAt);

  return data.pracas
    .filter((p: any) => p?.[campo] && (!estado || p.estado === estado))
    .map((p: any): MarketQuote => {
      const price = parsePrecoBR(p[campo]);
      return {
        productId, productLabel,
        state: p.estado || null, stateCode: null, region: p.regiao || null,
        municipality: null, marketPlace: p.praca || null, referenceLabel: null,
        // A unidade entra na validação: sem isso, as praças gaúchas
        // (R$/kg) caem fora da faixa da arroba e somem da tela.
        price: isValidPrice(price, productId, 'BRL', p.unidade) ? price : null,
        currency: 'BRL', unit: p.unidade || 'R$/@',
        priceType: 'a_vista',
        date: dataPublicacao,
        fetchedAt: data.fetchedAt || new Date().toISOString(),
        source: 'Scot Consultoria', sourceUrl: data.sourceUrl, sourceKind: 'mercado',
        isOfficial: false, isEstimated: false, isAvailable: isValidPrice(price, productId, 'BRL', p.unidade),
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
    referenceLabel: null,
    price: data.preco,
    currency: 'BRL', unit: data.unidade || 'R$/@',
    priceType: 'indicador',
    // A TradingEconomics não publica a data do pregão na resposta que
    // lemos — fica null de propósito (item 8 avisa o usuário disso em
    // vez de fingir que é de hoje).
    date: normalizarDataIso(data.dataPublicada ?? data.data ?? data.dataReferencia, data.fetchedAt),
    fetchedAt: data.fetchedAt || new Date().toISOString(),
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
      state: null, stateCode: null, region: null, municipality: null, marketPlace: p.pais, referenceLabel: null,
      // Preço vem em US$/@ — precisa validar contra a faixa em dólar
      // (FAIXAS_SANIDADE_USD), não a faixa em real. Antes usava a faixa
      // padrão em BRL (150-600), que descartava 7 dos 8 países da tabela.
      price: isValidPrice(price, productId, 'USD') ? price : null,
      currency: 'USD', unit: data.unidade || 'US$/@',
      priceType: 'indicador',
      // O comparativo "Boi no Mundo" é publicado sem data por país;
      // `data.data`/`dataReferencia` existem quando a página informa a
      // data do levantamento. Null quando não informa (item 8 avisa).
      date: normalizarDataIso(data.dataPublicada ?? data.data ?? data.dataReferencia, data.fetchedAt),
      fetchedAt: data.fetchedAt || new Date().toISOString(),
      source: 'Scot Consultoria (Boi no Mundo)', sourceUrl: data.sourceUrl, sourceKind: 'internacional',
      isOfficial: false, isEstimated: false, isAvailable: isValidPrice(price, productId, 'USD'),
    };
  });
}

// ---- Atualidade das fontes (item 8 da auditoria externa) ----
//
// PROBLEMA: o app mostra lado a lado, na mesma tela e com o mesmo peso
// visual, cotações que NÃO são do mesmo dia. Exemplo real conferido na
// resposta de produção de 21/09/2026 pro Boi Gordo:
//   Cepea/Esalq (Indicador) ......... 18/09/2026
//   Datagro (Indicador do Boi) ...... 17/09/2026
//   Scot (Mercado Físico) ........... 17/09/2026
//   IMEA (Boi à Vista) .............. 21/09/2026
// São até 4 dias de diferença entre números apresentados como se
// fossem todos "a cotação de hoje" — e o usuário não tinha como saber,
// porque a única data exibida era a da BUSCA (item 5). Comparar preço de
// segunda com preço de quinta e chamar isso de "divergência entre
// fontes" é o tipo de conclusão errada que essa função evita.
//
// O que esta função faz é só MEDIR e DESCREVER — não descarta nenhuma
// cotação e não escolhe "a melhor". A decisão fica com o usuário, que
// passa a ver a data de cada fonte e um aviso quando elas não batem.
export interface AtualidadeFonte {
  source: string;
  date: string | null;      // ISO "AAAA-MM-DD" ou null quando a fonte não informa
  diasDeAtraso: number | null; // dias entre a data da fonte e hoje (Brasil)
}

export interface ResumoAtualidade {
  dataMaisRecente: string | null;
  dataMaisAntiga: string | null;
  diferencaEmDias: number | null;   // entre a fonte mais nova e a mais velha
  mesmaData: boolean;               // true = todas as fontes com data são do mesmo dia
  fontesSemData: string[];
  porFonte: AtualidadeFonte[];
  aviso: string | null;             // texto pronto pra tela; null = nada a avisar
}

function formatarBR(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function diasEntre(deIso: string, ateIso: string): number {
  return Math.round((Date.parse(ateIso) - Date.parse(deIso)) / 86400000);
}

export function resumirAtualidade(quotes: MarketQuote[], agora?: string | null): ResumoAtualidade {
  const hoje = diaLocalBR(agora || new Date().toISOString())!;

  // Uma entrada por FONTE (a data mais recente dela) — senão as 33
  // praças do Scot pesariam 33 vezes mais que o indicador do Cepea na
  // hora de montar o aviso.
  const porFonteMap = new Map<string, string | null>();
  for (const q of quotes) {
    const fonte = q.source || 'Fonte não identificada';
    // Só data em ISO entra na conta — texto solto que a fonte publicou
    // em formato desconhecido é exibido, mas nunca vira aritmética.
    const data = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : null;
    const atual = porFonteMap.get(fonte);
    if (!porFonteMap.has(fonte) || (data && (!atual || data > atual))) porFonteMap.set(fonte, data ?? atual ?? null);
  }

  const porFonte: AtualidadeFonte[] = [...porFonteMap.entries()].map(([source, date]) => ({
    source,
    date,
    diasDeAtraso: date ? diasEntre(date, hoje) : null,
  }));

  const datas = porFonte.map(f => f.date).filter((d): d is string => !!d).sort();
  const fontesSemData = porFonte.filter(f => !f.date).map(f => f.source);
  const dataMaisRecente = datas.length ? datas[datas.length - 1] : null;
  const dataMaisAntiga = datas.length ? datas[0] : null;
  const diferencaEmDias = dataMaisRecente && dataMaisAntiga ? diasEntre(dataMaisAntiga, dataMaisRecente) : null;

  const partes: string[] = [];
  if (diferencaEmDias !== null && diferencaEmDias >= 1) {
    const maisNovas = porFonte.filter(f => f.date === dataMaisRecente).map(f => f.source);
    const maisVelhas = porFonte.filter(f => f.date === dataMaisAntiga).map(f => f.source);
    partes.push(
      `As fontes abaixo não são todas do mesmo dia: ${maisNovas.join(', ')} está de ${formatarBR(dataMaisRecente)} ` +
      `e ${maisVelhas.join(', ')} de ${formatarBR(dataMaisAntiga)} (${diferencaEmDias} ${diferencaEmDias === 1 ? 'dia' : 'dias'} de diferença). ` +
      `Diferença de preço entre elas pode ser só o tempo passado, não desacordo de mercado.`
    );
  }
  const atrasoMaisRecente = dataMaisRecente ? diasEntre(dataMaisRecente, hoje) : null;
  if (atrasoMaisRecente !== null && atrasoMaisRecente >= 2) {
    partes.push(`A cotação mais recente é de ${formatarBR(dataMaisRecente)} — ${atrasoMaisRecente} dias atrás. Confirme na fonte antes de fechar negócio.`);
  }
  if (fontesSemData.length) {
    partes.push(`${fontesSemData.length === 1 ? 'A fonte' : 'As fontes'} ${fontesSemData.join(', ')} não ${fontesSemData.length === 1 ? 'informa' : 'informam'} a data da cotação.`);
  }

  return {
    dataMaisRecente,
    dataMaisAntiga,
    diferencaEmDias,
    mesmaData: datas.length > 0 && diferencaEmDias === 0,
    fontesSemData,
    porFonte,
    aviso: partes.length ? partes.join(' ') : null,
  };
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
