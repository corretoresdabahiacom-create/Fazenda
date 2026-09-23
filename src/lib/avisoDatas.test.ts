/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { avisoDeDatas } from './avisoDatas';

const AGORA = '2026-09-22T20:38:00.000Z';

// Linhas exatamente como apareciam na tela do Boi Gordo na Bahia em
// 22/09/2026, incluindo o lançamento manual que o aviso antigo ignorava.
const BAHIA = [
  { source: 'Adicionado manualmente', date: '2026-09-14' },  // Alagoinhas
  { source: 'Datagro', date: '2026-09-18' },
  { source: 'Scot Consultoria', date: '2026-09-21' },        // BA Sul
  { source: 'Scot Consultoria', date: '2026-09-21' },        // BA Oeste
  { source: 'Cepea/Esalq', date: '2026-09-21' },
  { source: 'B3', date: '2026-09-22' },
];

describe('Aviso de datas conta o que está NA TELA', () => {
  it('inclui o lançamento manual, que o aviso antigo deixava de fora', () => {
    // A tela dizia "4 dias de diferença" (B3 contra Datagro) enquanto o
    // intervalo exibido ia de 14/09 a 22/09.
    const aviso = avisoDeDatas(BAHIA, AGORA)!;
    expect(aviso).toContain('8 dias de diferença');
    expect(aviso).toContain('14/09/2026');
    expect(aviso).toContain('22/09/2026');
  });

  it('nomeia a fonte realmente mais antiga', () => {
    const aviso = avisoDeDatas(BAHIA, AGORA)!;
    expect(aviso).toContain('Adicionado manualmente');
    // "Datagro de 18/09" era a afirmação errada: ela não é a mais antiga.
    expect(aviso).not.toMatch(/Datagro de 18\/09/);
  });

  it('não repete a mesma fonte quando ela tem várias praças no mesmo dia', () => {
    const aviso = avisoDeDatas([
      { source: 'Scot Consultoria', date: '2026-09-21' },
      { source: 'Scot Consultoria', date: '2026-09-21' },
      { source: 'B3', date: '2026-09-22' },
    ], AGORA)!;
    expect(aviso.match(/Scot Consultoria/g) || []).toHaveLength(1);
  });

  it('todas do mesmo dia: não inventa aviso', () => {
    expect(avisoDeDatas([
      { source: 'Cepea/Esalq', date: '2026-09-22' },
      { source: 'B3', date: '2026-09-22' },
    ], AGORA)).toBeNull();
  });

  it('avisa quando até a mais recente já está velha', () => {
    const aviso = avisoDeDatas([{ source: 'Cepea/Esalq', date: '2026-09-15' }], AGORA)!;
    expect(aviso).toContain('7 dias atrás');
  });

  it('data em formato desconhecido não entra na conta, mas é avisada', () => {
    // Texto solto é exibido na tabela e nunca vira aritmética — só que
    // também não pode ser engolido em silêncio.
    //
    // REGRESSÃO QUE ESTE TESTE JÁ CONGELOU UMA VEZ: a primeira versão
    // deste arquivo afirmava `toBeNull()` aqui, e com isso dava por
    // correta a perda da terceira frase que a versão do servidor
    // (resumirAtualidadeTabelas) sempre teve: "N quadros não informam a
    // data da cotação". Um teste que descreve o defeito como se fosse a
    // regra é pior que teste nenhum: ele protege o defeito.
    const aviso = avisoDeDatas([
      { source: 'Fonte X', date: 'semana passada' },
      { source: 'B3', date: '2026-09-22' },
    ], AGORA)!;
    expect(aviso).toContain('1 linha traz a data');
    expect(aviso).not.toContain('de diferença');
    // A frase tem que se sustentar sozinha: aqui ela é a ÚNICA do
    // aviso, então não pode remeter a uma contagem que não foi dita.
    expect(aviso).not.toContain('acima');
  });

  it('linha sem data nenhuma é contada e avisada', () => {
    const aviso = avisoDeDatas([
      { source: 'Fonte Y', date: null },
      { source: 'Fonte Z' },
      { source: 'B3', date: '2026-09-22' },
    ], AGORA)!;
    expect(aviso).toContain('2 linhas não informam a data');
  });

  it('a mesma fonte nas duas pontas não vira frase contraditória', () => {
    // A Scot publica praças diferentes em dias diferentes. Nomear as
    // duas pontas daria "Scot está de 22/09 e Scot de 21/09".
    const aviso = avisoDeDatas([
      { source: 'Scot Consultoria', date: '2026-09-21' },
      { source: 'Scot Consultoria', date: '2026-09-22' },
    ], AGORA)!;
    expect(aviso).toContain('vão de 21/09/2026 a 22/09/2026');
    expect(aviso).not.toMatch(/Scot Consultoria está de .* e Scot Consultoria/);
  });

  it('lista vazia devolve null', () => {
    expect(avisoDeDatas([], AGORA)).toBeNull();
  });
});
