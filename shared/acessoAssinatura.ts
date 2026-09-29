/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Decide o que uma conta pode fazer conforme a assinatura.
//
// Até aqui essa decisão existia solta dentro de App.tsx e era SÓ visual:
// a tela era trocada por um aviso, mas nenhuma regra do Firestore olhava
// o status da assinatura antes de aceitar uma gravação. Quem soubesse
// chamar o SDK direto — ou simplesmente deixasse a aba aberta — seguia
// gravando igual a quem paga.
//
// Agora a mesma decisão vale nos TRÊS lados que precisam dela, e por isso
// mora em shared/: o app (src/App.tsx), o backend (functions/api, que
// protege a cota paga de IA) e as regras do Firestore.
//
// As regras em firestore.rules (função `podeEscreverDados`) são uma
// transcrição literal do que está aqui; MUDOU AQUI, MUDE LÁ. As regras
// não conseguem importar código, é a mesma convenção já usada em
// shared/adminEmails.ts.

export type ModoDeAcesso = 'completo' | 'somente_leitura';

export interface AssinaturaParaAcesso {
  status?: string | null;
  createdAt?: string | null;
  /** Preenchido quando o gateway já tem um meio de pagamento na conta. */
  externalSubscriptionId?: string | null;
  /** Último pagamento aprovado — gravado só pelos webhooks dos gateways. */
  lastPaymentDate?: string | null;
  /** Fim do período cobrado. Só é confiável quando vem do Stripe (ver abaixo). */
  currentPeriodEnd?: string | null;
  gateway?: string | null;
  /**
   * Quem cancelou. Só 'user' (ou ausente — cancelamento feito direto no
   * site do gateway) dá direito ao resto do período. 'admin' (cancelamento
   * pelo administrador, ex.: fraude) e 'usuario_sem_periodo' (conta que já
   * estava Suspensa/Bloqueada quando pediu o cancelamento) não dão.
   */
  canceledBy?: string | null;
}

/** Dias de uso grátis, sem cartão (era 3 até 29/09/2026). */
export const DIAS_GRATIS = 7;
/** Dias de teste antes de exigir assinatura (7 grátis + 7 com cartão). */
export const DIAS_DE_TESTE = DIAS_GRATIS + 7;

/** Pagamento aprovado há menos que isto impede o teste de "vencer". */
export const DIAS_PAGAMENTO_RECENTE = 35;

/**
 * Status em que o admin ou o gateway já disseram que a conta não deve
 * mais operar. "Atrasada" NÃO entra: uma falha pontual de pagamento vira
 * aviso, não perda de acesso.
 */
export const STATUS_SEM_ESCRITA: readonly string[] = ['Bloqueada', 'Cancelada', 'Suspensa'];

const STATUS_TESTE: readonly string[] = ['Teste', 'Trial'];

/**
 * Telas que somem no modo somente leitura. São as duas que entregam
 * conteúdo novo todo dia (preço de mercado e consultoria), e não os
 * dados que o produtor já cadastrou — esses continuam visíveis.
 */
export const TELAS_SO_PARA_ASSINANTE: readonly string[] = ['cotacoes', 'consultor-ia'];

/** true se o período de teste acabou sem pagamento confirmado. */
export function testeVencido(sub: AssinaturaParaAcesso | null | undefined, agora?: string | number | Date): boolean {
  if (!sub || !STATUS_TESTE.includes(String(sub.status ?? ''))) return false;
  // ANTES havia aqui "com externalSubscriptionId, o teste nunca vence".
  // Defeito real (23/09/2026): o Mercado Pago cria a assinatura como
  // "pending" assim que a pessoa ABRE o checkout, e o webhook gravava o id
  // dela com status "Teste". Quem abria o pagamento e desistia ficava em
  // teste para sempre, com acesso completo sem pagar.
  // Pagamento confirmado sempre vira "Ativa" pelos webhooks (Mercado Pago
  // "authorized", Stripe checkout concluído, PayPal "ACTIVATED"), então
  // "Teste" significa pagamento NÃO confirmado — e o prazo vale.
  //
  // EXCEÇÃO — quem pagou nos últimos 35 dias. A versão antiga do webhook
  // do Mercado Pago gravava "Teste" por cima de quem JÁ PAGAVA pelo Stripe
  // ou PayPal e só abriu um checkout do Mercado Pago. Sem esta exceção,
  // esses clientes pagantes cairiam em somente leitura no dia do deploy.
  // O próximo pagamento deles devolve o status para "Ativa" sozinho.
  const base0 = agora === undefined ? Date.now() : new Date(agora).getTime();
  const pagou = Date.parse(String(sub.lastPaymentDate ?? ''));
  if (isFinite(pagou) && isFinite(base0) && base0 - pagou < DIAS_PAGAMENTO_RECENTE * 86_400_000) return false;
  const inicio = Date.parse(String(sub.createdAt ?? ''));
  // Sem data de criação legível não dá pra afirmar que venceu. Na dúvida,
  // NÃO tira o acesso de ninguém: o prejuízo de travar um assinante em
  // dia é muito maior que o de deixar um teste rodar um dia a mais.
  if (!isFinite(inicio)) return false;
  const base = agora === undefined ? Date.now() : new Date(agora).getTime();
  if (!isFinite(base)) return false;
  const dias = Math.floor((base - inicio) / 86_400_000);
  return dias >= DIAS_DE_TESTE;
}

function somarUmMes(ms: number): number {
  const d = new Date(ms);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.getTime();
}

/**
 * Até quando uma assinatura CANCELADA mantém o acesso completo.
 *
 * Regra do dono do app (23/09/2026): quem cancela tem direito de uso até
 * o fim do período já pago. O app não guarda um "fim do período" único e
 * confiável para os três gateways, então o fim é o MAIOR entre:
 *   - último pagamento aprovado + 1 mês (a assinatura é mensal). É o que
 *     vale para Mercado Pago e PayPal;
 *   - currentPeriodEnd, SÓ quando o gateway é o Stripe — lá ele é o fim
 *     do período da fatura paga. No Mercado Pago o mesmo campo recebe
 *     `auto_recurring.end_date`, que é o fim da assinatura inteira (pode
 *     ser daqui a anos), e por isso é ignorado;
 *   - o fim dos 14 dias de teste: quem cancela durante o teste fica com o
 *     que resta do teste que já tinha.
 * Todos esses campos são gravados pelo servidor (webhooks) ou na criação
 * da conta, e as regras do Firestore impedem o próprio usuário de
 * alterá-los.
 *
 * Devolve o instante (ms) ou null se não há período nenhum a respeitar.
 */
export function fimDoAcessoAposCancelamento(sub: AssinaturaParaAcesso | null | undefined): number | null {
  if (!sub) return null;
  const candidatos: number[] = [];
  const pago = Date.parse(String(sub.lastPaymentDate ?? ''));
  if (isFinite(pago)) candidatos.push(somarUmMes(pago));
  if (String(sub.gateway ?? '') === 'stripe') {
    const fimStripe = Date.parse(String(sub.currentPeriodEnd ?? ''));
    if (isFinite(fimStripe)) candidatos.push(fimStripe);
  }
  const inicio = Date.parse(String(sub.createdAt ?? ''));
  if (isFinite(inicio)) candidatos.push(inicio + DIAS_DE_TESTE * 86_400_000);
  return candidatos.length ? Math.max(...candidatos) : null;
}

/** true se a assinatura foi cancelada mas o período a que tinha direito ainda não acabou. */
export function canceladaAindaComAcesso(sub: AssinaturaParaAcesso | null | undefined, agora?: string | number | Date): boolean {
  if (!sub || String(sub.status ?? '') !== 'Cancelada') return false;
  // Sem isto, uma conta Suspensa ou Bloqueada pelo admin podia "se
  // cancelar" e ganhar de volta o resto do mês com acesso completo.
  const quem = String(sub.canceledBy ?? '');
  if (quem !== '' && quem !== 'user') return false;
  const fim = fimDoAcessoAposCancelamento(sub);
  if (fim === null) return false;
  const base = agora === undefined ? Date.now() : new Date(agora).getTime();
  return isFinite(base) && base < fim;
}

/**
 * Modo de acesso da conta.
 *
 * Sem assinatura nenhuma (documento ainda não criado, cadastro em
 * andamento) o acesso é COMPLETO de propósito — travar alguém por falta
 * de dado seria pior que o problema que isto resolve.
 */
export function modoDeAcesso(sub: AssinaturaParaAcesso | null | undefined, agora?: string | number | Date): ModoDeAcesso {
  if (!sub) return 'completo';
  if (canceladaAindaComAcesso(sub, agora)) return 'completo';
  if (STATUS_SEM_ESCRITA.includes(String(sub.status ?? ''))) return 'somente_leitura';
  if (testeVencido(sub, agora)) return 'somente_leitura';
  return 'completo';
}

/** true se a conta pode criar ou alterar dados da fazenda. */
export function podeEscrever(sub: AssinaturaParaAcesso | null | undefined, agora?: string | number | Date): boolean {
  return modoDeAcesso(sub, agora) === 'completo';
}

/** true se a tela pode ser aberta no modo de acesso informado. */
/**
 * Telas que a FONTE DE COTAÇÃO ativa (frigorífico, cooperativa...) abre
 * mesmo sem assinatura: o próprio painel e a tela de Cotações, onde
 * confere o que publicou. A publicação dela não depende de assinatura
 * (o servidor não confere); o resto do app segue a assinatura normal.
 */
export const TELAS_DA_FONTE: readonly string[] = ['fonte-cotacoes', 'cotacoes'];

export function telaLiberada(view: string, modo: ModoDeAcesso, ehFonteAtiva = false): boolean {
  if (modo === 'completo') return true;
  if (ehFonteAtiva && TELAS_DA_FONTE.includes(view)) return true;
  return !TELAS_SO_PARA_ASSINANTE.includes(view);
}

/**
 * Faixas de assinatura (teste, atraso, somente leitura) no topo da tela.
 * Não aparecem na própria tela de assinatura nem no clima e, para a fonte
 * ativa, não aparecem nas telas dela: lá a assinatura não muda nada e o
 * aviso de "somente leitura" diria algo que não é verdade.
 */
export function mostrarFaixasDeAssinatura(view: string, ehFonteAtiva: boolean): boolean {
  if (view === 'minha-assinatura' || view === 'clima') return false;
  return !(ehFonteAtiva && TELAS_DA_FONTE.includes(view));
}

/** Por que a conta está em somente leitura — texto para a tela. */
export function motivoDoBloqueio(sub: AssinaturaParaAcesso | null | undefined, agora?: string | number | Date): string | null {
  if (!sub) return null;
  const status = String(sub.status ?? '');
  if (status === 'Bloqueada') return 'Sua conta foi bloqueada pelo administrador.';
  if (status === 'Cancelada') {
    return canceladaAindaComAcesso(sub, agora) ? null : 'Sua assinatura foi cancelada.';
  }
  if (status === 'Suspensa') return 'Sua conta está suspensa temporariamente.';
  if (testeVencido(sub, agora)) return 'Seu período de teste terminou.';
  return null;
}

/**
 * Se a faixa "Acesso Limitado — modo de visualização" deve aparecer.
 *
 * Existem DOIS somente-leitura diferentes no app, e eles se
 * contradiziam na tela (22/09/2026): o cabeçalho mostrava ADMIN e a
 * faixa dizia "somente leitura" na mesma conta.
 *
 *  - perfil de visualização: vem do papel do usuário ('user'), controla
 *    interface e nada mais;
 *  - assinatura vencida/bloqueada: vem de modoDeAcesso(), e é o que as
 *    regras do Firestore impõem de verdade.
 *
 * Administrador do sistema nunca vê a faixa — tem acesso a tudo. E as
 * duas faixas nunca aparecem juntas: são motivos diferentes, e empilhar
 * as duas confunde sobre qual está valendo.
 */
export function mostrarFaixaDePerfilLimitado(
  papel: string | null | undefined,
  ehAdminDoSistema: boolean,
  emSomenteLeituraPorAssinatura: boolean,
): boolean {
  if (ehAdminDoSistema) return false;
  if (emSomenteLeituraPorAssinatura) return false;
  return papel === 'user';
}
