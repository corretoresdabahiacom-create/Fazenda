// Busca câmbio comercial (Dólar, Euro, Iene, Ouro, Bitcoin) — fonte
// oficial (Banco Central) sempre que possível, com reservas comprovadas
// funcionando neste ambiente (Binance) quando a oficial falhar.
//
// A AwesomeAPI foi REMOVIDA da cadeia — confirmado por testes reais que
// ela está com a cota gratuita esgotada (erro 429 QuotaExceeded
// persistente), então mantê-la só atrasava a resposta sem ajudar.
//
// Bug corrigido nesta versão: as URLs do Banco Central (PTAX) estavam
// devolvendo HTTP 400 porque as aspas simples ao redor da data não
// estavam com URL-encoding (deviam ser %27, não o caractere ' literal) —
// confirmado contra um exemplo real de código em produção.

interface Env {}

// BUG DE HONESTIDADE ENCONTRADO E CORRIGIDO: o app mostrava dois
// valores, COMPRA e VENDA, para todo ativo — mas a maioria das fontes
// publica UM preço só. Onde faltava, o código fabricava o outro
// multiplicando por um fator escolhido no próprio código: 0,998 pro
// dólar/euro/iene/yuan (spread de 0,2%) e 0,98 pro ouro (2%). Ou seja,
// "COMPRA R$ 708,75 / VENDA R$ 723,22" no card do Ouro não era uma
// diferença de mercado: era o mesmo número, multiplicado por 0,98,
// apresentado como se fosse cotação de compra. Nenhuma fonte disse
// aquilo.
//
// Regra agora: `compra` é `null` quando a fonte não publica preço de
// compra de verdade. A tela mostra um valor só, chamado "Cotação", e
// diz de onde veio. Só BCB/PTAX, Binance e Mercado Bitcoin entregam
// compra e venda reais — nesses, os dois continuam aparecendo.
interface CambioEntry {
  compra: number | null;
  venda: number;
  variacaoPct: number;
  atualizadoEm: string;
  /** Data/hora que a PRÓPRIA fonte informou para a taxa. Ausente quando a
   *  fonte não informa — aí atualizadoEm é só a hora da nossa busca. */
  dataDaFonte?: string | null;
  /** Data do valor anterior usado na variação (mesma fonte). Ausente
   *  quando a fonte não permite comparar — a tela diz isso em vez de
   *  mostrar "0%" como se o preço estivesse parado. */
  variacaoDesde?: string | null;
  fonte: string;
}

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// Variação em relação ao dia útil anterior, na MESMA fonte (Frankfurter).
// Pede a taxa de datas anteriores até achar uma publicada antes da atual
// (fim de semana e feriado não têm taxa nova).
async function variacaoFrankfurter(moeda: string, dataAtual: string, taxaAtual: number, debug: string[]): Promise<{ pct: number; desde: string } | null> {
  for (let voltar = 1; voltar <= 6; voltar++) {
    const d = new Date(Date.parse(dataAtual + 'T00:00:00Z') - voltar * 86400000).toISOString().slice(0, 10);
    try {
      const res = await fetch(`https://api.frankfurter.dev/v2/rate/${moeda.toLowerCase()}/brl?date=${d}`, {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      });
      if (!res.ok) { debug.push(`Frankfurter ${moeda} ${d}: HTTP ${res.status}`); continue; }
      const data = (await res.json()) as any;
      const anterior = Number(data?.rate);
      const dataAnterior = String(data?.date || d).slice(0, 10);
      if (!(anterior > 0) || dataAnterior >= dataAtual) continue;
      const pct = ((taxaAtual - anterior) / anterior) * 100;
      // Mais de 20% num dia, num par de moedas, é erro de leitura.
      if (!isFinite(pct) || Math.abs(pct) > 20) return null;
      return { pct: Number(pct.toFixed(2)), desde: dataAnterior };
    } catch (e: any) {
      debug.push(`Frankfurter ${moeda} ${d}: ${e?.message || String(e)}`);
    }
  }
  return null;
}

function toMMDDYYYY(d: Date): string {
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;
}

async function fetchMoeda(moeda: 'USD' | 'EUR' | 'JPY' | 'CNY', debug: string[]): Promise<CambioEntry | null> {
  // Fonte principal: Frankfurter v2 — API gratuita, sem chave, que
  // rastreia taxas de 98 bancos centrais/fontes oficiais. Migrado da v1
  // (domínio .app) pra v2 (.dev) porque a documentação oficial confirma
  // que a v1 está DEPRECIADA — o formato de resposta também mudou: v1
  // tinha "rates.BRL" aninhado, v2 devolve "rate" direto no topo.
  try {
    const res = await fetch(`https://api.frankfurter.dev/v2/rate/${moeda.toLowerCase()}/brl`, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      const rate = data?.rate;
      if (rate > 0) {
        // Variação contra a taxa do dia útil anterior DA PRÓPRIA
        // Frankfurter (antes vinha do Yahoo, outra fonte e outro horário;
        // depois ficou zerada e a seta sumiu).
        const variacao = data.date ? await variacaoFrankfurter(moeda, String(data.date).slice(0, 10), rate, debug) : null;
        const variacaoPct = variacao?.pct ?? 0;
        return {
          variacaoDesde: variacao?.desde ?? null,
          // A Frankfurter devolve UMA taxa de referência (média de
          // bancos centrais), não um par compra/venda.
          compra: null,
          venda: Number(rate.toFixed(4)),
          variacaoPct,
          atualizadoEm: data.date || new Date().toISOString(),
          dataDaFonte: data.date || null,
          fonte: 'Frankfurter (taxa de referência de bancos centrais)',
        };
      }
      debug.push(`Frankfurter v2 ${moeda}: resposta sem "rate" utilizável (${JSON.stringify(data).slice(0, 150)}).`);
    } else {
      debug.push(`Frankfurter v2 ${moeda}: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`Frankfurter v2 ${moeda}: ${e?.message || String(e)}`);
  }

  // Reserva 1: Banco Central do Brasil (PTAX) — tenta os últimos 7 dias.
  debug.push(`Frankfurter falhou para ${moeda} — tentando reserva Banco Central (PTAX).`);
  function buildUrl(dateStr: string): string {
    const encodedDate = `%27${dateStr}%27`;
    if (moeda === 'USD') {
      return `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)?@dataCotacao=${encodedDate}&$top=10&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao`;
    }
    return `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)?@moeda=%27${moeda}%27&@dataCotacao=${encodedDate}&$top=10&$format=json&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao`;
  }

  for (let i = 0; i < 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dateStr = toMMDDYYYY(d);
    const url = buildUrl(dateStr);

    try {
      const res = await fetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        debug.push(`BCB ${moeda} ${dateStr}: HTTP ${res.status} — ${bodyText.slice(0, 150)}`);
        continue;
      }
      const data = (await res.json()) as { value?: any[] };
      const values = data.value || [];
      if (values.length === 0) {
        debug.push(`BCB ${moeda} ${dateStr}: sem cotação para essa data (fim de semana/feriado?).`);
        continue;
      }

      const fechamento = values[values.length - 1];
      const compra = Number(fechamento.cotacaoCompra);
      const venda = Number(fechamento.cotacaoVenda);
      if (!compra || !venda) continue;

      // Variação contra o fechamento PTAX do dia útil anterior (mesma fonte).
      let variacaoPct = 0;
      let variacaoDesde: string | null = null;
      for (let j = i + 1; j < i + 8; j++) {
        const dAnt = new Date();
        dAnt.setDate(dAnt.getDate() - j);
        try {
          const r2 = await fetch(buildUrl(toMMDDYYYY(dAnt)), { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } });
          if (!r2.ok) continue;
          const v2 = ((await r2.json()) as { value?: any[] }).value || [];
          const ant = Number(v2[v2.length - 1]?.cotacaoVenda);
          if (!(ant > 0)) continue;
          const pct = ((venda - ant) / ant) * 100;
          if (isFinite(pct) && Math.abs(pct) <= 20) {
            variacaoPct = Number(pct.toFixed(2));
            variacaoDesde = String(v2[v2.length - 1]?.dataHoraCotacao || '').slice(0, 10) || null;
          }
          break;
        } catch { /* tenta o dia anterior */ }
      }

      // PTAX publica compra e venda de verdade — aqui os dois valores
      // são da fonte, não calculados por nós.
      return { compra, venda, variacaoPct, variacaoDesde, atualizadoEm: fechamento.dataHoraCotacao, dataDaFonte: fechamento.dataHoraCotacao || null, fonte: 'Banco Central do Brasil (PTAX)' };
    } catch (e: any) {
      debug.push(`BCB ${moeda} ${dateStr}: ${e?.message || String(e)}`);
      continue;
    }
  }

  // Reserva 2 (só USD): Binance USDT/BRL.
  if (moeda === 'USD') {
    debug.push('BCB também falhou para USD — usando reserva Binance (USDT/BRL).');
    try {
      const res = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=USDTBRL', {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data.lastPrice) {
          return {
            // bid/ask reais do livro de ofertas.
            compra: Number(data.bidPrice) || null,
            venda: Number(data.askPrice) || Number(data.lastPrice),
            variacaoPct: Number(Number(data.priceChangePercent).toFixed(2)),
            atualizadoEm: new Date().toISOString(),
            fonte: 'Binance (USDT/BRL)',
          };
        }
      } else {
        debug.push(`Binance USDTBRL: HTTP ${res.status}`);
      }
    } catch (e: any) {
      debug.push(`Binance USDTBRL: ${e?.message || String(e)}`);
    }
  }

  return null;
}

async function fetchBitcoin(usdBrl: CambioEntry | null, debug: string[]): Promise<CambioEntry | null> {
  // Fonte principal: Mercado Bitcoin — maior exchange de criptomoedas do
  // Brasil, API pública nativa em BRL, sem os bloqueios por região que
  // exchanges internacionais como a Binance costumam aplicar.
  try {
    const res = await fetch('https://api.mercadobitcoin.net/api/v4/tickers?symbols=BTC-BRL', {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as any[];
      const entry = data?.[0];
      if (entry?.last) {
        // A API do Mercado Bitcoin já devolve a abertura das últimas 24h
        // ("open"), então dá pra calcular a variação sem outra chamada.
        const atual = Number(entry.last);
        const abertura = Number(entry.open);
        const variacaoPct = abertura > 0
          ? Number((((atual - abertura) / abertura) * 100).toFixed(2))
          : 0;
        return {
          // buy/sell reais da exchange.
          compra: Number(entry.buy) || null,
          venda: Number(entry.sell || entry.last),
          // Bitcoin oscila mais que moeda, mas acima de 50% num dia é
          // quase certamente erro de leitura.
          variacaoPct: isFinite(variacaoPct) && Math.abs(variacaoPct) <= 50 ? variacaoPct : 0,
          atualizadoEm: new Date().toISOString(),
          fonte: 'Mercado Bitcoin (BTC/BRL)',
        };
      }
    } else {
      debug.push(`Mercado Bitcoin BTC-BRL: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`Mercado Bitcoin BTC-BRL: ${e?.message || String(e)}`);
  }

  // Reserva 1: CoinGecko.
  try {
    const res = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl&include_24hr_change=true',
      { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } },
    );
    if (res.ok) {
      const data = (await res.json()) as any;
      const brl = data?.bitcoin?.brl;
      if (brl) {
        return {
          compra: null, // preço único de mercado, sem compra/venda
          venda: Number(brl),
          variacaoPct: Number((data.bitcoin.brl_24h_change || 0).toFixed(2)),
          atualizadoEm: new Date().toISOString(),
          fonte: 'CoinGecko',
        };
      }
    } else {
      debug.push(`CoinGecko BTC: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`CoinGecko BTC: ${e?.message || String(e)}`);
  }

  // Reserva 2: Binance (BRL direto, depois via USDT convertido).
  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCBRL', {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data.lastPrice) {
        return {
          compra: Number(data.bidPrice) || null,
          venda: Number(data.askPrice) || Number(data.lastPrice),
          variacaoPct: Number(Number(data.priceChangePercent).toFixed(2)),
          atualizadoEm: new Date().toISOString(),
          fonte: 'Binance (BTC/BRL)',
        };
      }
    } else {
      debug.push(`Binance BTCBRL: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`Binance BTCBRL: ${e?.message || String(e)}`);
  }

  if (usdBrl) {
    try {
      const res = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT', {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data.lastPrice) {
          const priceBrl = Number(data.lastPrice) * usdBrl.venda;
          return {
            compra: null,
            venda: Number(priceBrl.toFixed(2)),
            variacaoPct: Number(Number(data.priceChangePercent).toFixed(2)),
            atualizadoEm: new Date().toISOString(),
            fonte: 'Binance (BTC/USDT) convertido pelo dólar do dia',
          };
        }
      } else {
        debug.push(`Binance BTCUSDT: HTTP ${res.status}`);
      }
    } catch (e: any) {
      debug.push(`Binance BTCUSDT: ${e?.message || String(e)}`);
    }
  }

  return null;
}

async function fetchGold(usdBrl: CambioEntry | null, ouroFuturoBrl: number | null, debug: string[]): Promise<CambioEntry | null> {
  const GRAMS_PER_TROY_OUNCE = 31.1035;

  // Fonte principal: Yahoo Finance — cotação do contrato futuro de ouro
  // do COMEX (GC=F), fonte extremamente estabelecida e usada por
  // incontáveis ferramentas financeiras sem bloqueio por automação.
  if (usdBrl) {
    try {
      const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/GC=F', {
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        const metaOuro = data?.chart?.result?.[0]?.meta;
        const usdPerOz = metaOuro?.regularMarketPrice;
        if (usdPerOz > 0) {
          const usdPerGram = usdPerOz / GRAMS_PER_TROY_OUNCE;
          const brlPerGram = usdPerGram * usdBrl.venda;
          // A própria resposta do Yahoo já traz o fechamento anterior —
          // não precisa de outra chamada pra calcular a variação.
          const anteriorOz = metaOuro?.chartPreviousClose;
          const variacaoPct = anteriorOz > 0
            ? Number((((usdPerOz - anteriorOz) / anteriorOz) * 100).toFixed(2))
            : 0;
          return {
            compra: null, // o COMEX cota um preço, não compra/venda de balcão
            venda: Number(brlPerGram.toFixed(2)),
            variacaoPct: Math.abs(variacaoPct) <= 20 ? variacaoPct : 0,
            atualizadoEm: new Date().toISOString(),
            fonte: 'Ouro COMEX (Yahoo Finance) convertido pelo dólar do dia',
          };
        }
        debug.push('Yahoo Finance GC=F: resposta sem regularMarketPrice utilizável.');
      } else {
        debug.push(`Yahoo Finance GC=F: HTTP ${res.status}`);
      }
    } catch (e: any) {
      debug.push(`Yahoo Finance GC=F: ${e?.message || String(e)}`);
    }
  }

  // Reserva 1: XAUS.com — API dedicada e gratuita, sem chave, que
  // combina LBMA (autoridade oficial mundial do preço do ouro), Kitco e
  // goldprice.org com rejeição de outliers. Já devolve direto em reais
  // por grama, sem precisarmos calcular a conversão nós mesmos.
  try {
    const res = await fetch('https://xaus.com/api/v1/spot?currency=BRL&unit=gram', {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      const price = data?.xau?.price;
      if (price > 0) {
        return {
          compra: null,
          venda: Number(price.toFixed(2)),
          variacaoPct: 0,
          atualizadoEm: data.price_as_of || data.updated_at || new Date().toISOString(),
          dataDaFonte: data.price_as_of || data.updated_at || null,
          fonte: 'XAUS.com (LBMA/Kitco)',
        };
      }
      debug.push(`XAUS.com: resposta sem xau.price utilizável (${JSON.stringify(data).slice(0, 150)}).`);
    } else {
      debug.push(`XAUS.com: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`XAUS.com: ${e?.message || String(e)}`);
  }

  // Reserva 2: se a B3 (via Notícias Agrícolas) já trouxe um valor de
  // Ouro na mesma busca do Dólar Futuro, usa direto — já vem em reais.
  if (ouroFuturoBrl && ouroFuturoBrl > 0) {
    return { compra: null, venda: ouroFuturoBrl, variacaoPct: 0, atualizadoEm: new Date().toISOString(), fonte: 'Ouro futuro B3 (via Notícias Agrícolas)' };
  }

  if (!usdBrl) {
    debug.push('Ouro: fontes principais falharam e nenhuma cotação de dólar ficou disponível para as reservas.');
    return null;
  }

  // Fonte principal: Stooq (cotação internacional em dólar) — usando o
  // endpoint de download de dados (/q/d/l/), confirmado como o formato
  // correto e testado (o endpoint usado antes, /q/l/, estava incorreto
  // e por isso vinha dando 404).
  try {
    const res = await fetch('https://stooq.com/q/d/l/?s=xauusd&i=d', {
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (res.ok) {
      const csv = await res.text();
      const lines = csv.trim().split('\n');
      const cols = lines[lines.length - 1]?.split(',') || []; // Date,Open,High,Low,Close,Volume
      const closeUsdPerOz = Number(cols[4]);
      if (closeUsdPerOz > 0) {
        const usdPerGram = closeUsdPerOz / GRAMS_PER_TROY_OUNCE;
        const brlPerGram = usdPerGram * usdBrl.venda;
        // Variação do ouro em dólar contra o fechamento anterior do mesmo
        // arquivo da Stooq.
        const colsAnt = lines[lines.length - 2]?.split(',') || [];
        const anteriorOz = Number(colsAnt[4]);
        const pctOuro = anteriorOz > 0 ? ((closeUsdPerOz - anteriorOz) / anteriorOz) * 100 : NaN;
        const temVar = isFinite(pctOuro) && Math.abs(pctOuro) <= 20;
        return {
          compra: null,
          venda: Number(brlPerGram.toFixed(2)),
          variacaoPct: temVar ? Number(pctOuro.toFixed(2)) : 0,
          variacaoDesde: temVar ? (colsAnt[0] || null) : null,
          atualizadoEm: new Date().toISOString(),
          fonte: 'Stooq (XAU/USD) convertido pelo dólar do dia',
        };
      }
    } else {
      debug.push(`Stooq XAUUSD: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`Stooq XAUUSD: ${e?.message || String(e)}`);
  }

  // Reserva: Binance PAXG (token com lastro real em ouro físico).
  try {
    const res = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=PAXGUSDT', {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as any;
      if (data.lastPrice) {
        const usdPerGram = Number(data.lastPrice) / GRAMS_PER_TROY_OUNCE;
        const brlPerGram = usdPerGram * usdBrl.venda;
        return {
          compra: null,
          venda: Number(brlPerGram.toFixed(2)),
          variacaoPct: Number(Number(data.priceChangePercent).toFixed(2)),
          atualizadoEm: new Date().toISOString(),
          fonte: 'Binance PAXG (ouro tokenizado) convertido pelo dólar do dia',
        };
      }
    } else {
      debug.push(`Binance PAXGUSDT: HTTP ${res.status}`);
    }
  } catch (e: any) {
    debug.push(`Binance PAXGUSDT: ${e?.message || String(e)}`);
  }

  return null;
}

async function fetchB3Extras(): Promise<{ dolarFuturo: { valor: string; vencimento: string } | null; ouroFuturoBrl: number | null }> {
  try {
    const res = await fetch('https://www.noticiasagricolas.com.br/cotacoes', {
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (!res.ok) return { dolarFuturo: null, ouroFuturoBrl: null };
    const html = await res.text();

    const dolarMatch = html.match(/D[oó]lar\s*Fut[^<]*<\/t[dh]>\s*<t[dh][^>]*>([^<]+)<\/t[dh]>\s*<t[dh][^>]*>([^<]*)<\/t[dh]>/i);
    const dolarFuturo = dolarMatch ? { valor: dolarMatch[1].trim(), vencimento: dolarMatch[2]?.trim() || '' } : null;

    // Tentativa extra: se a mesma página listar "Ouro" na tabela B3
    // (contrato futuro, R$/grama), aproveita — senão, outras fontes de
    // ouro entram em ação normalmente.
    const ouroMatch = html.match(/\bOuro\b[^<]*<\/t[dh]>\s*<t[dh][^>]*>([^<]+)<\/t[dh]>/i);
    const ouroFuturoBrl = ouroMatch ? Number(ouroMatch[1].replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '')) || null : null;

    return { dolarFuturo, ouroFuturoBrl };
  } catch {
    return { dolarFuturo: null, ouroFuturoBrl: null };
  }
}

// PETRÓLEO — dois tipos, como o mercado trabalha:
//   Brent (BZ=F): referência do Mar do Norte, usada na Europa/Ásia e
//     base do preço que a Petrobras pratica no Brasil.
//   WTI (CL=F): referência americana, negociada em Nova York.
// Os dois andam juntos mas têm preços diferentes, e acompanhar a
// diferença entre eles é prática comum no agro (diesel é custo grande
// no transporte de safra e no maquinário).
//
// Yahoo Finance é a mesma fonte já usada para o ouro e os futuros
// agrícolas neste projeto — testada e sem bloqueio por automação.
async function fetchPetroleo(
  ticker: string,
  nome: string,
  usdBrl: CambioEntry | null,
  debug: string[],
): Promise<CambioEntry | null> {
  if (!usdBrl) {
    debug.push(`${nome}: sem cotação do dólar, não dá pra converter pra reais.`);
    return null;
  }
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}`, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    });
    if (!res.ok) {
      debug.push(`Yahoo Finance ${ticker}: HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as any;
    const meta = data?.chart?.result?.[0]?.meta;
    const usdPorBarril = meta?.regularMarketPrice;
    if (!(usdPorBarril > 0)) {
      debug.push(`Yahoo Finance ${ticker}: resposta sem preço utilizável.`);
      return null;
    }

    // Faixa de sanidade: petróleo fora de US$ 10–250 o barril é quase
    // certamente erro de leitura, não movimento de mercado.
    if (usdPorBarril < 10 || usdPorBarril > 250) {
      debug.push(`Yahoo Finance ${ticker}: US$ ${usdPorBarril} está fora da faixa plausível — descartado.`);
      return null;
    }

    const anterior = meta?.chartPreviousClose;
    const variacaoPct = anterior > 0
      ? Number((((usdPorBarril - anterior) / anterior) * 100).toFixed(2))
      : 0;

    const brlPorBarril = usdPorBarril * usdBrl.venda;
    return {
      compra: null, // contrato futuro tem um preço, não compra/venda
      venda: Number(brlPorBarril.toFixed(2)),
      variacaoPct,
      atualizadoEm: new Date().toISOString(),
      fonte: `${nome} (Yahoo Finance) convertido pelo dólar do dia`,
    };
  } catch (e: any) {
    debug.push(`Yahoo Finance ${ticker}: ${e?.message || String(e)}`);
    return null;
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const cache = (caches as any).default;
  const cacheKey = new Request('https://cache.internal/cambio-v5', context.request);
  const forceRefresh = new URL(context.request.url).searchParams.has('debug');

  // Protege a leitura do cache — se ela falhar por qualquer motivo, o
  // pedido segue normalmente pra buscar os dados frescos, em vez de
  // travar a função inteira sem devolver nenhum JSON (bug real
  // suspeitado: essa leitura ficava fora do try/catch principal).
  if (!forceRefresh) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch (e) {
      console.error('Falha ao ler cache do câmbio (seguindo sem cache):', e);
    }
  }

  const debug: string[] = [];

  try {
    const [usd, eur, jpy, cny, b3Extras] = await Promise.all([
      fetchMoeda('USD', debug),
      fetchMoeda('EUR', debug),
      fetchMoeda('JPY', debug),
      fetchMoeda('CNY', debug),
      fetchB3Extras(),
    ]);

    const [btc, xau, brent, wti] = await Promise.all([
      fetchBitcoin(usd, debug),
      fetchGold(usd, b3Extras.ouroFuturoBrl, debug),
      fetchPetroleo('BZ=F', 'Petróleo Brent', usd, debug),
      fetchPetroleo('CL=F', 'Petróleo WTI', usd, debug),
    ]);

    const response = new Response(JSON.stringify({
      usd, eur, jpy, cny, xau, btc, brent, wti,
      dolarFuturoB3: b3Extras.dolarFuturo,
      // O campo `fonte` global foi removido: ele afirmava
      // "Banco Central do Brasil (PTAX oficial)" para a resposta
      // inteira, mesmo quando a cotação tinha vindo da Frankfurter, da
      // Binance ou do Yahoo. Agora cada cotação carrega a sua própria
      // `fonte`, que é o que a tela mostra no card.
      debug: debug.length > 0 ? debug : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': forceRefresh ? 'no-store' : 'public, max-age=180' },
    });

    if (!forceRefresh) context.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch (error: any) {
    console.error('cambio error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar câmbio: ' + (error.message || String(error)), debug }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
