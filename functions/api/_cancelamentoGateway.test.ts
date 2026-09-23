import { describe, it, expect } from 'vitest';
import { gatewayDoId, idsDaConta, anterioresAposTroca } from './_cancelamentoGateway';

describe('Cancelamento alcança todas as assinaturas da conta', () => {
  it('gateway pelo formato do id, não pelo campo "gateway"', () => {
    expect(gatewayDoId('sub_1Abc')).toBe('stripe');
    expect(gatewayDoId('I-8H2K')).toBe('paypal');
    expect(gatewayDoId('2c9380848f1a')).toBe('mercadopago');
  });

  it('junta o id atual e os anteriores, sem repetir', () => {
    expect(idsDaConta({ externalSubscriptionId: 'sub_B', assinaturasAnteriores: ['mp1', 'sub_B', ''] }))
      .toEqual(['sub_B', 'mp1']);
    expect(idsDaConta({})).toEqual([]);
  });

  it('troca de assinatura registra a antiga (e só registra — não cancela nada)', () => {
    expect(anterioresAposTroca({ externalSubscriptionId: 'mp1' }, 'sub_B')).toEqual(['mp1']);
    expect(anterioresAposTroca({ externalSubscriptionId: 'sub_B', assinaturasAnteriores: ['mp1'] }, 'sub_B')).toBeUndefined();
    expect(anterioresAposTroca({ externalSubscriptionId: 'sub_B' }, 'sub_B')).toBeUndefined();
    expect(anterioresAposTroca(null, 'sub_B')).toBeUndefined();
  });
});
