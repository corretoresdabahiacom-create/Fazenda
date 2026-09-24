import { describe, it, expect } from 'vitest';
import { inssEmpregado, fgtsMensal, mesesTrabalhadosNoAno, decimoTerceiroProporcional, feriasComTerco } from './trabalhista';

describe('INSS 2026 (progressivo)', () => {
  it('salário mínimo: 7,5%', () => {
    expect(inssEmpregado(1621, 2026)?.valor).toBe(121.58);
  });
  it('R$ 3.000,00 cruza três faixas', () => {
    // 1621×7,5% + (2902,84−1621)×9% + (3000−2902,84)×12%
    const esperado = Math.round((1621 * 0.075 + (2902.84 - 1621) * 0.09 + (3000 - 2902.84) * 0.12) * 100) / 100;
    expect(inssEmpregado(3000, 2026)?.valor).toBe(esperado);
  });
  it('meio centavo arredonda para cima', () => {
    expect(inssEmpregado(1696, 2026)?.valor).toBe(128.33); // 121,575 + 6,75 = 128,325
    expect(decimoTerceiroProporcional(1500.27, 10)).toBe(1250.23); // 1250,225
  });
  it('acima do teto paga só até o teto', () => {
    expect(inssEmpregado(20000, 2026)?.valor).toBe(inssEmpregado(8475.55, 2026)?.valor);
  });
  it('sem tabela para o ano: não calcula', () => {
    expect(inssEmpregado(3000, 2027)).toBeNull();
    expect(inssEmpregado(3000, 2025)).toBeNull();
  });
});

describe('FGTS, 13º e férias', () => {
  it('FGTS 8%', () => { expect(fgtsMensal(2000)).toBe(160); });
  it('meses com 15 dias ou mais', () => {
    expect(mesesTrabalhadosNoAno('2026-03-17', '2026-12-31')).toBe(10); // março tem 15 dias (17 a 31) + abr–dez
    expect(mesesTrabalhadosNoAno('2026-03-18', '2026-12-31')).toBe(9); // março só 14 dias: abr–dez
    expect(mesesTrabalhadosNoAno('2020-01-10', '2026-06-10')).toBe(5); // jun só 10 dias
    expect(mesesTrabalhadosNoAno('2027-01-01', '2026-06-10')).toBe(0);
  });
  it('13º proporcional e férias com 1/3', () => {
    expect(decimoTerceiroProporcional(2400, 6)).toBe(1200);
    expect(feriasComTerco(3000)).toBe(4000);
  });
});
