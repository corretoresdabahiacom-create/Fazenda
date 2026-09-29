/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Esta é a decisão que também está transcrita em firestore.rules
// (podeEscreverDados). Os casos abaixo são a especificação das duas.

import { describe, it, expect } from 'vitest';
import {
  modoDeAcesso, podeEscrever, testeVencido, telaLiberada, motivoDoBloqueio,
  TELAS_SO_PARA_ASSINANTE, DIAS_DE_TESTE, mostrarFaixaDePerfilLimitado,
  canceladaAindaComAcesso, fimDoAcessoAposCancelamento, mostrarFaixasDeAssinatura,
} from './acessoAssinatura';

const AGORA = '2026-09-22T12:00:00.000Z';
const haDias = (n: number) => new Date(Date.parse(AGORA) - n * 86_400_000).toISOString();

describe('Teste grátis', () => {
  it('dentro dos 14 dias, acesso completo', () => {
    expect(modoDeAcesso({ status: 'Teste', createdAt: haDias(DIAS_DE_TESTE - 1) }, AGORA)).toBe('completo');
  });

  it('no 14º dia já vence', () => {
    expect(testeVencido({ status: 'Teste', createdAt: haDias(DIAS_DE_TESTE) }, AGORA)).toBe(true);
    expect(modoDeAcesso({ status: 'Teste', createdAt: haDias(DIAS_DE_TESTE) }, AGORA)).toBe('somente_leitura');
  });

  it('checkout aberto e abandonado (id no gateway, pagamento não confirmado) NÃO segura o teste', () => {
    // O Mercado Pago cria a assinatura "pending" ao abrir o checkout. Antes
    // isso bastava para o teste nunca vencer.
    expect(modoDeAcesso(
      { status: 'Teste', createdAt: haDias(60), externalSubscriptionId: 'mp-pendente-123', gateway: 'mercadopago' },
      AGORA,
    )).toBe('somente_leitura');
  });

  it('cliente que PAGOU há pouco e ficou "Teste" por engano (webhook antigo) não é travado', () => {
    expect(modoDeAcesso(
      { status: 'Teste', createdAt: haDias(200), lastPaymentDate: haDias(10), externalSubscriptionId: 'mp-pend' },
      AGORA,
    )).toBe('completo');
    // ...mas pagamento velho não segura o teste para sempre
    expect(modoDeAcesso({ status: 'Teste', createdAt: haDias(200), lastPaymentDate: haDias(60) }, AGORA)).toBe('somente_leitura');
  });

  it('dentro dos 14 dias, checkout pendente não muda nada: acesso completo', () => {
    expect(modoDeAcesso(
      { status: 'Teste', createdAt: haDias(4), externalSubscriptionId: 'mp-pendente-123' },
      AGORA,
    )).toBe('completo');
  });

  it('"Trial" em inglês conta igual (é um dos valores aceitos na criação)', () => {
    expect(testeVencido({ status: 'Trial', createdAt: haDias(30) }, AGORA)).toBe(true);
  });
});

describe('Nunca travar por falta de dado', () => {
  it('sem assinatura nenhuma, acesso completo', () => {
    expect(modoDeAcesso(null, AGORA)).toBe('completo');
    expect(modoDeAcesso(undefined, AGORA)).toBe('completo');
    expect(podeEscrever(null, AGORA)).toBe(true);
  });

  it('teste sem createdAt legível não vence', () => {
    expect(testeVencido({ status: 'Teste' }, AGORA)).toBe(false);
    expect(testeVencido({ status: 'Teste', createdAt: 'ontem' }, AGORA)).toBe(false);
    expect(testeVencido({ status: 'Teste', createdAt: null }, AGORA)).toBe(false);
  });

  it('status desconhecido não tira acesso', () => {
    expect(modoDeAcesso({ status: 'Pendente' }, AGORA)).toBe('completo');
    expect(modoDeAcesso({ status: '' }, AGORA)).toBe('completo');
  });

  it('assinatura criada por webhook (só status e gateway) não trava ninguém', () => {
    // Os webhooks de pagamento gravam com PATCH + updateMask, o que CRIA
    // o documento só com `status` e `gateway` — sem `createdAt`. Foi o
    // caminho real que a revisão encontrou para uma conta ficar sem
    // escrever nada com a tela dizendo "acesso completo".
    expect(modoDeAcesso({ status: 'Teste' }, AGORA)).toBe('completo');
    expect(modoDeAcesso({ status: 'Atrasada' }, AGORA)).toBe('completo');
  });

  it('createdAt vazio não conta como teste vencido', () => {
    // Nas regras do Firestore ''.split('T')[0] é '', e '' < qualquer data
    // é verdadeiro — daria "vencido". Aqui a regra e o TypeScript têm que
    // concordar, senão o servidor fica mais duro que a tela.
    expect(testeVencido({ status: 'Teste', createdAt: '' }, AGORA)).toBe(false);
  });

  it('externalSubscriptionId vazio conta como SEM meio de pagamento', () => {
    // Igual a firestore.rules, que compara com '' em vez de checar a
    // presença da chave.
    expect(testeVencido({ status: 'Teste', createdAt: haDias(30), externalSubscriptionId: '' }, AGORA)).toBe(true);
  });
});

describe('Status definidos pelo admin ou pelo gateway', () => {
  it('Bloqueada, Cancelada (sem período a cumprir) e Suspensa viram somente leitura', () => {
    for (const status of ['Bloqueada', 'Cancelada', 'Suspensa']) {
      expect(modoDeAcesso({ status }, AGORA)).toBe('somente_leitura');
      expect(podeEscrever({ status }, AGORA)).toBe(false);
    }
  });


  it('Atrasada continua escrevendo — atraso de pagamento é aviso, não perda de acesso', () => {
    expect(modoDeAcesso({ status: 'Atrasada' }, AGORA)).toBe('completo');
  });

  it('Ativa escreve, mesmo com cadastro antigo', () => {
    expect(modoDeAcesso({ status: 'Ativa', createdAt: haDias(900) }, AGORA)).toBe('completo');
  });
});

describe('Telas fechadas no modo somente leitura', () => {
  it('Cotações e Consultor Rural IA somem', () => {
    expect(TELAS_SO_PARA_ASSINANTE).toContain('cotacoes');
    expect(TELAS_SO_PARA_ASSINANTE).toContain('consultor-ia');
    expect(telaLiberada('cotacoes', 'somente_leitura')).toBe(false);
    expect(telaLiberada('consultor-ia', 'somente_leitura')).toBe(false);
  });

  it('os dados que o produtor já cadastrou continuam visíveis', () => {
    for (const view of ['dashboard', 'animals', 'pastures', 'inventory', 'reports', 'financeiro-completo']) {
      expect(telaLiberada(view, 'somente_leitura')).toBe(true);
    }
  });

  it('a tela de assinatura precisa continuar aberta, senão não dá pra pagar', () => {
    expect(telaLiberada('minha-assinatura', 'somente_leitura')).toBe(true);
  });

  it('com acesso completo nada é bloqueado', () => {
    expect(telaLiberada('cotacoes', 'completo')).toBe(true);
    expect(telaLiberada('consultor-ia', 'completo')).toBe(true);
  });
});

describe('Fonte de cotação ativa (frigorífico, cooperativa...)', () => {
  it('abre o próprio painel e Cotações mesmo em somente leitura; o resto segue a assinatura', () => {
    expect(telaLiberada('cotacoes', 'somente_leitura', true)).toBe(true);
    expect(telaLiberada('fonte-cotacoes', 'somente_leitura', true)).toBe(true);
    expect(telaLiberada('consultor-ia', 'somente_leitura', true)).toBe(false);
    expect(telaLiberada('cotacoes', 'somente_leitura', false)).toBe(false);
  });

  it('não vê as faixas de assinatura nas telas dela; nas outras, vê', () => {
    expect(mostrarFaixasDeAssinatura('fonte-cotacoes', true)).toBe(false);
    expect(mostrarFaixasDeAssinatura('cotacoes', true)).toBe(false);
    expect(mostrarFaixasDeAssinatura('animals', true)).toBe(true);
    expect(mostrarFaixasDeAssinatura('cotacoes', false)).toBe(true);
    expect(mostrarFaixasDeAssinatura('minha-assinatura', false)).toBe(false);
    expect(mostrarFaixasDeAssinatura('clima', false)).toBe(false);
  });
});

describe('Motivo mostrado ao usuário', () => {
  it('diz o motivo certo em cada caso', () => {
    expect(motivoDoBloqueio({ status: 'Bloqueada' }, AGORA)).toContain('bloqueada');
    expect(motivoDoBloqueio({ status: 'Cancelada' }, AGORA)).toContain('cancelada');
    expect(motivoDoBloqueio({ status: 'Suspensa' }, AGORA)).toContain('suspensa');
    expect(motivoDoBloqueio({ status: 'Teste', createdAt: haDias(DIAS_DE_TESTE + 2) }, AGORA)).toContain('teste terminou');
  });

  it('não inventa motivo quando está tudo certo', () => {
    expect(motivoDoBloqueio({ status: 'Ativa' }, AGORA)).toBeNull();
    expect(motivoDoBloqueio(null, AGORA)).toBeNull();
  });
});

describe('As duas faixas de somente leitura não se contradizem', () => {
  it('administrador do sistema nunca vê "Acesso Limitado"', () => {
    // Visto em produção: cabeçalho com selo ADMIN e, logo abaixo, a
    // faixa dizendo que edições estão desativadas.
    expect(mostrarFaixaDePerfilLimitado('user', true, false)).toBe(false);
    expect(mostrarFaixaDePerfilLimitado('user', true, true)).toBe(false);
  });

  it('não empilha com a faixa de assinatura vencida', () => {
    expect(mostrarFaixaDePerfilLimitado('user', false, true)).toBe(false);
  });

  it('aparece só no caso que ela realmente descreve', () => {
    expect(mostrarFaixaDePerfilLimitado('user', false, false)).toBe(true);
    expect(mostrarFaixaDePerfilLimitado('admin', false, false)).toBe(false);
    expect(mostrarFaixaDePerfilLimitado(null, false, false)).toBe(false);
  });
});

describe('Cancelamento respeita o período já pago', () => {
  it('pagou há 10 dias e cancelou: acesso completo até fechar o mês', () => {
    const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(10), gateway: 'mercadopago' };
    expect(canceladaAindaComAcesso(sub, AGORA)).toBe(true);
    expect(modoDeAcesso(sub, AGORA)).toBe('completo');
    expect(motivoDoBloqueio(sub, AGORA)).toBeNull();
  });

  it('último pagamento há 40 dias: o período acabou, fica somente leitura', () => {
    const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(40), gateway: 'paypal' };
    expect(modoDeAcesso(sub, AGORA)).toBe('somente_leitura');
    expect(motivoDoBloqueio(sub, AGORA)).toBe('Sua assinatura foi cancelada.');
  });

  it('Stripe: vale o fim do período da fatura, quando é mais longo', () => {
    const fim = new Date(Date.parse(AGORA) + 20 * 86_400_000).toISOString();
    const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(40), gateway: 'stripe', currentPeriodEnd: fim };
    expect(modoDeAcesso(sub, AGORA)).toBe('completo');
  });

  it('Mercado Pago: currentPeriodEnd (fim da assinatura inteira) é ignorado', () => {
    // O webhook grava ali auto_recurring.end_date, que pode estar a anos.
    const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(40), gateway: 'mercadopago', currentPeriodEnd: '2031-01-01T00:00:00.000Z' };
    expect(modoDeAcesso(sub, AGORA)).toBe('somente_leitura');
  });

  it('cancelou no meio do teste: fica com o resto do teste', () => {
    expect(modoDeAcesso({ status: 'Cancelada', createdAt: haDias(4) }, AGORA)).toBe('completo');
    expect(modoDeAcesso({ status: 'Cancelada', createdAt: haDias(DIAS_DE_TESTE + 1) }, AGORA)).toBe('somente_leitura');
  });

  it('só Cancelada ganha o período: Suspensa e Bloqueada continuam somente leitura', () => {
    for (const status of ['Suspensa', 'Bloqueada']) {
      expect(modoDeAcesso({ status, createdAt: haDias(200), lastPaymentDate: haDias(5) }, AGORA)).toBe('somente_leitura');
    }
  });

  it('cancelamento pelo admin, ou de conta que já estava suspensa, não devolve o período', () => {
    for (const canceledBy of ['admin', 'usuario_sem_periodo']) {
      const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(5), canceledBy };
      expect(modoDeAcesso(sub, AGORA)).toBe('somente_leitura');
    }
  });

  it('cancelamento feito direto no site do gateway (sem canceledBy) mantém o período', () => {
    const sub = { status: 'Cancelada', createdAt: haDias(200), lastPaymentDate: haDias(5), gateway: 'paypal' };
    expect(modoDeAcesso(sub, AGORA)).toBe('completo');
  });

  it('o fim calculado é o MAIOR dos candidatos', () => {
    const sub = { status: 'Cancelada', createdAt: haDias(2), lastPaymentDate: haDias(25) };
    const fim = fimDoAcessoAposCancelamento(sub)!;
    // pagamento +1 mês ≈ daqui a 5-6 dias; teste = daqui a 8 dias
    expect(fim).toBe(Date.parse(haDias(2)) + DIAS_DE_TESTE * 86_400_000);
  });
});
