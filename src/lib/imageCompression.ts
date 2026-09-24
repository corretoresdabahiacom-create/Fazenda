/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Comprime imagens no navegador antes de enviar, pra caber num limite
// pequeno (o arquivo fica guardado como texto dentro do próprio Firestore,
// sem custo, sem precisar do Firebase Storage — que hoje exige o plano
// pago Blaze mesmo dentro da faixa gratuita). PDFs e outros tipos não são
// comprimidos aqui — só verificados quanto ao tamanho na hora de salvar.

/** O navegador não conseguiu abrir a foto (ex.: HEIC do iPhone no Chrome/Windows). */
export class ImagemIlegivelError extends Error {
  constructor(public readonly pareceHeic: boolean) {
    super(pareceHeic
      ? 'Foto em formato HEIC que este navegador não consegue abrir.'
      : 'Não foi possível abrir esta imagem.');
    this.name = 'ImagemIlegivelError';
  }
}

export interface OpcoesCompressao {
  /** Maior lado permitido, em pixels. Padrão 4096: acima disso o canvas do
   *  Safari/iPhone (limite de ~16,7 MP) sai em branco ou nulo. */
  maxLado?: number;
  /** Converte para JPEG mesmo se já couber no limite (ex.: HEIC/PNG pequeno
   *  que a IA não aceita). Também passa a reconhecer HEIC sem "type". */
  sempreConverter?: boolean;
}

/** HEIC/HEIF (padrão das fotos do iPhone) — alguns navegadores entregam o arquivo sem "type". */
export function pareceHeic(file: { type: string; name: string }): boolean {
  return /hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
}

/** Qual escala tentar depois de um JPEG grande demais: proporcional ao
 *  excesso (o tamanho cai ~ com a área), com folga de 10%, sem encolher
 *  mais que 70% nem menos que 15% por passo. */
export function proximaEscala(escalaAtual: number, bytesObtidos: number | null, maxBytes: number): number {
  const fator = bytesObtidos && bytesObtidos > 0 ? Math.sqrt(maxBytes / bytesObtidos) * 0.9 : 0.7;
  return escalaAtual * Math.min(0.85, Math.max(0.3, fator));
}

const MENOR_LADO_ACEITAVEL = 320; // abaixo disso a foto não serve pra nada

export async function compressImageIfNeeded(file: File, maxBytes = 650_000, opcoes: OpcoesCompressao = {}): Promise<File> {
  const { maxLado = 4096, sempreConverter = false } = opcoes;
  const ehImagem = file.type.startsWith('image/') || (sempreConverter && pareceHeic(file));
  if (!ehImagem) return file;
  if (!sempreConverter && file.size <= maxBytes) return file;

  const imgUrl = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    let img: HTMLImageElement;
    try {
      img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode'));
        el.src = imgUrl;
      });
    } catch {
      throw new ImagemIlegivelError(pareceHeic(file));
    }

    const largura = img.naturalWidth || img.width;
    const altura = img.naturalHeight || img.height;
    if (!largura || !altura) throw new ImagemIlegivelError(pareceHeic(file));
    const maiorLado = Math.max(largura, altura);

    // Antes: começava no tamanho original (uma foto de 48 MP estourava o
    // canvas do iPhone) e só tinha 6 tentativas, reduzindo 20% por vez —
    // fotos de 12 a 48 MP não chegavam no limite e voltavam sem comprimir.
    // Agora já começa no máximo de `maxLado` e cada nova tentativa encolhe
    // na proporção do que faltou.
    let escala = Math.min(1, maxLado / maiorLado);
    for (let tentativa = 0; tentativa < 10; tentativa++) {
      canvas.width = Math.max(1, Math.round(largura * escala));
      canvas.height = Math.max(1, Math.round(altura * escala));
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      // Fundo branco: JPEG não tem transparência (PNG transparente virava preto).
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      let ultimo: Blob | null = null;
      for (const qualidade of [0.82, 0.65]) {
        ultimo = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', qualidade));
        if (ultimo && ultimo.size <= maxBytes) {
          const nome = /\.\w+$/.test(file.name) ? file.name.replace(/\.\w+$/, '.jpg') : `${file.name || 'foto'}.jpg`;
          return new File([ultimo], nome, { type: 'image/jpeg' });
        }
      }

      escala = proximaEscala(escala, ultimo ? ultimo.size : null, maxBytes);
      if (maiorLado * escala < MENOR_LADO_ACEITAVEL) break;
    }
    return file; // não conseguiu comprimir o suficiente — deixa a checagem de tamanho avisar
  } finally {
    URL.revokeObjectURL(imgUrl);
    // Libera a memória do canvas já (no iPhone ela demora a ser devolvida).
    canvas.width = 0;
    canvas.height = 0;
  }
}

// Converte um arquivo em base64 (data URL), pronto para guardar direto no
// Firestore.
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
