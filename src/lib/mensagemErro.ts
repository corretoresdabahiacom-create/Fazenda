/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Texto de erro para mostrar ao produtor: usa a mensagem do app quando ela
// é legível (ex.: "Sua conta tem acesso somente para consulta..."); texto
// técnico do Firebase (JSON com id/e-mail, códigos em inglês) vira o padrão.
export function mensagemDeErro(err: unknown, padrao: string): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!msg || msg.startsWith('{') || /firebase|permission|insufficient|unavailable|deadline|failed to fetch|network/i.test(msg)) {
    if (/permission|insufficient/i.test(msg)) return 'O servidor recusou a gravação (conta sem permissão para alterar dados).';
    return padrao;
  }
  return msg;
}
