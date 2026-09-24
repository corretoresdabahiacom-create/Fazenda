import { respostaSeLimiteIA } from './_limiteIA';
import { requireUser } from './_googleAuth';
import { analyzeImage, AIUnavailableError } from "./aiClient";

interface Env {
  AI_LIMITE_DIARIO?: string;
  FIREBASE_PROJECT_ID?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GROQ_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  POLLINATIONS_API_KEY?: string;
  HUGGINGFACE_API_KEY?: string;
  KREA_API_KEY?: string;
  SEGMIND_API_KEY?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { request, env } = context;
    // Só usuários logados (ou só admin) — sem isso, qualquer pessoa na
    // internet podia chamar este endpoint e gastar a cota paga das APIs.
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    const { image } = await request.json() as { image?: string };
    
    if (!image) {
      return new Response(JSON.stringify({ error: "Nenhuma foto enviada." }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    // Limite de tamanho (~6 MB de imagem) — evita custo alto por chamada.
    if (typeof image !== "string" || image.length > 8_000_000) {
      return new Response(JSON.stringify({ error: "Imagem grande demais. Use uma foto menor." }), {
        status: 413,
        headers: { "Content-Type": "application/json" }
      });
    }
    // O app sempre manda JPEG (a foto é convertida no aparelho). Outro
    // formato (ex.: HEIC) seria recusado por parte das IAs — melhor avisar.
    if (!formatoDeImagemAceito(image)) {
      return new Response(JSON.stringify({ error: "Formato de foto não aceito. Envie JPG ou PNG." }), {
        status: 415,
        headers: { "Content-Type": "application/json" }
      });
    }

    // Limite diário por usuário (cota paga da IA): ver _limiteIA.ts.
    // Contado só depois de validar o pedido: pedido recusado não gasta uso.
    const excesso = await respostaSeLimiteIA(auth, env);
    if (excesso) return excesso;

    const prompt = `Perform a high-precision veterinary and zootechnical analysis of the cattle visible in the image.
1. Count exactly every head of cattle visible.
2. Identify specific breed/genetics (e.g., Nelore, Brahman, Angus, Cruzamento Industrial).
3. Estimate average live weight (PV) in kg using Body Condition Score (BCS 1-9) indicators visible (ribs, hips, muscle definition).
4. Provide a confidence score (0-100%).
5. Provide technicalDetails summarizing your physiological analysis, in Portuguese.
6. Only report what you can see in THIS image. If no cattle are visible, return "quantity": 0. If a field cannot be determined from the image, return null for it — never guess or copy example values.

Format your response strictly as a JSON object with these fields (types only, not example values):
{
  "quantity": number,
  "type": "string",
  "estimatedWeight": number,
  "confidence": number,
  "technicalDetails": "string"
}`;

    // Não existe mais "resposta modelo" com números prontos (antes havia
    // um objeto com 15 cabeças Nelore, 420 kg e 85% — dado inventado). A
    // análise por foto não tem reserva: se nenhuma IA com visão responder,
    // analyzeImage lança AIUnavailableError (503). O parâmetro fica vazio.
    const parsedResult = await analyzeImage(image, prompt, '', env);

    const validado = validarAnaliseAnimais(parsedResult);
    if ('error' in validado) {
      return new Response(JSON.stringify(validado), {
        status: 422,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify(validado), {
      headers: { "Content-Type": "application/json" }
    });
  } catch (error: any) {
    console.error("Animal Analysis Error:", error);
    if (error instanceof AIUnavailableError) {
      return new Response(JSON.stringify({ error: "A análise por foto está indisponível no momento (nenhum serviço de IA respondeu). Tente novamente mais tarde." }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ error: "Não foi possível analisar a foto agora. Tente novamente." }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
};

/** Data URL de imagem num formato que todas as IAs de visão aceitam (ou base64 puro, de versões antigas do app). */
function formatoDeImagemAceito(image: string): boolean {
  if (!image.startsWith('data:')) return true;
  return /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(image);
}

/**
 * Confere a resposta da IA antes de ela chegar à tela. Sem contagem válida
 * não há resultado (422 com {error}, como calculate-pasture-capacity) — o
 * app não preenche nada. Peso, raça e confiança fora de faixa ou ausentes
 * são DESCARTADOS (ficam em branco para o produtor preencher), nunca
 * trocados por um valor padrão.
 */
export function validarAnaliseAnimais(r: any):
  | { error: string }
  | { quantity: number; type?: string; estimatedWeight?: number; confidence?: number; technicalDetails?: string } {
  // Só aceita número de verdade (ou texto numérico) — null, "", true... = ausente.
  const numero = (v: unknown): number | undefined => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  };
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const qtdBruta = numero(r?.quantity);
  if (qtdBruta === undefined) {
    return { error: 'A resposta da IA veio incompleta e foi descartada. Tente outra foto ou preencha manualmente.' };
  }
  const quantity = Math.round(qtdBruta);
  if (quantity < 1) {
    return { error: 'A IA não encontrou bovinos nesta foto. Tente uma foto mais próxima do lote.' };
  }
  if (quantity > 5000) {
    return { error: 'A contagem da IA veio fora da faixa plausível e foi descartada. Preencha manualmente.' };
  }
  const peso = numero(r?.estimatedWeight);
  const confianca = numero(r?.confidence);
  return {
    quantity,
    type: texto(r?.type),
    // Bovino de 20 kg (bezerro recém-nascido) a 1.500 kg (touro pesado).
    estimatedWeight: peso !== undefined && peso >= 20 && peso <= 1500 ? peso : undefined,
    confidence: confianca !== undefined && confianca >= 0 && confianca <= 100 ? confianca : undefined,
    technicalDetails: texto(r?.technicalDetails),
  };
}
