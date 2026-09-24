import { respostaSeLimiteIA } from './_limiteIA';
import { requireUser, firestoreGetDoc } from './_googleAuth';
import { isAdminEmail } from '../../shared/adminEmails';
import { modoDeAcesso, type AssinaturaParaAcesso } from '../../shared/acessoAssinatura';
import { generateText } from "./aiClient";

interface Env {
  AI_LIMITE_DIARIO?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_CLIENT_EMAIL?: string;
  FIREBASE_PRIVATE_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  DEEPSEEK_API_KEY?: string;
  GROQ_API_KEY?: string;
  MISTRAL_API_KEY?: string;
  POLLINATIONS_API_KEY?: string;
}

// Mesma decisão de src/App.tsx e de firestore.rules, aplicada no servidor
// (shared/acessoAssinatura.ts é a fonte única). Devolve uma Response
// quando a conta NÃO pode usar o recurso, e null quando pode.
async function respostaSeAssinaturaVencida(
  auth: { uid: string; email?: string; email_verified?: boolean },
  env: Env,
): Promise<Response | null> {
  if (isAdminEmail(auth.email, auth.email_verified)) return null;
  let assinatura: Record<string, unknown> | null = null;
  try {
    assinatura = await firestoreGetDoc(env, 'subscriptions', auth.uid);
  } catch {
    return null; // não consegui conferir: libera, igual às regras
  }
  if (!assinatura) return null; // sem assinatura cadastrada: cadastro em andamento
  if (modoDeAcesso(assinatura as AssinaturaParaAcesso) === 'completo') return null;
  return new Response(
    JSON.stringify({ error: 'O Consultor Rural IA está disponível para assinantes. Regularize sua assinatura para voltar a usar.' }),
    { status: 402, headers: { 'Content-Type': 'application/json' } },
  );
}

// Consultor Rural IA — o produtor pergunta em português normal (ex: "posso
// plantar milho semana que vem?", "qual lote está mais lucrativo?") e a IA
// responde cruzando os dados reais já cadastrados no sistema: clima,
// talhões, financeiro, rebanho. Sempre deixa claro quando a resposta é uma
// sugestão geral (falta dado suficiente) versus baseada em dado real da
// fazenda.
export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { request, env } = context;
    // Só usuários logados (ou só admin) — sem isso, qualquer pessoa na
    // internet podia chamar este endpoint e gastar a cota paga das APIs.
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;

    // Estar logado não basta: o Consultor IA é uma das duas telas que
    // saem do ar quando a assinatura vence. Sem esta checagem, a conta em
    // somente leitura continuava chamando este endpoint com o próprio
    // token — a tela sumia, a cota paga de IA continuava sendo gasta.
    //
    // Falha ao ler a assinatura NÃO bloqueia: rede instável ou credencial
    // do Service Account faltando não pode virar recusa para quem paga.
    const bloqueio = await respostaSeAssinaturaVencida(auth, env);
    if (bloqueio) return bloqueio;

    const { question, context: farmContext } = (await request.json()) as {
      question?: string;
      context?: Record<string, unknown>;
    };

    if (typeof question === "string" && (question.length > 2000 || JSON.stringify(farmContext || {}).length > 60000)) {
      return new Response(JSON.stringify({ error: "Pergunta ou dados grandes demais." }), {
        status: 413,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (!question || !question.trim()) {
      return new Response(JSON.stringify({ error: "Pergunta vazia." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Limite diário por usuário (cota paga da IA): ver _limiteIA.ts.
    // Contado só depois de validar o pedido: pedido recusado não gasta uso.
    const excesso = await respostaSeLimiteIA(auth, env);
    if (excesso) return excesso;

    const prompt = `Você é um consultor rural experiente — engenheiro agrônomo e zootecnista — respondendo diretamente ao produtor de uma fazenda real, em português brasileiro, de forma direta e prática (sem enrolação, sem jargão desnecessário).

PERGUNTA DO PRODUTOR:
"${question}"

DADOS REAIS DA FAZENDA (use estes dados sempre que forem relevantes para a pergunta; se um dado necessário não estiver aqui, diga isso claramente em vez de inventar):
${JSON.stringify(farmContext || {}, null, 2)}

DIRETRIZES:
1. Responda diretamente à pergunta primeiro, depois explique o raciocínio.
2. Se os dados da fazenda acima tiverem informação relevante (clima, talhões, financeiro, animais), cite ela explicitamente na resposta.
3. Se a pergunta pedir algo que os dados não cobrem (ex: preço de mercado, previsão de longo prazo), deixe claro que é uma orientação geral, não baseada em dado específico da fazenda.
4. Nunca invente números que não estão nos dados fornecidos.
5. Seja conciso: no máximo 3 parágrafos curtos.
6. Retorne a resposta estritamente no formato JSON abaixo.

FORMATO DO RETORNO JSON:
{
  "answer": "resposta direta e completa em português",
  "basedOnRealData": true ou false (true se a resposta usou dados reais da fazenda fornecidos acima; false se foi só orientação geral)
}`;

    const fallbackResponseTemplate = JSON.stringify({
      answer:
        "Não consegui processar sua pergunta agora — tente novamente em alguns instantes, ou reformule de forma mais específica.",
      basedOnRealData: false,
    });

    const parsedResult = await generateText(prompt, fallbackResponseTemplate, env);

    return new Response(JSON.stringify(parsedResult), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error: any) {
    console.error("Consultor Rural IA Error:", error);
    return new Response(
      JSON.stringify({ error: "Falha ao consultar a IA: " + (error.message || String(error)) }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
};