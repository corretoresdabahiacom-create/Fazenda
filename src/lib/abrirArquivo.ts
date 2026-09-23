/**
 * Abre (ou baixa) o arquivo anexado a um documento.
 *
 * O arquivo é guardado no próprio registro como "data:<tipo>;base64,...".
 * Antes o link passava por safeUrl(), que só aceita http/https, e o botão
 * "Abrir arquivo" ficava sem destino: o arquivo nunca abria.
 *
 * Segurança: só PDF e imagens comuns abrem numa aba. Qualquer outro tipo
 * (HTML, SVG, etc.) é BAIXADO, nunca aberto — um HTML aberto a partir do
 * app rodaria com a identidade do app.
 */
import { safeUrl } from './safeUrl';

const ABRE_NA_ABA = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export function tipoDoDataUrl(url: string): string | null {
  const m = /^data:([^;,]+)(;[^,]*)?,/i.exec(url);
  return m ? m[1].toLowerCase() : null;
}

export function dataUrlParaBlob(url: string): Blob | null {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/is.exec(url);
  if (!m) return null;
  const tipo = (m[1] || 'application/octet-stream').toLowerCase();
  const ehBase64 = /;base64/i.test(m[2] || '');
  try {
    if (ehBase64) {
      const bin = atob(m[3]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Blob([bytes], { type: ABRE_NA_ABA.has(tipo) ? tipo : 'application/octet-stream' });
    }
    return new Blob([decodeURIComponent(m[3])], { type: ABRE_NA_ABA.has(tipo) ? tipo : 'application/octet-stream' });
  } catch {
    return null;
  }
}

/** Devolve false quando não havia como abrir (a tela mostra o aviso). */
export function abrirArquivo(url: string | undefined, nomeArquivo?: string): boolean {
  if (!url) return false;
  const http = safeUrl(url);
  if (http) {
    window.open(http, '_blank', 'noopener,noreferrer');
    return true;
  }
  if (!/^data:/i.test(url)) return false;

  const blob = dataUrlParaBlob(url);
  if (!blob) return false;
  const objeto = URL.createObjectURL(blob);
  const tipo = tipoDoDataUrl(url) || '';
  const abriu = ABRE_NA_ABA.has(tipo) ? window.open(objeto, '_blank') : null;
  if (!abriu) {
    // Tipo que não abre na aba, ou navegador bloqueou a aba: baixa.
    const a = document.createElement('a');
    a.href = objeto;
    a.download = nomeArquivo || 'documento';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  // Tempo para a aba/download pegar o arquivo antes de liberar a memória.
  setTimeout(() => URL.revokeObjectURL(objeto), 60_000);
  return true;
}
