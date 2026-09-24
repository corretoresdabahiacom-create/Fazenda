import { describe, it, expect } from 'vitest';
import { prepararContextoIA } from './contextoConsultor';

describe('prepararContextoIA', () => {
  it('retira arquivos e textos longos, mantém o resto', () => {
    const r = prepararContextoIA({
      documents: [{ title: 'CCIR', expirationDate: '2026-10-01', fileUrl: 'data:application/pdf;base64,AAAA' }],
      inventory: [{ name: 'Sal', notes: 'x'.repeat(1000), quantity: 3 }],
      weather: null,
    });
    expect(r?.cortado).toBe(false);
    expect(r?.contexto).toEqual({
      documents: [{ title: 'CCIR', expirationDate: '2026-10-01' }],
      inventory: [{ name: 'Sal', quantity: 3 }],
      weather: null,
    });
  });

  it('encurta as listas quando passa do limite e avisa', () => {
    const muitos = Array.from({ length: 500 }, (_, i) => ({ id: String(i), nome: 'animal ' + i }));
    const r = prepararContextoIA({ individualAnimals: muitos }, 3000);
    expect(r?.cortado).toBe(true);
    const lista = r!.contexto.individualAnimals as { id: string }[];
    expect(JSON.stringify(r!.contexto).length).toBeLessThanOrEqual(3000);
    expect(lista[lista.length - 1].id).toBe('499');
  });

  it('devolve null se nem encurtando cabe', () => {
    expect(prepararContextoIA({ a: 'x'.repeat(300) }, 100)).toBeNull();
  });
});
