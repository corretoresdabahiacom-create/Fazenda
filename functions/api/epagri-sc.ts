/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { XLSX_URL } from './_epagriPlanilha';

// O endpoint NÃO processa mais a planilha. Ele lê o JSON que o job
// diário do GitHub Actions (scripts/atualiza-epagri.ts) grava em
// public/dados/epagri-sc.json e que o Cloudflare Pages publica como
// arquivo estático.
//
// Motivo, medido em produção (22/09/2026): a planilha é o histórico
// diário de 2020 em diante, 4,89 MB, e a fonte não publica versão só com
// os dias recentes. Descompactar e varrer esse XML não cabe nos 10 ms de
// CPU do plano gratuito do Workers — o endpoint respondia HTTP 503
// "error code: 1102", que é a plataforma matando o processo antes de
// qualquer resposta nossa. Ler um JSON pequeno cabe com folga.
//
// As funções de leitura da planilha ficam em _epagriPlanilha.ts, que é
// o que o script do Actions importa (e o que os testes cobrem).
export const onRequestGet: PagesFunction = async (context) => {
  try {
    const url = new URL(context.request.url);
    const showDebug = url.searchParams.has('debug');
    const arquivo = new URL('/dados/epagri-sc.json', url.origin);

    const res = await fetch(arquivo.toString(), { headers: { Accept: 'application/json' } });

    if (!res.ok) {
      // Ainda não houve nenhuma execução bem-sucedida do job — ou ela
      // falhou e o arquivo nunca foi criado. Dizer isso é melhor que
      // devolver preço nenhum sem explicação.
      return new Response(JSON.stringify({
        error: 'Os preços de Santa Catarina ainda não foram gerados.',
        detalhe: 'A planilha da Epagri/Cepa é processada por um job diário no GitHub Actions, porque não cabe no limite de CPU do Cloudflare Workers. Se este erro persistir, verifique a execução do workflow "Atualiza preços da Epagri/Cepa (SC)".',
        sourceUrl: XLSX_URL,
      }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const dados = await res.json() as Record<string, unknown>;

    return new Response(JSON.stringify({
      ...dados,
      // fetchedAt é quando ESTA resposta foi montada; geradoEm (que vem
      // do arquivo) é quando a planilha foi realmente lida. Os dois
      // precisam aparecer separados — confundir um com o outro foi
      // exatamente o defeito que abriu esta auditoria.
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? { origem: arquivo.toString(), observacao: 'Gerado por scripts/atualiza-epagri.ts no GitHub Actions.' } : undefined,
    }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': showDebug ? 'no-store' : 'public, max-age=1800',
      },
    });
  } catch (error: any) {
    console.error('epagri-sc error:', error);
    return new Response(JSON.stringify({
      error: 'Falha ao ler os preços da Epagri/Cepa: ' + (error.message || String(error)),
      sourceUrl: XLSX_URL,
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
