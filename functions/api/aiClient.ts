/**
 * Universal AI Fallback Client for Cloudflare Workers / Pages
 * Supports: Gemini, ChatGPT (OpenAI), Claude (Anthropic), Deepseek, Groq, Mistral, Pollinations, Huggingface, Krea, Segmind
 * Order of attempt: Gemini -> ChatGPT -> Claude -> Deepseek -> Groq -> Mistral -> Pollinations -> Huggingface -> Krea -> Segmind
 */

// Helper to sanitize and parse JSON response from any model
export function parseJSONResponse(text: string): any {
  let cleaned = text.trim();
  // Remove markdown code block wraps if present
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```json\s*/i, "");
    cleaned = cleaned.replace(/^```\s*/, "");
    cleaned = cleaned.split("```")[0].trim();
  }
  
  // Find first { and last } to isolate the JSON object if there's surrounding text
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1) {
    cleaned = cleaned.substring(firstBrace, lastBrace + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch (err) {
    console.error("Failed to parse cleaned JSON:", cleaned);
    throw new Error(`Invalid JSON format returned by model: ${err}`);
  }
}

export class AIUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIUnavailableError';
  }
}

interface AIEnv {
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
  // Modelos configuráveis — os provedores aposentam modelos com frequência
  // (gemini-1.5-flash, claude-3-5-sonnet-20241022, llama-3-70b-8192 e
  // pixtral-12b-2409, que estavam fixos aqui, já foram desligados). Troque
  // pela variável de ambiente sem precisar mexer no código.
  GEMINI_MODEL?: string;
  OPENAI_MODEL?: string;
  ANTHROPIC_MODEL?: string;
  DEEPSEEK_MODEL?: string;
  GROQ_MODEL?: string;
  GROQ_VISION_MODEL?: string;
  MISTRAL_MODEL?: string;
  MISTRAL_VISION_MODEL?: string;
  // Pollinations é um serviço público e gratuito, sem contrato: os dados
  // da fazenda (inclusive financeiros, no Consultor Rural) iam para lá
  // automaticamente. Agora só é usado com chave própria ou se esta
  // variável for "true".
  AI_PERMITIR_POLLINATIONS?: string;
}

const MODELOS_PADRAO = {
  gemini: 'gemini-3.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5-20251001',
  deepseek: 'deepseek-chat',
  groq: 'openai/gpt-oss-120b',
  mistral: 'mistral-small-latest',
  mistralVisao: 'mistral-medium-latest',
};

function geminiUrl(env: AIEnv): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL || MODELOS_PADRAO.gemini}:generateContent`;
}

/**
 * Tipo da imagem para as APIs de visão. Antes era sempre "image/jpeg",
 * mesmo para PNG/WebP — alguns provedores recusam a foto quando o tipo
 * declarado não bate com o conteúdo. Lê do data URL ("data:image/png;
 * base64,...") e, se vier só o base64, pelos primeiros bytes do arquivo.
 */
export function separarImagem(entrada: string): { mimeType: string; data: string } {
  const m = /^data:(image\/[\w.+-]+);base64,/i.exec(entrada);
  const data = m ? entrada.slice(m[0].length) : entrada;
  if (m) return { mimeType: m[1].toLowerCase().replace('image/jpg', 'image/jpeg'), data };
  if (data.startsWith('iVBORw0KGgo')) return { mimeType: 'image/png', data };
  if (data.startsWith('R0lGOD')) return { mimeType: 'image/gif', data };
  if (data.startsWith('UklGR')) return { mimeType: 'image/webp', data };
  return { mimeType: 'image/jpeg', data }; // "/9j/" — JPEG, o que o app envia
}

/**
 * Perform Vision/Image Analysis with fallback chain
 * `imagem`: data URL ("data:image/...;base64,...") ou base64 puro.
 */
export async function analyzeImage(
  imagem: string,
  prompt: string,
  fallbackPromptWithSchema: string,
  env: AIEnv
): Promise<any> {
  const errors: string[] = [];
  const { mimeType, data: base64Image } = separarImagem(imagem);
  const dataUrl = `data:${mimeType};base64,${base64Image}`;

  // 1. Gemini
  if (env.GEMINI_API_KEY) {
    try {
      console.log("Trying Gemini for vision...");
      const response = await fetch(geminiUrl(env), {
        method: "POST",
        // Chave no header, não na URL (URLs aparecem em logs).
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inlineData: { mimeType, data: base64Image } },
                { text: `${prompt}\n\nReturn strictly valid JSON adhering to instructions.` }
              ]
            }
          ],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textResult) throw new Error("Empty candidate in Gemini response");
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("Gemini failed:", e);
      errors.push(`Gemini: ${e.message || e}`);
    }
  }

  // 2. ChatGPT (OpenAI)
  if (env.OPENAI_API_KEY) {
    try {
      console.log("Trying ChatGPT/OpenAI for vision...");
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || MODELOS_PADRAO.openai,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt}\n\nReturn ONLY a JSON block.` },
                { type: "image_url", image_url: { url: dataUrl } }
              ]
            }
          ],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.choices?.[0]?.message?.content;
      if (!textResult) throw new Error("Empty content in OpenAI response");
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("ChatGPT failed:", e);
      errors.push(`ChatGPT: ${e.message || e}`);
    }
  }

  // 3. Claude (Anthropic)
  if (env.ANTHROPIC_API_KEY) {
    try {
      console.log("Trying Claude/Anthropic for vision...");
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: env.ANTHROPIC_MODEL || MODELOS_PADRAO.anthropic,
          max_tokens: 1500,
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "image",
                  source: {
                    type: "base64",
                    media_type: mimeType,
                    data: base64Image
                  }
                },
                { type: "text", text: `${prompt}\n\nReturn strictly valid JSON adhering to instructions.` }
              ]
            }
          ]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.content?.[0]?.text;
      if (!textResult) throw new Error("Empty content in Claude response");
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("Claude failed:", e);
      errors.push(`Claude: ${e.message || e}`);
    }
  }

  // 5. Groq — só com GROQ_VISION_MODEL definido (o modelo de visão antigo
  // foi desligado e o Groq não tem hoje um substituto estável de visão).
  if (env.GROQ_API_KEY && env.GROQ_VISION_MODEL) {
    try {
      console.log("Trying Groq for vision...");
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: env.GROQ_VISION_MODEL,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt}\n\nReturn strictly valid JSON adhering to instructions.` },
                { type: "image_url", image_url: { url: dataUrl } }
              ]
            }
          ],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.choices?.[0]?.message?.content;
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("Groq vision failed:", e);
      errors.push(`Groq: ${e.message || e}`);
    }
  }

  // 6. Mistral (modelo multimodal)
  if (env.MISTRAL_API_KEY) {
    try {
      console.log("Trying Mistral for vision...");
      const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.MISTRAL_API_KEY}`
        },
        body: JSON.stringify({
          model: env.MISTRAL_VISION_MODEL || MODELOS_PADRAO.mistralVisao,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt}\n\nReturn strictly valid JSON block.` },
                { type: "image_url", image_url: { url: dataUrl } }
              ]
            }
          ],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.choices?.[0]?.message?.content;
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("Mistral failed:", e);
      errors.push(`Mistral: ${e.message || e}`);
    }
  }

  // SEM DADO INVENTADO: antes, quando nenhuma IA com visão respondia, a
  // cadeia caía em modelos que NÃO recebem a foto (DeepSeek, Pollinations,
  // Hugging Face só-texto), em pedidos explícitos de "mock", e por fim num
  // resultado fixo (15 cabeças Nelore, 420 kg, 85% de confiança) — o
  // produtor via números que não tinham nada a ver com a foto. Agora, se
  // nenhuma IA que realmente vê a imagem responder, é erro claro.
  throw new AIUnavailableError(`Nenhum serviço de IA com visão respondeu. ${errors.join(' | ')}`.trim());
}

/**
 * Perform Text Processing with fallback chain
 */
export async function generateText(
  prompt: string,
  fallbackPromptWithSchema: string,
  env: AIEnv
): Promise<any> {
  const errors: string[] = [];

  // 1. Gemini
  if (env.GEMINI_API_KEY) {
    try {
      console.log("Trying Gemini for text...");
      const response = await fetch(geminiUrl(env), {
        method: "POST",
        // Chave no header, não na URL (URLs aparecem em logs).
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      const textResult = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return parseJSONResponse(textResult);
    } catch (e: any) {
      console.error("Gemini failed:", e);
      errors.push(`Gemini: ${e.message || e}`);
    }
  }

  // 2. ChatGPT (OpenAI)
  if (env.OPENAI_API_KEY) {
    try {
      console.log("Trying ChatGPT/OpenAI for text...");
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: env.OPENAI_MODEL || MODELOS_PADRAO.openai,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      return parseJSONResponse(data.choices?.[0]?.message?.content);
    } catch (e: any) {
      console.error("ChatGPT failed:", e);
      errors.push(`ChatGPT: ${e.message || e}`);
    }
  }

  // 3. Claude (Anthropic)
  if (env.ANTHROPIC_API_KEY) {
    try {
      console.log("Trying Claude/Anthropic for text...");
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: env.ANTHROPIC_MODEL || MODELOS_PADRAO.anthropic,
          max_tokens: 1500,
          messages: [{ role: "user", content: prompt }]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      return parseJSONResponse(data.content?.[0]?.text);
    } catch (e: any) {
      console.error("Claude failed:", e);
      errors.push(`Claude: ${e.message || e}`);
    }
  }

  // 4. Deepseek
  if (env.DEEPSEEK_API_KEY) {
    try {
      console.log("Trying Deepseek for text...");
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.DEEPSEEK_API_KEY}`
        },
        body: JSON.stringify({
          model: env.DEEPSEEK_MODEL || MODELOS_PADRAO.deepseek,
          messages: [{ role: "user", content: prompt }]
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      return parseJSONResponse(data.choices?.[0]?.message?.content);
    } catch (e: any) {
      console.error("Deepseek failed:", e);
      errors.push(`Deepseek: ${e.message || e}`);
    }
  }

  // 5. Groq
  if (env.GROQ_API_KEY) {
    try {
      console.log("Trying Groq for text...");
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.GROQ_API_KEY}`
        },
        body: JSON.stringify({
          model: env.GROQ_MODEL || MODELOS_PADRAO.groq,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      return parseJSONResponse(data.choices?.[0]?.message?.content);
    } catch (e: any) {
      console.error("Groq failed:", e);
      errors.push(`Groq: ${e.message || e}`);
    }
  }

  // 6. Mistral
  if (env.MISTRAL_API_KEY) {
    try {
      console.log("Trying Mistral for text...");
      const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.MISTRAL_API_KEY}`
        },
        body: JSON.stringify({
          model: env.MISTRAL_MODEL || MODELOS_PADRAO.mistral,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" }
        })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${await response.text()}`);
      const data = await response.json() as any;
      return parseJSONResponse(data.choices?.[0]?.message?.content);
    } catch (e: any) {
      console.error("Mistral failed:", e);
      errors.push(`Mistral: ${e.message || e}`);
    }
  }

  // 7. Pollinations — só com chave própria ou permissão explícita (ver AIEnv).
  if (env.POLLINATIONS_API_KEY || env.AI_PERMITIR_POLLINATIONS === 'true') try {
    console.log("Trying Pollinations AI for text...");
    const response = await fetch("https://text.pollinations.ai/openai", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(env.POLLINATIONS_API_KEY ? { Authorization: `Bearer ${env.POLLINATIONS_API_KEY}` } : {}),
      },
      body: JSON.stringify({
        messages: [{ role: "user", content: prompt }]
      })
    });
    if (response.ok) {
      const textResult = await response.text();
      return parseJSONResponse(textResult);
    }
  } catch (e: any) {
    console.error("Pollinations failed:", e);
    errors.push(`Pollinations: ${e.message || e}`);
  }

  // 8. Huggingface
  if (env.HUGGINGFACE_API_KEY) {
    try {
      console.log("Trying Huggingface for text...");
      const response = await fetch("https://api-inference.huggingface.co/models/meta-llama/Meta-Llama-3-8B-Instruct", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.HUGGINGFACE_API_KEY}`
        },
        body: JSON.stringify({
          inputs: prompt,
        })
      });
      if (response.ok) {
        const data = await response.json() as any;
        const textResult = Array.isArray(data) ? data[0]?.generated_text : data?.generated_text;
        if (textResult) return parseJSONResponse(textResult);
      }
    } catch (e: any) {
      console.error("Huggingface failed:", e);
      errors.push(`Huggingface: ${e.message || e}`);
    }
  }

  // Nenhuma IA respondeu: devolve a resposta de reserva do endpoint
  // (texto honesto de indisponibilidade, ou cálculo conservador), marcada
  // com __reserva para quem chama poder avisar o usuário.
  console.warn("Nenhum serviço de IA respondeu; usando a resposta de reserva.", errors.join(' | '));
  return { ...parseJSONResponse(fallbackPromptWithSchema), __reserva: true };
}
