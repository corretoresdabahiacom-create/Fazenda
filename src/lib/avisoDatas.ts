/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Aviso de "as linhas abaixo não são todas do mesmo dia", calculado
// sobre as linhas QUE ESTÃO NA TELA.
//
// DEFEITO REAL QUE ISTO CORRIGE (visto em 22/09/2026, Boi Gordo na
// Bahia): o aviso vinha pronto de /api/quotes, que só conhece as fontes
// automáticas. A tabela, porém, também mostra os preços lançados à mão
// pelo administrador. Com Alagoinhas cadastrada em 14/09 e a B3 em
// 22/09, a tela dizia "4 dias de diferença" (B3 contra Datagro, de
// 18/09) enquanto o intervalo realmente exibido era de 8 dias — e
// apontava a fonte errada como a mais antiga.
//
// Um aviso sobre defasagem que subestima a defasagem é pior do que não
// ter aviso: ele dá por conferido justamente o que precisava de atenção.

import { formatarDataBR } from './dataCotacao';

export interface LinhaComData {
  date?: string | null;
  source?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 86_400_000);
}

/** Dia de hoje no calendário brasileiro (UTC-3). */
function hojeBR(agora?: string): string {
  const base = agora ? new Date(agora) : new Date();
  const t = base.getTime();
  if (!isFinite(t)) return new Date().toISOString().slice(0, 10);
  return new Date(t - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Monta o aviso a partir das linhas exibidas. Devolve null quando não há
 * nada honesto a dizer (todas do mesmo dia, ou sem data legível).
 *
 * Só data em ISO entra na aritmética — texto que a fonte publicou em
 * formato desconhecido é exibido na tabela, mas nunca vira conta.
 */
export function avisoDeDatas(linhas: LinhaComData[], agora?: string): string | null {
  const todas = (linhas || []).filter(Boolean);
  const comData = todas
    .filter(l => typeof l.date === 'string' && ISO.test(l.date))
    .map(l => ({ date: l.date as string, source: String(l.source || 'Fonte não identificada') }));

  // Linha exibida sem data legível: a pessoa está vendo um preço sem
  // saber de quando ele é — justamente o que este aviso existe para
  // contar. A versão anterior devolvia null aqui, calando-se no pior
  // caso. As duas situações são separadas porque pedem providências
  // diferentes: "a fonte não publicou" é limite da fonte; "veio num
  // formato que não sei ler" é limite nosso, e vira tarefa.
  const semData = todas.filter(l => !l.date || String(l.date).trim() === '').length;
  const ilegivel = todas.length - comData.length - semData;

  const partes: string[] = [];

  if (comData.length > 0) {
    const ordenadas = [...comData].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const maisAntiga = ordenadas[0].date;
    const maisRecente = ordenadas[ordenadas.length - 1].date;
    const diferenca = diasEntre(maisAntiga, maisRecente);

    if (diferenca >= 1) {
      // Nomes sem repetição: várias praças da mesma fonte na mesma data
      // não precisam aparecer três vezes no texto.
      const nomes = (data: string) => [...new Set(comData.filter(l => l.date === data).map(l => l.source))];
      const novos = nomes(maisRecente);
      const velhos = nomes(maisAntiga);
      // A MESMA fonte pode estar nas duas pontas: a Scot publica praças
      // diferentes em dias diferentes. Nomear as duas pontas daria
      // "Scot Consultoria está de 22/09 e Scot Consultoria de 21/09" —
      // que se lê como erro do app, não como informação. Quando há
      // sobreposição, o intervalo é dito sem nomes: continua verdadeiro
      // e não se contradiz.
      const seRepete = novos.some(n => velhos.includes(n));
      const intervalo = seRepete
        ? `vão de ${formatarDataBR(maisAntiga)} a ${formatarDataBR(maisRecente)}`
        : `${novos.join(', ')} está de ${formatarDataBR(maisRecente)} e ${velhos.join(', ')} de ${formatarDataBR(maisAntiga)}`;
      partes.push(
        `As linhas abaixo não são todas do mesmo dia: ${intervalo} ` +
        `(${diferenca} ${diferenca === 1 ? 'dia' : 'dias'} de diferença). ` +
        `Diferença de preço entre elas pode ser só o tempo passado, não desacordo de mercado.`,
      );
    }

    const atraso = diasEntre(maisRecente, hojeBR(agora));
    if (atraso >= 2) {
      partes.push(
        `A cotação mais recente é de ${formatarDataBR(maisRecente)} — ${atraso} dias atrás. ` +
        `Confirme na fonte antes de fechar negócio.`,
      );
    }
  }

  if (semData > 0) {
    partes.push(
      `${semData} ${semData === 1 ? 'linha não informa' : 'linhas não informam'} a data da cotação.`,
    );
  }

  if (ilegivel > 0) {
    // A frase se sustenta sozinha de propósito: quando só existe uma
    // linha com data legível, nenhuma das frases anteriores é emitida, e
    // um "não entrou na contagem acima" apontaria para uma contagem que
    // não está na tela.
    partes.push(
      `${ilegivel} ${ilegivel === 1 ? 'linha traz a data' : 'linhas trazem a data'} num formato que o app não sabe conferir; ` +
      `${ilegivel === 1 ? 'ela fica de fora' : 'elas ficam de fora'} da comparação de datas.`,
    );
  }

  return partes.length ? partes.join(' ') : null;
}
