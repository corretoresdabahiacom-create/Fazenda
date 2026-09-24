import { describe, it, expect, vi, afterEach } from 'vitest';
import { compressImageIfNeeded, ImagemIlegivelError, pareceHeic, proximaEscala } from './imageCompression';

// O ambiente de teste é Node (sem DOM): simula só o necessário — uma
// <img> com o tamanho da foto e um canvas cujo JPEG pesa proporcional à
// área (modelo pessimista: foto de pasto/gado tem muito detalhe).
function simularNavegador(largura: number, altura: number, opcoes: { bytesPorPixel?: number; falhaDecode?: boolean } = {}) {
  const { bytesPorPixel = 0.6, falhaDecode = false } = opcoes;
  const canvasCriados: { width: number; height: number }[] = [];
  class FakeImage {
    naturalWidth = largura; naturalHeight = altura; width = largura; height = altura;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_v: string) { setTimeout(() => (falhaDecode ? this.onerror?.() : this.onload?.()), 0); }
  }
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', {
    createElement: () => {
      const canvas = {
        width: 0, height: 0,
        getContext: () => ({ fillStyle: '', fillRect: () => {}, drawImage: () => {} }),
        toBlob: (cb: (b: Blob | null) => void, _tipo: string, qualidade: number) => {
          const bytes = Math.round(canvas.width * canvas.height * bytesPorPixel * (qualidade / 0.82));
          cb(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
        },
      };
      canvasCriados.push(canvas);
      return canvas;
    },
  });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fake');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return canvasCriados;
}

function fotoFalsa(nome: string, tipo: string, bytes: number) {
  return new File([new Uint8Array(bytes)], nome, { type: tipo });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('compressImageIfNeeded', () => {
  it.each([
    ['12 MP', 4000, 3000],
    ['48 MP', 8000, 6000],
    ['200 MP', 16320, 12240],
  ])('foto de celular de %s cabe no limite de 650 KB', async (_nome, w, h) => {
    simularNavegador(w, h);
    const saida = await compressImageIfNeeded(fotoFalsa('IMG_0001.JPG', 'image/jpeg', 15_000_000));
    expect(saida.type).toBe('image/jpeg');
    expect(saida.size).toBeLessThanOrEqual(650_000);
    expect(saida.name).toBe('IMG_0001.jpg');
  });

  it('nunca desenha um canvas maior que maxLado (limite do iPhone)', async () => {
    const canvases = simularNavegador(8000, 6000);
    await compressImageIfNeeded(fotoFalsa('a.jpg', 'image/jpeg', 20_000_000), 2_000_000, { maxLado: 2048 });
    const maior = Math.max(...canvases.map(c => Math.max(c.width, c.height)));
    // o canvas é zerado no fim; o que importa é o maior tamanho usado
    expect(maior).toBeLessThanOrEqual(2048);
  });

  it('arquivo pequeno e não-imagem passam direto', async () => {
    const pequeno = fotoFalsa('a.jpg', 'image/jpeg', 1000);
    expect(await compressImageIfNeeded(pequeno)).toBe(pequeno);
    const pdf = fotoFalsa('a.pdf', 'application/pdf', 5_000_000);
    expect(await compressImageIfNeeded(pdf)).toBe(pdf);
  });

  it('sempreConverter transforma até foto pequena em JPEG', async () => {
    simularNavegador(800, 600);
    const saida = await compressImageIfNeeded(fotoFalsa('a.png', 'image/png', 1000), 2_000_000, { sempreConverter: true });
    expect(saida.type).toBe('image/jpeg');
  });

  it('HEIC que o navegador não abre vira erro claro (não falha em silêncio)', async () => {
    simularNavegador(4000, 3000, { falhaDecode: true });
    const heic = fotoFalsa('IMG_0002.HEIC', '', 3_000_000);
    await expect(compressImageIfNeeded(heic, 2_000_000, { sempreConverter: true })).rejects.toBeInstanceOf(ImagemIlegivelError);
    await expect(compressImageIfNeeded(heic, 2_000_000, { sempreConverter: true })).rejects.toMatchObject({ pareceHeic: true });
  });
});

describe('auxiliares', () => {
  it('reconhece HEIC pelo tipo ou pela extensão', () => {
    expect(pareceHeic({ type: 'image/heic', name: 'x' })).toBe(true);
    expect(pareceHeic({ type: '', name: 'IMG.HEIF' })).toBe(true);
    expect(pareceHeic({ type: 'image/jpeg', name: 'a.jpg' })).toBe(false);
  });

  it('proximaEscala encolhe na proporção do excesso, com limites', () => {
    expect(proximaEscala(1, 4 * 650_000, 650_000)).toBeCloseTo(0.45, 2); // sqrt(1/4)*0.9
    expect(proximaEscala(1, 650_001, 650_000)).toBe(0.85); // sempre encolhe pelo menos 15%
    expect(proximaEscala(1, 100 * 650_000, 650_000)).toBe(0.3); // nunca mais que 70%
    expect(proximaEscala(1, null, 650_000)).toBe(0.7); // toBlob nulo
  });
});
