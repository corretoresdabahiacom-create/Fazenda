/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Cálculos trabalhistas básicos do empregado CLT, só com regra de lei ou
// tabela oficial publicada. O que depende de tabela que muda todo ano
// (INSS) só é calculado para o ano cuja tabela está cadastrada aqui.
//
// Não calcula: IRRF, INSS patronal / RAT / SENAR (produtor rural paga pela
// comercialização ou folha conforme a opção), adicionais (noturno,
// insalubridade), faltas, horas extras. Isso fica com o contador.

import { dataLocal } from './datas';

export interface FaixaINSS { ate: number; aliquota: number }
export interface TabelaINSS {
  ano: number;
  faixas: FaixaINSS[]; // progressiva; a última faixa vai até o teto
  teto: number;
  fonte: string;
}

// Portaria Interministerial MPS/MF nº 13, de 9 de janeiro de 2026, art. 7º
// e Anexo II — segurados empregado, doméstico e avulso, a partir de
// janeiro de 2026. Conferido em duas publicações da portaria.
export const TABELA_INSS_2026: TabelaINSS = {
  ano: 2026,
  faixas: [
    { ate: 1621.00, aliquota: 0.075 },
    { ate: 2902.84, aliquota: 0.09 },
    { ate: 4354.27, aliquota: 0.12 },
    { ate: 8475.55, aliquota: 0.14 },
  ],
  teto: 8475.55,
  fonte: 'Portaria Interministerial MPS/MF nº 13/2026 (Anexo II)',
};

export const TABELAS_INSS: Record<number, TabelaINSS> = { 2026: TABELA_INSS_2026 };

// Arredonda ao centavo (meio centavo para cima); o toFixed(6) antes tira o
// erro de ponto flutuante (1621 × 7,5% dava 121,57499… e virava 121,57);
// é feito depois de multiplicar por 100 (128,325 × 100 = 12832,4999…).
const centavos = (v: number) => Math.round(Number((v * 100).toFixed(6))) / 100;

/** Desconto de INSS do empregado (progressivo). null = sem tabela para o ano. */
export function inssEmpregado(salario: number, ano: number): { valor: number; tabela: TabelaINSS } | null {
  const tabela = TABELAS_INSS[ano];
  if (!tabela || !(salario > 0)) return null;
  const base = Math.min(salario, tabela.teto);
  let anterior = 0;
  let total = 0;
  for (const f of tabela.faixas) {
    if (base <= anterior) break;
    const parte = Math.min(base, f.ate) - anterior;
    total += parte * f.aliquota;
    anterior = f.ate;
  }
  return { valor: centavos(total), tabela };
}

// Lei 8.036/1990, art. 15: depósito mensal de 8% da remuneração (pago pelo
// empregador; não é descontado do empregado).
export const ALIQUOTA_FGTS = 0.08;
export function fgtsMensal(salario: number): number {
  return salario > 0 ? centavos(salario * ALIQUOTA_FGTS) : 0;
}

/**
 * Meses que contam no ano (13º e férias proporcionais): o mês conta quando
 * o empregado trabalhou 15 dias ou mais nele (Lei 4.090/1962, art. 1º §2º).
 * De janeiro (ou do mês de admissão) até o mês de referência.
 */
export function mesesTrabalhadosNoAno(admissao: string, referencia: string): number {
  const adm = dataLocal(admissao);
  const ref = dataLocal(referencia);
  if (isNaN(adm.getTime()) || isNaN(ref.getTime()) || adm > ref) return 0;
  const ano = ref.getFullYear();
  let meses = 0;
  for (let m = 0; m <= ref.getMonth(); m++) {
    const inicioMes = new Date(ano, m, 1);
    const fimMes = new Date(ano, m + 1, 0);
    const inicio = adm > inicioMes ? adm : inicioMes;
    const fim = m === ref.getMonth() ? ref : fimMes;
    if (fim < inicio) continue;
    const dias = Math.round((fim.getTime() - inicio.getTime()) / 86400000) + 1;
    if (dias >= 15) meses++;
  }
  return meses;
}

/** 13º proporcional bruto: salário × meses / 12 (Lei 4.090/1962). */
export function decimoTerceiroProporcional(salario: number, meses: number): number {
  return salario > 0 ? centavos((salario * Math.min(12, Math.max(0, meses))) / 12) : 0;
}

/** Férias de 30 dias com o terço constitucional (CF, art. 7º, XVII): salário × 4/3. */
export function feriasComTerco(salario: number): number {
  return salario > 0 ? centavos((salario * 4) / 3) : 0;
}
