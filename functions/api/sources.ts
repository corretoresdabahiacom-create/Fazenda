// GET /api/sources — lista as fontes de preço do app e, agora, o estado
// REAL de cada uma, medido na hora da consulta.
//
// PROBLEMA ENCONTRADO NA AUDITORIA DE FONTES (22/09/2026): este endpoint
// (e a aba "Fontes" do Painel Admin) afirmava `status: 'ativa'` para as
// 10 fontes, sempre, porque a lista era escrita à mão no código. A
// verificação contra a produção no mesmo dia mostrou que a afirmação
// não se sustentava:
//
//   Epagri/Cepa ................. HTTP 404 (nenhum dado de Santa Catarina)
//   Datagro via Giro do Boi ..... HTTP 502
//   Cooperfeira (Feira de Santana) HTTP 404 (sem notícia recente)
//   IEA-SP ...................... responde, mas com a tabela estadual
//                                 ("Recebidos pelos Produtores") VAZIA —
//                                 zero produtos de São Paulo
//
// Ou seja: o app anunciava cobertura oficial de SP e SC que não existia
// naquele momento. Dizer "ativa" sem medir é o mesmo tipo de afirmação
// sem lastro que o resto desta auditoria vem corrigindo — então agora
// cada fonte é consultada de verdade e o status vem do que ela
// respondeu, junto com quantos itens trouxe e a data que ela publicou.

import { PREPARED_ADAPTERS } from './adapters-status';
import { requireAdmin } from './_googleAuth';

type StatusFonte = 'ok' | 'sem_dado' | 'indisponivel';

interface FonteVerificada {
  nome: string;
  tipo: string;
  cobertura: string;
  endpoint: string;
  status: StatusFonte;
  itens: number | null;
  dataPublicada: string | null;
  detalhe: string;
}

interface DefinicaoFonte {
  nome: string;
  tipo: string;
  cobertura: string;
  endpoint: string;
  // Lê a resposta da fonte e devolve quantos itens de preço ela trouxe
  // e a data que ELA publica (não a hora da nossa busca).
  extrair: (json: any) => { itens: number; dataPublicada: string | null };
}

const FONTES: DefinicaoFonte[] = [
  {
    nome: 'Notícias Agrícolas', tipo: 'mercado', cobertura: 'Nacional — todos os produtos',
    endpoint: '/api/cotacoes?produto=boi_gordo',
    extrair: (j) => ({ itens: j?.tables?.length || 0, dataPublicada: dataDeTabelas(j?.tables) }),
  },
  {
    nome: 'Scot Consultoria (praças)', tipo: 'mercado', cobertura: 'Boi gordo e vaca — 33 praças em 20 estados',
    endpoint: '/api/scot-pracas',
    extrair: (j) => ({ itens: j?.pracas?.length || 0, dataPublicada: j?.fechamento || null }),
  },
  {
    nome: 'IEA-SP', tipo: 'oficial', cobertura: 'Só Estado de São Paulo',
    endpoint: '/api/iea-sp',
    // Conta só a tabela ESTADUAL. A outra tabela do IEA
    // ("Mercado Interno e Internacional") é referência nacional e
    // internacional — contá-la aqui faria a fonte parecer cobrir São
    // Paulo mesmo quando não traz nenhum produto paulista.
    extrair: (j) => ({ itens: j?.recebidosPelosProdutores?.length || 0, dataPublicada: j?.dataPublicada || null }),
  },
  {
    nome: 'Incaper', tipo: 'oficial', cobertura: 'Só Espírito Santo',
    endpoint: '/api/incaper-es',
    extrair: (j) => ({ itens: j?.precos?.length || 0, dataPublicada: j?.dataPublicada || null }),
  },
  {
    nome: 'Epagri/Cepa', tipo: 'oficial', cobertura: 'Só Santa Catarina',
    endpoint: '/api/epagri-sc',
    extrair: (j) => ({
      itens: [j?.boiGordo, j?.vacaGorda].filter(Boolean).length,
      dataPublicada: j?.boiGordo?.data || j?.vacaGorda?.data || null,
    }),
  },
  {
    nome: 'AIBA', tipo: 'mercado', cobertura: 'Oeste da Bahia — grãos',
    endpoint: '/api/aiba-ba',
    extrair: (j) => ({ itens: j?.rows?.length || 0, dataPublicada: j?.rows?.[0]?.data || j?.dataReferencia || null }),
  },
  {
    nome: 'CNA', tipo: 'mercado', cobertura: 'Praças em vários estados — boi, grãos, café, açúcar, suíno, laranja',
    endpoint: '/api/cna-precos',
    extrair: (j) => ({ itens: j?.rows?.length || 0, dataPublicada: j?.dataMaisRecente || null }),
  },
  {
    nome: 'Datagro (via Giro do Boi)', tipo: 'mercado', cobertura: 'Boi gordo — 10 estados',
    endpoint: '/api/datagro-girodoboi',
    extrair: (j) => ({ itens: Object.keys(j?.precos || {}).length, dataPublicada: j?.dataPublicada || null }),
  },
  {
    nome: 'Cooperfeira / Frifeira', tipo: 'mercado', cobertura: 'Boi gordo — praça de Feira de Santana (BA)',
    endpoint: '/api/cooperfeira-ba',
    extrair: (j) => ({ itens: j?.preco ? 1 : 0, dataPublicada: j?.dataPublicacao || null }),
  },
  {
    nome: 'Scot Consultoria (Boi no Mundo)', tipo: 'internacional', cobertura: 'Comparativo internacional (8 países)',
    endpoint: '/api/scot-boi-mundo',
    extrair: (j) => ({ itens: j?.paises?.length || 0, dataPublicada: j?.dataPublicada || null }),
  },
  {
    nome: 'TradingEconomics', tipo: 'mercado', cobertura: 'Boi Gordo — mesmo indicador B3/CEPEA, via agregador americano',
    endpoint: '/api/tradingeconomics?produto=boi_gordo',
    extrair: (j) => ({ itens: j?.preco > 0 ? 1 : 0, dataPublicada: j?.dataPublicada || null }),
  },
  {
    nome: 'Câmbio (Frankfurter, PTAX, Yahoo, Mercado Bitcoin)', tipo: 'oficial', cobertura: 'Dólar, euro, iene, yuan, ouro, bitcoin, petróleo',
    endpoint: '/api/cambio',
    extrair: (j) => ({
      itens: ['usd', 'eur', 'jpy', 'cny', 'xau', 'btc', 'brent', 'wti'].filter(k => j?.[k]?.venda > 0).length,
      // `atualizadoEm` do câmbio é o NOSSO relógio na maioria dos
      // caminhos (Yahoo, Mercado Bitcoin, Binance) — só o PTAX traz
      // data da fonte. Exibir aquilo como "publicado pela fonte" seria
      // a mesma confusão entre hora da busca e data do dado que esta
      // auditoria vem corrigindo, então aqui fica sem data.
      dataPublicada: null,
    }),
  },
];

// Data mais recente declarada pelas tabelas do Notícias Agrícolas
// ("Atualizado em: 18/09/2026" no rodapé de cada uma).
function dataDeTabelas(tables: any[]): string | null {
  if (!Array.isArray(tables)) return null;
  const datas: string[] = [];
  for (const t of tables) {
    for (const linha of t?.rows || []) {
      const m = (linha || []).join(' ').match(/(?:atualizado em|valores do dia)\s*:?\s*(\d{2}\/\d{2}\/\d{4})/i);
      if (m) datas.push(m[1]);
    }
  }
  if (datas.length === 0) return null;
  // Ordena por ano-mês-dia pra pegar a mais recente de verdade.
  return datas.sort((a, b) => a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join('')))[datas.length - 1];
}

async function verificar(origin: string, def: DefinicaoFonte): Promise<FonteVerificada> {
  const base = { nome: def.nome, tipo: def.tipo, cobertura: def.cobertura, endpoint: def.endpoint };
  // Timeout curto: uma fonte lenta não pode travar a verificação das
  // outras nem estourar o tempo da Function. Cobre a leitura do corpo
  // também, não só a conexão.
  const controlador = new AbortController();
  const alarme = setTimeout(() => controlador.abort(), 8000);
  try {
    const res = await fetch(`${origin}${def.endpoint}`, { signal: controlador.signal });
    // O corpo é lido mesmo em erro: os adapters devolvem 404/502 COM
    // uma mensagem explicando o que falhou, e antes essa mensagem era
    // descartada justamente quando era mais útil.
    const json: any = await res.json().catch(() => null);
    clearTimeout(alarme);

    // IMPORTANTE: o HTTP aqui é o do NOSSO adapter, não o da fonte. Um
    // 404 pode ser a página da fonte fora do ar OU o nosso leitor não
    // achando a tabela depois de uma mudança de layout. Dizer "a fonte
    // respondeu 404" seria culpar a fonte por algo que pode ser nosso.
    if (!res.ok || json?.error) {
      const motivo = json?.error ? String(json.error) : `o adapter respondeu HTTP ${res.status}`;
      return {
        ...base, status: 'indisponivel', itens: 0, dataPublicada: null,
        detalhe: `Sem dado: ${motivo}. Pode ser indisponibilidade da fonte ou mudança na página que o leitor do app ainda não acompanha.`,
      };
    }
    const { itens, dataPublicada } = def.extrair(json);
    if (itens === 0) {
      return {
        ...base, status: 'sem_dado', itens: 0, dataPublicada,
        detalhe: 'A fonte respondeu, mas sem nenhum preço na tabela que o app usa — nada dela é exibido no momento.',
      };
    }
    return {
      ...base, status: 'ok', itens, dataPublicada,
      detalhe: dataPublicada
        ? `${itens} ${itens === 1 ? 'cotação' : 'cotações'}, publicadas pela fonte em ${dataPublicada}.`
        : `${itens} ${itens === 1 ? 'cotação' : 'cotações'} — a fonte não informa a data de publicação.`,
    };
  } catch (e: any) {
    clearTimeout(alarme);
    const abortou = e?.name === 'AbortError';
    return {
      ...base, status: 'indisponivel', itens: 0, dataPublicada: null,
      detalhe: abortou ? 'Não respondeu em 8 segundos.' : `Falha ao consultar: ${e?.message || String(e)}`,
    };
  }
}

export const onRequestGet: PagesFunction<{ FIREBASE_PROJECT_ID?: string }> = async (context) => {
  const url = new URL(context.request.url);
  const origin = url.origin;
  // Esta verificação dispara uma consulta a CADA fonte, e cada uma
  // delas vai buscar a página original (a planilha inteira da Epagri,
  // por exemplo). Sem cache de verdade, abrir a aba duas vezes já
  // significa raspar todas as fontes duas vezes — caminho curto pra
  // levar bloqueio por excesso de acesso. Cabeçalho Cache-Control não
  // basta: Pages Functions não são cacheadas pela borda por padrão,
  // então o cache é explícito aqui. O botão "Verificar de novo" do
  // Painel Admin manda ?refresh=1 quando o admin realmente quer medir
  // de novo.
  const cache = (caches as any).default;
  const chave = new Request('https://cache.internal/sources-v2', context.request);
  const forcar = url.searchParams.has('refresh');
  if (forcar) {
    // Forçar a medição dispara as 11 fontes de uma vez. Antes qualquer
    // pessoa, sem login, podia repetir ?refresh=1 em loop e o app raspava
    // os sites das fontes a cada chamada. Só o Painel Admin usa isso.
    const admin = await requireAdmin(context.request, context.env);
    if (admin instanceof Response) return admin;
  } else {
    try {
      const guardada = await cache.match(chave);
      if (guardada) return guardada;
    } catch (e) {
      console.error('Falha ao ler cache de /api/sources (seguindo sem cache):', e);
    }
  }

  const verificadas = await Promise.all(FONTES.map(def => verificar(origin, def)));

  const resumo = {
    ok: verificadas.filter(f => f.status === 'ok').length,
    semDado: verificadas.filter(f => f.status === 'sem_dado').length,
    indisponiveis: verificadas.filter(f => f.status === 'indisponivel').length,
  };

  const resposta = new Response(JSON.stringify({
    fontes: verificadas,
    // Mantido por compatibilidade com quem já lia "ativas" — agora só
    // entram aqui as que realmente trouxeram preço nesta verificação.
    ativas: verificadas.filter(f => f.status === 'ok'),
    preparadas: PREPARED_ADAPTERS,
    resumo,
    verificadoEm: new Date().toISOString(),
    total: verificadas.length + PREPARED_ADAPTERS.length,
  }), {
    headers: {
      'Content-Type': 'application/json',
      // Verificação é uma fotografia do momento: cache curto, pra não
      // exibir "ok" de meia hora atrás como se fosse de agora. O campo
      // verificadoEm mostra na tela de quando é a medição.
      'Cache-Control': 'public, max-age=300',
    },
  });

  if (!forcar) context.waitUntil(cache.put(chave, resposta.clone()));
  return resposta;
};
