// Limite diário de uso da IA por usuário.
//
// Cada chamada às telas de IA (Consultor, análise de foto de animais e de
// pasto, sugestão de capacidade) gasta cota paga dos provedores. Sem
// limite, uma única conta podia consumir tudo. O contador fica no
// Firestore em usoIA/{uid}_{AAAA-MM-DD} (dia de Brasília) e é somado de
// forma atômica pelo próprio Firestore (increment), numa única chamada.
//
// Falha ao contar (sem credencial, Firestore fora) NÃO bloqueia o
// produtor — mesma escolha da checagem de assinatura.
// Administrador não tem limite.
//
// O limite vem da variável AI_LIMITE_DIARIO (Cloudflare); sem ela, 60.

import { getGoogleAccessToken, caminhoSeguro, DATABASE_ID, GoogleServiceAccountEnv } from './_googleAuth';
import { isAdminEmail } from '../../shared/adminEmails';

export const LIMITE_IA_PADRAO = 60;

export interface EnvLimiteIA extends GoogleServiceAccountEnv {
  AI_LIMITE_DIARIO?: string;
}

export function limiteDiario(env: EnvLimiteIA): number {
  const n = Number(env.AI_LIMITE_DIARIO);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : LIMITE_IA_PADRAO;
}

// Dia no horário de Brasília (UTC−3, sem horário de verão desde 2019).
export function diaDeBrasilia(agoraMs: number = Date.now()): string {
  return new Date(agoraMs - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function respostaSeLimiteIA(
  auth: { uid: string; email?: string; email_verified?: boolean },
  env: EnvLimiteIA,
  agoraMs: number = Date.now(),
): Promise<Response | null> {
  if (isAdminEmail(auth.email, auth.email_verified)) return null;
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return null;
  const limite = limiteDiario(env);
  const dia = diaDeBrasilia(agoraMs);
  try {
    const token = await getGoogleAccessToken(env, 'https://www.googleapis.com/auth/datastore');
    const base = `projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents`;
    const nome = `${base}/${caminhoSeguro('usoIA', `${auth.uid}_${dia}`)}`;
    const res = await fetch(`https://firestore.googleapis.com/v1/${base}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        writes: [{
          update: { name: nome, fields: { uid: { stringValue: auth.uid }, dia: { stringValue: dia } } },
          updateMask: { fieldPaths: ['uid', 'dia'] },
          updateTransforms: [{ fieldPath: 'usos', increment: { integerValue: '1' } }],
        }],
      }),
    });
    if (!res.ok) {
      console.warn('Limite de IA: não consegui contar o uso:', res.status);
      return null;
    }
    const json = await res.json() as { writeResults?: { transformResults?: { integerValue?: string }[] }[] };
    const usos = Number(json.writeResults?.[0]?.transformResults?.[0]?.integerValue);
    if (Number.isFinite(usos) && usos > limite) {
      return new Response(
        JSON.stringify({ error: `Você chegou ao limite de ${limite} usos da IA por dia. O limite volta amanhã (horário de Brasília).`, limiteIA: limite }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return null;
  } catch (err) {
    console.warn('Limite de IA: falha ao contar o uso:', err);
    return null;
  }
}
