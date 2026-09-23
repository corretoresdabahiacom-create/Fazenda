import { describe, it, expect } from 'vitest';
import { proximoLembrete, textoDoLembrete, MAX_LEMBRETES } from './lembretePagamento';

const AGORA = '2026-09-23T12:00:00.000Z';
const haDias = (n: number) => new Date(Date.parse(AGORA) - n * 86_400_000).toISOString();

describe('Lembrete de pagamento', () => {
  it('teste vencido sem pagamento: primeiro lembrete', () => {
    expect(proximoLembrete({ status: 'Teste', createdAt: haDias(11) }, AGORA)).toBe(1);
  });

  it('checkout aberto e abandonado também recebe (era o caso que ficava livre para sempre)', () => {
    const sub = { status: 'Teste', createdAt: haDias(15), externalSubscriptionId: 'mp-pend', checkoutPendente: { id: 'mp-pend' } };
    expect(proximoLembrete(sub, AGORA)).toBe(1);
    expect(textoDoLembrete(sub, 1).mensagem).toContain('pagamento não foi confirmado');
  });

  it('ainda dentro dos 10 dias: nada', () => {
    expect(proximoLembrete({ status: 'Teste', createdAt: haDias(5) }, AGORA)).toBeNull();
  });

  it('quem pagou (Ativa) ou foi cancelado não recebe', () => {
    expect(proximoLembrete({ status: 'Ativa', createdAt: haDias(90) }, AGORA)).toBeNull();
    expect(proximoLembrete({ status: 'Cancelada', createdAt: haDias(90) }, AGORA)).toBeNull();
  });

  it('conta que venceu há muito tempo não recebe (evita spam na primeira execução)', () => {
    expect(proximoLembrete({ status: 'Teste', createdAt: haDias(400) }, AGORA)).toBeNull();
  });

  it('título diz a verdade: sem checkout aberto, fala de teste, não de pagamento', () => {
    expect(textoDoLembrete({ status: 'Teste' }, 1).titulo).toBe('Seu teste do Agro Gestão terminou');
  });

  it('respeita o intervalo de 7 dias e o máximo de lembretes', () => {
    const base = { status: 'Teste', createdAt: haDias(25) };
    expect(proximoLembrete({ ...base, lembretePagamentoEnviados: 1, lembretePagamentoUltimoEm: haDias(3) }, AGORA)).toBeNull();
    expect(proximoLembrete({ ...base, lembretePagamentoEnviados: 1, lembretePagamentoUltimoEm: haDias(8) }, AGORA)).toBe(2);
    expect(proximoLembrete({ ...base, lembretePagamentoEnviados: MAX_LEMBRETES, lembretePagamentoUltimoEm: haDias(30) }, AGORA)).toBeNull();
  });
});
