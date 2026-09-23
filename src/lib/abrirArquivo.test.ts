import { describe, it, expect } from 'vitest';
import { tipoDoDataUrl, dataUrlParaBlob } from './abrirArquivo';

describe('arquivo anexado (data: URL)', () => {
  it('lê o tipo e decodifica o base64', async () => {
    const url = 'data:application/pdf;base64,' + btoa('%PDF-1.4 teste');
    expect(tipoDoDataUrl(url)).toBe('application/pdf');
    const blob = dataUrlParaBlob(url)!;
    expect(blob.type).toBe('application/pdf');
    expect(await blob.text()).toBe('%PDF-1.4 teste');
  });
  it('HTML e SVG nunca viram tipo abrível (vão como download)', () => {
    expect(dataUrlParaBlob('data:text/html;base64,' + btoa('<script>x</script>'))!.type).toBe('application/octet-stream');
    expect(dataUrlParaBlob('data:image/svg+xml;base64,' + btoa('<svg/>'))!.type).toBe('application/octet-stream');
  });
  it('recusa o que não é data: válido', () => {
    expect(dataUrlParaBlob('javascript:alert(1)')).toBeNull();
    expect(dataUrlParaBlob('data:application/pdf;base64,@@@')).toBeNull();
  });
});
