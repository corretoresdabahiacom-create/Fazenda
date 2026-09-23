import { describe, it, expect } from 'vitest';
import { pagamentoAnteriorAoCancelamento, canceladoPorNoGateway } from './_webhookUtil';

describe('Reenvio de pagamento antigo não desfaz cancelamento', () => {
  const cancelada = { status: 'Cancelada', canceledAt: '2026-09-23T10:00:00.000Z' };

  it('pagamento de antes do cancelamento é ignorado', () => {
    expect(pagamentoAnteriorAoCancelamento(cancelada, '2026-09-01T12:00:00.000Z')).toBe(true);
    // fuso local do Mercado Pago
    expect(pagamentoAnteriorAoCancelamento(cancelada, '2026-09-23T06:00:00.000-04:00')).toBe(true);
  });

  it('pagamento novo, depois do cancelamento, segue normal', () => {
    expect(pagamentoAnteriorAoCancelamento(cancelada, '2026-10-01T12:00:00.000Z')).toBe(false);
  });

  it('conta não cancelada, ou datas ilegíveis: não interfere', () => {
    expect(pagamentoAnteriorAoCancelamento({ status: 'Ativa' }, '2026-09-01')).toBe(false);
    expect(pagamentoAnteriorAoCancelamento({ status: 'Cancelada' }, '2026-09-01')).toBe(false);
    expect(pagamentoAnteriorAoCancelamento(cancelada, undefined)).toBe(false);
    expect(pagamentoAnteriorAoCancelamento(null, '2026-09-01')).toBe(false);
  });
});

describe('Cancelamento avisado pelo gateway', () => {
  it('conta suspensa ou bloqueada não ganha o período', () => {
    expect(canceladoPorNoGateway({ status: 'Suspensa' })).toBe('usuario_sem_periodo');
    expect(canceladoPorNoGateway({ status: 'Bloqueada' })).toBe('usuario_sem_periodo');
  });
  it('conta ativa ganha o período e apaga um "admin" antigo', () => {
    expect(canceladoPorNoGateway({ status: 'Ativa', canceledBy: 'admin' })).toBe('user');
  });
  it('já cancelada no app: não mexe', () => {
    expect(canceladoPorNoGateway({ status: 'Cancelada', canceledBy: 'user' })).toBeUndefined();
  });
});
