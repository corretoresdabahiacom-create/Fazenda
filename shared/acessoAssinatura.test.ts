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
} from './acessoAssinatura';

const AGORA = '2026-09-22T12:00:00.000Z';
const haDias = (n: number) => new Date(Date.parse(AGORA) - n * 86_400_000).toISOString();

describe('Teste grátis', () => {
  it('dentro dos 10 dias, acesso completo', () => {
    expect(modoDeAcesso({ status: 'Teste', createdAt: haDias(9) }, AGORA)).toBe('completo');
  });

  it('no 10º dia já vence', () => {
    expect(testeVencido({ status: 'Teste', createdAt: haDias(DIAS_DE_TESTE) }, AGORA)).toBe(true);
    expect(modoDeAcesso({ status: 'Teste', createdAt: haDias(10) }, AGORA)).toBe('somente_leitura');
  });

  it('com meio de pagamento cadastrado, quem manda é o gateway', () => {
    // O webhook do gateway é que define o status; o app não vence o teste
    // por conta própria de quem já pôs cartão.
    expect(modoDeAcesso(
      { status: 'Teste', createdAt: haDias(60), externalSubscriptionId: 'I-ABC123' },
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
  it('Bloqueada, Cancelada e Suspensa viram somente leitura', () => {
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

describe('Motivo mostrado ao usuário', () => {
  it('diz o motivo certo em cada caso', () => {
    expect(motivoDoBloqueio({ status: 'Bloqueada' }, AGORA)).toContain('bloqueada');
    expect(motivoDoBloqueio({ status: 'Cancelada' }, AGORA)).toContain('cancelada');
    expect(motivoDoBloqueio({ status: 'Suspensa' }, AGORA)).toContain('suspensa');
    expect(motivoDoBloqueio({ status: 'Teste', createdAt: haDias(12) }, AGORA)).toContain('teste terminou');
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
