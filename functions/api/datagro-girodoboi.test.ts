/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// O endpoint devolvia HTTP 502 em produção. Conferido no feed real em
// 22/09/2026 (girodoboi.canalrural.com.br): o feed RESPONDE, mas a
// notícia mais recente para "indicador boi gordo datagro" é de
// 31/08/2026 e é institucional — o boletim diário de preços por estado
// não sai mais nesse formato. Os itens abaixo são os que o feed
// realmente devolveu, com título e pubDate verbatim.

import { describe, it, expect } from 'vitest';
import { lerItensDoFeed, pareceBoletimDeIndicador, diasDesde } from './datagro-girodoboi';

const FEED_REAL = `<rss><channel>
  <item>
    <title><![CDATA[RS ganha indicador próprio para acompanhar preço do boi gordo]]></title>
    <link>https://girodoboi.canalrural.com.br/pecuaria/rs-ganha-indicador-proprio-para-acompanhar-preco-do-boi-gordo/</link>
    <pubDate>Mon, 31 Aug 2026 10:00:00 +0000</pubDate>
  </item>
  <item>
    <title><![CDATA[Indicador Datagro mostra estabilidade nas cotações do boi gordo; MS mantém maior valor]]></title>
    <link>https://girodoboi.canalrural.com.br/pecuaria/indicador-datagro-mostra-estabilidade-nas-cotacoes-do-boi-gordo-ms-mantem-maior-valor/</link>
    <pubDate>Wed, 22 Oct 2025 09:00:00 +0000</pubDate>
  </item>
  <item>
    <title><![CDATA[5º Fórum da Pecuária: evento debate novo cenário global da carne brasileira]]></title>
    <link>https://girodoboi.canalrural.com.br/pecuaria/mercado-da-carne/5o-forum-da-pecuaria-evento-debate-novo-cenario-global-da-carne-brasileira/</link>
    <pubDate>Tue, 16 Sep 2025 13:25:00 +0000</pubDate>
  </item>
</channel></rss>`;

describe('Giro do Boi / Datagro: escolha da notícia', () => {
  it('lê título, link e data de cada item do feed real', () => {
    const itens = lerItensDoFeed(FEED_REAL);
    expect(itens).toHaveLength(3);
    expect(itens[0].titulo).toBe('RS ganha indicador próprio para acompanhar preço do boi gordo');
    expect(itens[0].publicadoEm).toBe('Mon, 31 Aug 2026 10:00:00 +0000');
    expect(itens[1].link).toContain('indicador-datagro-mostra-estabilidade');
  });

  it('BUG ORIGINAL: o primeiro item do feed não é um boletim de preços', () => {
    // O adapter antigo pegava sempre o primeiro item e tentava extrair
    // preço por estado de uma notícia institucional. Note que o título
    // contém "indicador", "preço" e "boi" — por isso a primeira versão
    // do filtro deixava passar.
    expect(pareceBoletimDeIndicador('RS ganha indicador próprio para acompanhar preço do boi gordo')).toBe(false);
    expect(pareceBoletimDeIndicador('Indicador Datagro mostra estabilidade nas cotações do boi gordo; MS mantém maior valor')).toBe(true);
    expect(pareceBoletimDeIndicador('5º Fórum da Pecuária: evento debate novo cenário global')).toBe(false);
  });

  it('mede a idade do boletim a partir do pubDate do feed', () => {
    const dias = diasDesde('Wed, 22 Oct 2025 09:00:00 +0000');
    expect(dias).not.toBeNull();
    expect(dias!).toBeGreaterThan(300);   // notícia de 2025: velha demais
  });

  it('pubDate ausente ou inválido não vira idade zero', () => {
    expect(diasDesde(null)).toBeNull();
    expect(diasDesde('data qualquer')).toBeNull();
  });

  it('feed vazio devolve lista vazia em vez de quebrar', () => {
    expect(lerItensDoFeed('<rss><channel></channel></rss>')).toHaveLength(0);
  });
});

describe('Ordem do feed e ausência de data', () => {
  it('o feed de busca ordena por relevância — a escolha tem que ser pela data', () => {
    const fora_de_ordem = `<rss><channel>
      <item><title>Indicador Datagro de 10/09</title><link>https://x/a</link><pubDate>Thu, 10 Sep 2026 09:00:00 +0000</pubDate></item>
      <item><title>Indicador Datagro de 21/09</title><link>https://x/b</link><pubDate>Mon, 21 Sep 2026 09:00:00 +0000</pubDate></item>
    </channel></rss>`;
    const itens = lerItensDoFeed(fora_de_ordem)
      .filter(i => pareceBoletimDeIndicador(i.titulo))
      .sort((a, b) => (Date.parse(b.publicadoEm || '') || 0) - (Date.parse(a.publicadoEm || '') || 0));
    expect(itens[0].link).toBe('https://x/b');
  });

  it('item sem pubDate não passa como se fosse de hoje', () => {
    const semData = `<rss><channel>
      <item><title>Indicador Datagro</title><link>https://x/a</link></item>
    </channel></rss>`;
    const item = lerItensDoFeed(semData)[0];
    expect(item.publicadoEm).toBeNull();
    expect(diasDesde(item.publicadoEm)).toBeNull();  // o endpoint recusa nesse caso
  });
});
