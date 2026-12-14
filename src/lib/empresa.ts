/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Quem é o responsável pelo Agro Gestão — num lugar só.
//
// O Código de Defesa do Consumidor (Decreto 7.962/2013, art. 2º) pede
// que quem vende pela internet mostre razão social, CNPJ, endereço e
// contato em local de destaque; a LGPD pede que o titular saiba quem é o
// controlador dos dados e como falar com o encarregado. Rodapé, Política
// de Privacidade, Termos e página pública leem TUDO daqui, para que os
// dados nunca fiquem diferentes de uma tela para a outra.
//
// OS VALORES ENTRE COLCHETES SÃO MARCADORES: só o dono da empresa tem
// esses dados. Substitua cada um antes de publicar. Enquanto houver
// marcador, `dadosDaEmpresaPendentes()` lista o que falta, e o rodapé
// esconde a linha da empresa em vez de mostrar colchetes ao cliente.

import { EMAIL_SUPORTE } from './versao';

export const EMPRESA = {
  /** Nome do produto, como aparece para o usuário. */
  nomeFantasia: 'Agro Gestão',
  razaoSocial: '[RAZÃO SOCIAL]',
  cnpj: '[CNPJ]',
  endereco: '[ENDEREÇO COMPLETO COM CEP]',
  /** E-mail de atendimento e de assuntos de dados pessoais. */
  email: EMAIL_SUPORTE,
  /** Encarregado pelo tratamento de dados (LGPD, art. 41). */
  encarregadoNome: '[NOME DO ENCARREGADO DE DADOS]',
  encarregadoEmail: '[E-MAIL DO ENCARREGADO DE DADOS]',
  /** Cidade/UF do foro dos Termos (comarca do consumidor prevalece por lei). */
  foro: '[CIDADE/UF DO FORO]',
} as const;

/** true quando o texto ainda é um marcador do tipo [ALGO]. */
export function ehMarcador(valor: string): boolean {
  return /^\[.+\]$/.test(valor.trim());
}

/** Campos de EMPRESA que ainda estão com marcador. */
export function dadosDaEmpresaPendentes(): string[] {
  return Object.entries(EMPRESA)
    .filter(([, v]) => ehMarcador(v))
    .map(([k]) => k);
}

/** Linha curta para rodapés: "Razão Social · CNPJ 00.000.000/0001-00". */
export function linhaDaEmpresa(): string {
  return `${EMPRESA.razaoSocial} · CNPJ ${EMPRESA.cnpj}`;
}
