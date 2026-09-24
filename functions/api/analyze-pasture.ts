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

    const prompt = `Perform a high-precision, surgical agrostological analysis of the pasture image.
1. Identify specific grass species (e.g., Brachiaria brizantha cv. Marandu, Panicum maximum cv. Mombaça, Cynodon dactylon).
2. Estimate average height (cm) and quality (e.g., Alto, Médio, Baixo).
3. Determine if the pasture is at the 'Interrupt' point (ideal entry) of cattle (isGoodToPutCattle: boolean) or 'Residual' point (exit) (isTimeToTakeOutCattle: boolean).
4. List specific nutrients or soil minerals indicated by leaf coloration.
5. Estimate crudeProtein (Proteína Bruta, e.g., "9.5%") and ndt (Nutrientes Digestíveis Totais, e.g., "58%").
6. Provide recommendedAnimalSize (e.g., "Recria", "Engorda", "Vacas Lactantes").
7. Highlight objective (e.g., "Pastejo rotacionado semi-intensivo").
8. Provide a detailed technicalJustification in Portuguese, based only on what is visible.
9. Confidence score (0-100%).
10. Only report what you can see in THIS image. If the image does not show a pasture, return "grassType": null. If a field cannot be determined from the image, return null for it — never guess or copy the example values above.

Format your response strictly as a JSON object with these fields (types only, not example values):
{
  "grassType": "string",
  "heightCm": number,
  "quality": "string",
  "isGoodToPutCattle": boolean,
  "isTimeToTakeOutCattle": boolean,
  "nutrients": ["string"],
  "crudeProtein": "string",
  "ndt": "string",
  "recommendedAnimalSize": "string",
  "objective": "string",
  "technicalJustification": "string",
  "confidence": number
}`;

    // Não existe mais "resposta modelo" com valores prontos (antes havia
    // um objeto com Marandu, 28 cm, PB 9,8% e 90% — dado inventado). A
    // análise por foto não tem reserva: se nenhuma IA com visão responder,
    // analyzeImage lança AIUnavailableError (503). O parâmetro fica vazio.
    const parsedResult = await analyzeImage(image, prompt, '', env);

    const validado = validarAnalisePasto(parsedResult);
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
    console.error("Pasture Analysis Error:", error);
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
 * Confere a resposta da IA antes de ela chegar à tela. Sem o capim
 * identificado não há resultado (422 com {error}) — o app não preenche
 * nada. Os demais campos, se ausentes ou fora de faixa, são DESCARTADOS
 * (a tela mostra "—"), nunca trocados por um valor padrão.
 */
export function validarAnalisePasto(r: any): { error: string } | Record<string, unknown> {
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const numero = (v: unknown): number | undefined => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : undefined;
  };
  const booleano = (v: unknown) => (typeof v === 'boolean' ? v : undefined);

  const grassType = texto(r?.grassType);
  if (!grassType) {
    return { error: 'A IA não identificou o capim nesta foto e o resultado foi descartado. Tente outra foto do pasto.' };
  }
  const altura = numero(r?.heightCm);
  const confianca = numero(r?.confidence);
  const nutrients = Array.isArray(r?.nutrients)
    ? r.nutrients.map(texto).filter((n: string | undefined): n is string => !!n)
    : undefined;
  return {
    grassType,
    // Capim de 0 a 4 m (capim-elefante chega perto disso).
    heightCm: altura !== undefined && altura > 0 && altura <= 400 ? altura : undefined,
    quality: texto(r?.quality),
    isGoodToPutCattle: booleano(r?.isGoodToPutCattle),
    isTimeToTakeOutCattle: booleano(r?.isTimeToTakeOutCattle),
    nutrients: nutrients && nutrients.length > 0 ? nutrients : undefined,
    crudeProtein: texto(r?.crudeProtein),
    ndt: texto(r?.ndt),
    recommendedAnimalSize: texto(r?.recommendedAnimalSize),
    objective: texto(r?.objective),
    technicalJustification: texto(r?.technicalJustification),
    confidence: confianca !== undefined && confianca >= 0 && confianca <= 100 ? confianca : undefined,
  };
}
