/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import {
  anunciosDoSlot, compararOrdem, dentroDaJanela, apareceNoSlot, hojeBR, proximaOrdem,
  urlDeImagemSegura, urlDeVideoSegura, AD_SLOT_IDS,
} from './anuncios';
import { Advertisement, AdContentType } from '../types';

function ad(over: Partial<Advertisement> = {}): Advertisement {
  return {
    id: over.id ?? 'ad_1',
    type: AdContentType.TEXTO,
    active: true,
    order: 0,
    createdAt: '2026-09-01T12:00:00.000Z',
    createdBy: 'admin@exemplo.com',
    ...over,
  };
}

describe('hojeBR usa o calendário brasileiro, não o UTC', () => {
  it('às 21h de Brasília ainda é o mesmo dia (UTC já virou)', () => {
    // 22/09 21:00 em Brasília = 23/09 00:00 UTC.
    expect(hojeBR('2026-09-23T00:00:00.000Z')).toBe('2026-09-22');
  });

  it('às 00h30 de Brasília já é o dia novo', () => {
    expect(hojeBR('2026-09-23T03:30:00.000Z')).toBe('2026-09-23');
  });
});

describe('Janela de veiculação', () => {
  it('sem datas, veicula sempre', () => {
    expect(dentroDaJanela({}, '2026-09-22')).toBe(true);
  });

  it('não começa antes da data de início', () => {
    expect(dentroDaJanela({ startDate: '2026-09-23' }, '2026-09-22')).toBe(false);
    expect(dentroDaJanela({ startDate: '2026-09-22' }, '2026-09-22')).toBe(true);
  });

  it('o último dia ainda veicula (endDate é inclusivo)', () => {
    expect(dentroDaJanela({ endDate: '2026-09-22' }, '2026-09-22')).toBe(true);
    expect(dentroDaJanela({ endDate: '2026-09-21' }, '2026-09-22')).toBe(false);
  });

  it('campanha de 21h do último dia não some 3h antes da hora', () => {
    // Bug real da versão anterior: usava toISOString() direto, que às 21h
    // no Brasil já devolve o dia seguinte em UTC.
    const lista = anunciosDoSlot(
      [ad({ endDate: '2026-09-22', slots: ['painel'] })],
      'painel',
      '2026-09-23T00:30:00.000Z', // 21h30 de 22/09 em Brasília
    );
    expect(lista).toHaveLength(1);
  });
});

describe('Espaços publicitários', () => {
  it('anúncio antigo (sem o campo slots) aparece em todas as telas', () => {
    for (const slot of AD_SLOT_IDS) {
      expect(apareceNoSlot({}, slot)).toBe(true);
    }
  });

  it('lista vazia é escolha do admin: não aparece em lugar nenhum', () => {
    expect(apareceNoSlot({ slots: [] }, 'painel')).toBe(false);
  });

  it('só aparece nas telas marcadas', () => {
    expect(apareceNoSlot({ slots: ['cotacoes', 'animais'] }, 'cotacoes')).toBe(true);
    expect(apareceNoSlot({ slots: ['cotacoes', 'animais'] }, 'pastos')).toBe(false);
  });

  it('filtra por tela ao montar o carrossel', () => {
    const ads = [
      ad({ id: 'a', slots: ['painel'] }),
      ad({ id: 'b', slots: ['cotacoes'] }),
      ad({ id: 'c' }), // sem slots: aparece nas duas
    ];
    expect(anunciosDoSlot(ads, 'painel').map(a => a.id)).toEqual(['a', 'c']);
    expect(anunciosDoSlot(ads, 'cotacoes').map(a => a.id)).toEqual(['b', 'c']);
  });
});

describe('Seleção e ordem', () => {
  it('anúncio inativo nunca entra, mesmo dentro da janela', () => {
    expect(anunciosDoSlot([ad({ active: false })], 'painel')).toHaveLength(0);
  });

  it('respeita a ordem definida pelo admin', () => {
    const ads = [ad({ id: 'z', order: 2 }), ad({ id: 'x', order: 0 }), ad({ id: 'y', order: 1 })];
    expect(anunciosDoSlot(ads, 'painel').map(a => a.id)).toEqual(['x', 'y', 'z']);
  });

  it('empate de ordem não faz os anúncios trocarem de lugar a cada render', () => {
    // O Painel antigo gravava order = ads.length, que repete depois de
    // uma exclusão. Sem desempate a ordem ficava instável.
    const ads = [
      ad({ id: 'b', order: 1, createdAt: '2026-09-02T00:00:00.000Z' }),
      ad({ id: 'a', order: 1, createdAt: '2026-09-01T00:00:00.000Z' }),
    ];
    const uma = anunciosDoSlot(ads, 'painel').map(a => a.id);
    const outra = anunciosDoSlot([...ads].reverse(), 'painel').map(a => a.id);
    expect(uma).toEqual(['a', 'b']);
    expect(outra).toEqual(uma);
  });

  it('entrada inválida não quebra a tela', () => {
    expect(anunciosDoSlot(null, 'painel')).toEqual([]);
    expect(anunciosDoSlot(undefined, 'painel')).toEqual([]);
  });

  it('proximaOrdem não repete depois de excluir um anúncio do meio', () => {
    const ads = [ad({ id: 'a', order: 0 }), ad({ id: 'c', order: 2 })];
    expect(proximaOrdem(ads)).toBe(3);
    expect(proximaOrdem([])).toBe(0);
  });
});

describe('Endereços de mídia: só o que é seguro desenhar', () => {
  it('aceita https e data URL de imagem (inclusive GIF)', () => {
    expect(urlDeImagemSegura('https://banco.com.br/banner.png')).toBe('https://banco.com.br/banner.png');
    expect(urlDeImagemSegura('data:image/gif;base64,R0lGODlhAQABAAAAACw=')).toContain('data:image/gif');
  });

  it('recusa javascript: e http puro', () => {
    expect(urlDeImagemSegura('javascript:alert(1)')).toBeUndefined();
    expect(urlDeImagemSegura('http://banco.com.br/banner.png')).toBeUndefined();
    expect(urlDeImagemSegura('data:text/html;base64,PHNjcmlwdD4=')).toBeUndefined();
    expect(urlDeImagemSegura('')).toBeUndefined();
    expect(urlDeImagemSegura(null)).toBeUndefined();
  });

  it('converte o link do navegador do YouTube no endereço que o iframe aceita', () => {
    // Colar "youtube.com/watch?v=..." num iframe dá "refused to connect" —
    // o anúncio virava um retângulo preto.
    expect(urlDeVideoSegura('https://www.youtube.com/watch?v=dQw4w9WgXcQ'))
      .toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(urlDeVideoSegura('https://youtu.be/dQw4w9WgXcQ'))
      .toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(urlDeVideoSegura('https://vimeo.com/123456789'))
      .toBe('https://player.vimeo.com/video/123456789');
  });

  it('mantém o endereço de incorporação que já veio pronto', () => {
    expect(urlDeVideoSegura('https://www.youtube.com/embed/dQw4w9WgXcQ'))
      .toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
  });

  it('recusa domínio fora da lista e protocolo que não seja https', () => {
    expect(urlDeVideoSegura('https://site-qualquer.com/video')).toBeUndefined();
    expect(urlDeVideoSegura('http://www.youtube.com/embed/abc123')).toBeUndefined();
    expect(urlDeVideoSegura('/paginas/interna')).toBeUndefined();
    expect(urlDeVideoSegura('javascript:alert(1)')).toBeUndefined();
  });

  it('não cai em domínio parecido nem em usuário embutido na URL', () => {
    expect(urlDeVideoSegura('https://www.youtube.com@evil.com/x')).toBeUndefined();
    expect(urlDeVideoSegura('https://youtube.com.evil.com/embed/abc123')).toBeUndefined();
  });
});

// Achados da revisão independente sobre este mesmo commit.
describe('Formatos de vídeo que a revisão apontou como retângulo preto', () => {
  it('Shorts é incorporável (é como a agência entrega o criativo hoje)', () => {
    expect(urlDeVideoSegura('https://www.youtube.com/shorts/aBcD1234xyz'))
      .toBe('https://www.youtube-nocookie.com/embed/aBcD1234xyz');
  });

  it('/live também', () => {
    expect(urlDeVideoSegura('https://www.youtube.com/live/aBcD1234xyz'))
      .toBe('https://www.youtube-nocookie.com/embed/aBcD1234xyz');
  });

  it('vídeo não listado do Vimeo mantém o hash de privacidade', () => {
    // Descartar o hash fazia o player responder "Private video".
    expect(urlDeVideoSegura('https://vimeo.com/123456789/9f8e7d6c5b'))
      .toBe('https://player.vimeo.com/video/123456789?h=9f8e7d6c5b');
  });
});

describe('hojeBR aceita um dia já pronto sem voltar 24h', () => {
  it('"AAAA-MM-DD" passa direto', () => {
    // O carrossel passa o dia brasileiro já calculado. Tratá-lo como
    // instante UTC jogaria a janela inteira de veiculação um dia pra trás.
    expect(hojeBR('2026-09-22')).toBe('2026-09-22');
    expect(anunciosDoSlot([ad({ endDate: '2026-09-22' })], 'painel', '2026-09-22')).toHaveLength(1);
    expect(anunciosDoSlot([ad({ endDate: '2026-09-21' })], 'painel', '2026-09-22')).toHaveLength(0);
  });
});

describe('Painel e carrossel ordenam igual', () => {
  it('compararOrdem é exportada e desempata igual nos dois lados', () => {
    const lista = [
      ad({ id: 'b', order: 1, createdAt: '2026-09-02T00:00:00.000Z' }),
      ad({ id: 'a', order: 1, createdAt: '2026-09-01T00:00:00.000Z' }),
      ad({ id: 'c', order: 0 }),
    ];
    const noPainel = [...lista].sort(compararOrdem).map(a => a.id);
    const noCarrossel = anunciosDoSlot(lista, 'painel').map(a => a.id);
    expect(noPainel).toEqual(['c', 'a', 'b']);
    expect(noCarrossel).toEqual(noPainel);
  });
});
