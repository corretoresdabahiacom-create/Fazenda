/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Identidade da versão e canal de contato, num lugar só.
//
// Ficam juntos porque aparecem sempre em par: o rodapé, a tela de Ajuda,
// os Termos e o aviso de erro precisam dizer a MESMA versão e o MESMO
// e-mail. Espalhar essas duas strings pelo código é como se perde a
// coerência entre o que a tela promete e para onde o usuário escreve.

/** Rótulo mostrado ao usuário. Mude aqui quando sair do beta. */
export const APP_VERSAO = 'Beta';

/** Para onde vão dúvidas, avisos de erro e assuntos de assinatura. */
export const EMAIL_SUPORTE = 'admmeuarmazem@gmail.com';

/** true enquanto o app estiver em testes — controla os avisos de beta. */
export const EM_BETA = APP_VERSAO.toLowerCase().includes('beta');
