/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Quando lembrar alguém de concluir o pagamento — regra pura, testável,
// usada pela tarefa diária scripts/lembrete-pagamento.ts.
//
// Regra do dono do app (23/09/2026): quem não confirma o pagamento perde
// o acesso ao fim do teste (a conta passa a SOMENTE LEITURA — os dados
// ficam guardados) e recebe uma mensagem lembrando do pagamento e
// convidando a voltar.
//
// Para não virar spam: no máximo MAX_LEMBRETES mensagens por conta, com
// pelo menos INTERVALO_DIAS entre elas. Quando a pessoa paga, o status
// vira "Ativa" e ela sai desta regra sozinha.

import { testeVencido, DIAS_DE_TESTE, type AssinaturaParaAcesso } from './acessoAssinatura';

export const MAX_LEMBRETES = 3;
export const INTERVALO_DIAS = 7;
/**
 * Só lembra quem teve o teste vencido há no máximo este número de dias.
 * Sem este corte, a primeira execução mandaria mensagem para TODA conta
 * antiga que um dia ficou em teste — inclusive contas abandonadas há
 * anos e as importadas do Authentication pela sincronização do admin.
 */
export const JANELA_APOS_VENCER_DIAS = 30;

export interface AssinaturaParaLembrete extends AssinaturaParaAcesso {
  lembretePagamentoEnviados?: number | null;
  lembretePagamentoUltimoEm?: string | null;
  checkoutPendente?: { gateway?: string; id?: string; desde?: string } | null;
}

/** Devolve o número do próximo lembrete (1, 2, 3...) ou null se não é hora. */
export function proximoLembrete(sub: AssinaturaParaLembrete | null | undefined, agora?: string | number | Date): number | null {
  if (!sub || !testeVencido(sub, agora)) return null;
  const enviados = Number(sub.lembretePagamentoEnviados) || 0;
  if (enviados >= MAX_LEMBRETES) return null;
  const base = agora === undefined ? Date.now() : new Date(agora).getTime();
  const inicio = Date.parse(String(sub.createdAt ?? ''));
  const venceuEm = inicio + DIAS_DE_TESTE * 86_400_000;
  if (!isFinite(inicio) || base - venceuEm > JANELA_APOS_VENCER_DIAS * 86_400_000) return null;
  const ultimo = Date.parse(String(sub.lembretePagamentoUltimoEm ?? ''));
  if (isFinite(ultimo) && base - ultimo < INTERVALO_DIAS * 86_400_000) return null;
  return enviados + 1;
}

/** Título e texto da mensagem. Fala a verdade sobre o que aconteceu. */
export function textoDoLembrete(sub: AssinaturaParaLembrete, numero: number): { titulo: string; mensagem: string } {
  const abriuCheckout = !!sub.checkoutPendente?.id;
  const titulo = numero > 1
    ? 'Sentimos sua falta no Agro Gestão'
    : abriuCheckout
      ? 'Seu pagamento não foi confirmado'
      : 'Seu teste do Agro Gestão terminou';
  const inicio = abriuCheckout
    ? 'Você começou a assinatura do Agro Gestão, mas o pagamento não foi confirmado'
    : 'Seu período de teste do Agro Gestão terminou sem uma assinatura';
  const mensagem =
    `${inicio}, então a conta passou a somente leitura: todos os seus dados continuam guardados, ` +
    'mas não é possível cadastrar nem alterar nada, e Cotações e o Consultor Rural IA ficam fechados. ' +
    'Para voltar a usar tudo, abra o app e conclua a assinatura em "Minha Assinatura". ' +
    'Dúvidas: admmeuarmazem@gmail.com.';
  return { titulo, mensagem };
}
