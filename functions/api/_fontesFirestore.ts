// Ajudantes do servidor para "Fontes Verificadas de Cotação".
//
// Plano gratuito da Cloudflare: 10 ms de CPU e 50 subrequests por chamada.
// Por isso: UM token de acesso por requisição (reaproveitado em tudo),
// leituras em lote (batchGet) e UMA gravação atômica (commit) por ação.
// Os nomes de documento no CORPO das chamadas vão sem codificação de URL
// (a REST do Firestore os lê literalmente); caminhoSeguro só valida o id.

import { getGoogleAccessToken, caminhoSeguro, DATABASE_ID, GoogleServiceAccountEnv } from './_googleAuth';
import {
  EmpresaFonte, EmpresaFontePublica, EventoAuditoria, RegistroAuditoria, UsuarioFonte, TERMO_FONTE_VERSAO, fonteVerificada,
} from '../../shared/fontesCotacao';

export const ESCOPO_FIRESTORE = 'https://www.googleapis.com/auth/datastore';
export const ESCOPO_AUTH = 'https://www.googleapis.com/auth/identitytoolkit';

export const json = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Erro que vira resposta HTTP com mensagem para o usuário. */
export class ErroHttp extends Error {
  constructor(public status: number, mensagem: string, public extra: Record<string, unknown> = {}) { super(mensagem); }
}

/** Pré-condição do Firestore falhou (alguém gravou antes). */
export class ConflitoFirestore extends Error {}

export function credenciaisOk(env: GoogleServiceAccountEnv): boolean {
  return !!(env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY);
}

export interface Fs {
  token: string;
  projectId: string;
  base: string;        // projects/{p}/databases/{db}/documents
  url: string;         // https://firestore.googleapis.com/v1/{base}
  requestId: string;
  ip: string;
  userAgent: string;
  agora: string;       // ISO, relógio do servidor
}

export async function abrirFirestore(request: Request, env: GoogleServiceAccountEnv, escopos: string[] = [ESCOPO_FIRESTORE]): Promise<Fs> {
  const token = await getGoogleAccessToken(env, escopos.join(' '));
  const base = `projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents`;
  return {
    token,
    projectId: String(env.FIREBASE_PROJECT_ID),
    base,
    url: `https://firestore.googleapis.com/v1/${base}`,
    requestId: crypto.randomUUID(),
    ip: (request.headers.get('CF-Connecting-IP') || '').slice(0, 64),
    userAgent: (request.headers.get('User-Agent') || '').slice(0, 300),
    agora: new Date().toISOString(),
  };
}

// ---------- Caminhos ----------
export function nomeDoc(fs: Fs, colecao: string, id: string): string {
  caminhoSeguro(colecao, id); // só valida (lança se o id for perigoso)
  return `${fs.base}/${colecao}/${id}`;
}
export function nomeSubDoc(fs: Fs, colecao: string, id: string, sub: string, subId: string): string {
  caminhoSeguro(colecao, id); caminhoSeguro(sub, subId);
  return `${fs.base}/${colecao}/${id}/${sub}/${subId}`;
}
export function idValido(colecao: string, id: unknown): id is string {
  if (typeof id !== 'string' || !id || id.length > 200) return false;
  try { caminhoSeguro(colecao, id); return true; } catch { return false; }
}

// ---------- Codificação de valores ----------
export function paraValor(v: any): any {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(paraValor) } };
  if (typeof v === 'object') return { mapValue: { fields: paraCampos(v) } };
  return { stringValue: String(v) };
}
/** Campos undefined são omitidos. */
export function paraCampos(obj: Record<string, any>): Record<string, any> {
  const saida: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) saida[k] = paraValor(v);
  return saida;
}
export function deValor(v: any): any {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(deValor);
  if ('mapValue' in v) return deCampos(v.mapValue?.fields || {});
  return null;
}
export function deCampos(campos: Record<string, any>): Record<string, any> {
  const saida: Record<string, any> = {};
  for (const [k, v] of Object.entries(campos || {})) saida[k] = deValor(v);
  return saida;
}

export interface Doc { id: string; nome: string; dados: Record<string, any>; updateTime: string }

function paraDoc(bruto: { name?: string; fields?: Record<string, any>; updateTime?: string }): Doc {
  const nome = String(bruto.name || '');
  return { id: nome.split('/').pop() || '', nome, dados: deCampos(bruto.fields || {}), updateTime: String(bruto.updateTime || '') };
}

async function chamar(fs: Fs, sufixo: string, corpo: unknown): Promise<Response> {
  return fetch(`${fs.url}${sufixo}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
}

/** Lê vários documentos numa chamada. Ausente = null. */
export async function lerDocs(fs: Fs, nomes: string[]): Promise<Map<string, Doc | null>> {
  const mapa = new Map<string, Doc | null>();
  const unicos = [...new Set(nomes)];
  if (!unicos.length) return mapa;
  const res = await chamar(fs, ':batchGet', { documents: unicos });
  if (!res.ok) throw new Error(`Falha ao ler do Firestore (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const linhas = (await res.json()) as { found?: any; missing?: string }[];
  const norm = (n: string) => { try { return decodeURIComponent(n); } catch { return n; } };
  const achados = new Map<string, Doc>();
  for (const l of Array.isArray(linhas) ? linhas : []) if (l.found?.name) achados.set(norm(l.found.name), paraDoc(l.found));
  for (const n of unicos) mapa.set(n, achados.get(norm(n)) ?? null);
  return mapa;
}

/** runQuery numa coleção de nível superior. */
export async function consultar(fs: Fs, structuredQuery: Record<string, unknown>): Promise<Doc[]> {
  const res = await chamar(fs, ':runQuery', { structuredQuery });
  if (!res.ok) throw new Error(`Falha ao consultar o Firestore (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const linhas = (await res.json()) as { document?: any }[];
  return (Array.isArray(linhas) ? linhas : []).filter(l => l.document).map(l => paraDoc(l.document));
}

export const filtroIgual = (campo: string, valor: unknown) =>
  ({ fieldFilter: { field: { fieldPath: campo }, op: 'EQUAL', value: paraValor(valor) } });
export const filtroMaiorOuIgual = (campo: string, valor: unknown) =>
  ({ fieldFilter: { field: { fieldPath: campo }, op: 'GREATER_THAN_OR_EQUAL', value: paraValor(valor) } });
export const filtroE = (...filtros: any[]) =>
  (filtros.length === 1 ? filtros[0] : { compositeFilter: { op: 'AND', filters: filtros } });

export interface Precondicao { exists?: boolean; updateTime?: string }

export function wSet(nome: string, dados: Record<string, any>, pre?: Precondicao) {
  return { update: { name: nome, fields: paraCampos(dados) }, ...(pre ? { currentDocument: pre } : {}) };
}
/** Grava só os campos listados; campo listado e ausente em `dados` é APAGADO. */
export function wMerge(nome: string, dados: Record<string, any>, campos: string[], pre?: Precondicao) {
  const presentes: Record<string, any> = {};
  for (const c of campos) if (dados[c] !== undefined) presentes[c] = dados[c];
  return { update: { name: nome, fields: paraCampos(presentes) }, updateMask: { fieldPaths: campos }, ...(pre ? { currentDocument: pre } : {}) };
}

/**
 * Escrita "nada muda" que só confere a pré-condição: falha o commit se o
 * documento mudou desde a leitura. Não altera o updateTime (sem mudança).
 */
export function wVerificar(nome: string, updateTime: string) {
  return { update: { name: nome, fields: {} }, updateMask: { fieldPaths: [] }, currentDocument: { updateTime } };
}

/**
 * Marca a empresa a cada gravação da projeção pública (com pré-condição).
 * Assim quem calcula o selo/status em paralelo (ativação, revogação,
 * mudança de status) é serializado: o segundo commit falha em vez de
 * gravar um "verificada" velho.
 */
export function wTocarEmpresa(fs: Fs, empresaDoc: Doc) {
  return wMerge(empresaDoc.nome, { projecaoRequestId: fs.requestId }, ['projecaoRequestId'], { updateTime: empresaDoc.updateTime });
}

/**
 * Commit atômico: tudo ou nada. Pré-condição falha → ConflitoFirestore.
 * ABORTED (disputa momentânea no Firestore) não aplicou nada: tenta de novo
 * uma vez antes de tratar como conflito.
 */
export async function gravar(fs: Fs, writes: any[]): Promise<void> {
  if (!writes.length) return;
  for (let tentativa = 1; ; tentativa++) {
    const res = await chamar(fs, ':commit', { writes });
    if (res.ok) return;
    const texto = await res.text();
    let status = '';
    try { status = String(JSON.parse(texto)?.error?.status || ''); } catch { /* corpo não-JSON */ }
    if (status === 'ABORTED' && tentativa < 2) continue;
    if (res.status === 409 || ['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED', 'NOT_FOUND'].includes(status)) {
      throw new ConflitoFirestore(status || String(res.status));
    }
    throw new Error(`Falha ao gravar no Firestore (${res.status}): ${texto.slice(0, 200)}`);
  }
}

/**
 * Conta uma tentativa na janela (documento do contador somado pelo próprio
 * Firestore, numa chamada só) e devolve o total da janela. Falha ao contar
 * devolve null — quem chama decide não bloquear.
 */
export async function contarTentativa(fs: Fs, colecao: string, chave: string, expiraEm: string): Promise<number | null> {
  try {
    const res = await chamar(fs, ':commit', {
      writes: [{
        update: { name: nomeDoc(fs, colecao, chave), fields: { expiraEm: { timestampValue: expiraEm } } },
        updateMask: { fieldPaths: ['expiraEm'] },
        updateTransforms: [{ fieldPath: 'n', increment: { integerValue: '1' } }],
      }],
    });
    if (!res.ok) return null;
    const j = (await res.json()) as { writeResults?: { transformResults?: { integerValue?: string }[] }[] };
    const n = Number(j.writeResults?.[0]?.transformResults?.[0]?.integerValue);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/** Conta do Firebase Authentication com este e-mail (precisa do escopo ESCOPO_AUTH). */
export async function contaPorEmail(fs: Fs, email: string): Promise<{ uid: string; desativada: boolean } | null> {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${fs.projectId}/accounts:lookup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [email] }),
  });
  if (!res.ok) throw new Error(`Firebase Authentication recusou a consulta (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const dados = (await res.json()) as { users?: { localId?: string; email?: string; disabled?: boolean }[] };
  const u = (dados.users || []).find(x => String(x.email || '').toLowerCase() === email);
  return u?.localId ? { uid: u.localId, desativada: u.disabled === true } : null;
}

/** Apaga um documento (com pré-condição, se dada). */
export function wApagar(nome: string, pre?: Precondicao) {
  return { delete: nome, ...(pre ? { currentDocument: pre } : {}) };
}

// ---------- Ids, hash e corpo ----------
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function idAleatorio(tam = 20): string {
  const b = crypto.getRandomValues(new Uint8Array(tam));
  let s = '';
  for (let i = 0; i < tam; i++) s += ALFABETO[b[i] % ALFABETO.length];
  return s;
}
export function base64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function sha256Hex(texto: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)));
  return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
}

/** Lê o corpo JSON recusando o que passar do limite. */
export async function lerCorpo(request: Request, limiteBytes = 64 * 1024): Promise<Record<string, any>> {
  const declarado = Number(request.headers.get('Content-Length') || 0);
  if (declarado > limiteBytes) throw new ErroHttp(413, 'Requisição grande demais.');
  const texto = await request.text();
  if (texto.length > limiteBytes) throw new ErroHttp(413, 'Requisição grande demais.');
  try {
    const obj = JSON.parse(texto || '{}');
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error();
    return obj;
  } catch {
    throw new ErroHttp(400, 'Corpo da requisição inválido.');
  }
}

/** Resposta padrão para erros inesperados (sem vazar detalhes internos). */
export function respostaDeErro(e: unknown, onde: string): Response {
  if (e instanceof ErroHttp) return json(e.status, { error: e.message, ...e.extra });
  if (e instanceof ConflitoFirestore) return json(409, { error: 'Os dados foram alterados por outra pessoa; recarregue e tente de novo.' });
  console.error(`${onde}:`, e);
  return json(500, { error: 'Falha no servidor. Tente de novo em instantes.' });
}

// ---------- Auditoria ----------
export type ExtrasAuditoria = Partial<Pick<RegistroAuditoria, 'empresaId' | 'alvo' | 'cotacaoId' | 'antes' | 'depois' | 'motivo'>>;

export function registroAuditoria(fs: Fs, evento: EventoAuditoria, porUid: string | null, extras: ExtrasAuditoria = {}): RegistroAuditoria {
  return {
    id: idAleatorio(),
    evento,
    porUid,
    ...extras,
    ip: fs.ip || undefined,
    userAgent: fs.userAgent || undefined,
    requestId: fs.requestId,
    em: fs.agora,
  };
}
/** Escrita (para ir no mesmo commit) de um evento de auditoria. */
export function wAuditoria(fs: Fs, evento: EventoAuditoria, porUid: string | null, extras: ExtrasAuditoria = {}) {
  const r = registroAuditoria(fs, evento, porUid, extras);
  return wSet(nomeDoc(fs, 'auditoriaFonte', r.id), r as any, { exists: false });
}

/**
 * ACCESS_DENIED vai para uma coleção própria, com id por usuário+minuto e
 * pré-condição "não existe": no máximo UM registro por usuário por minuto,
 * sem leitura extra (se já existe, o commit falha e é ignorado).
 */
export function wNegado(fs: Fs, uid: string, extras: ExtrasAuditoria) {
  const minuto = fs.agora.slice(0, 16).replace(/\D/g, ''); // AAAAMMDDHHmm
  const r = { ...registroAuditoria(fs, 'ACCESS_DENIED', uid, extras), id: `${uid}_${minuto}` };
  return wSet(nomeDoc(fs, 'auditoriaFonteNegados', r.id), r as any, { exists: false });
}

// ---------- Empresa ----------
export function empresaDeDoc(d: Doc): EmpresaFonte {
  const x = d.dados;
  return {
    ...(x as any),
    id: d.id,
    produtosAutorizados: Array.isArray(x.produtosAutorizados) ? x.produtosAutorizados.map(String) : [],
    pracasAutorizadas: Array.isArray(x.pracasAutorizadas) ? x.pracasAutorizadas.map(String) : [],
    responsavel: x.responsavel && typeof x.responsavel === 'object' ? x.responsavel : { nome: '', email: '' },
  };
}
export function usuarioDeDoc(d: Doc): UsuarioFonte {
  return { ...(d.dados as any), uid: d.id };
}

export function temUsuarioComTermo(usuarios: UsuarioFonte[], excetoUid?: string): boolean {
  return usuarios.some(u => u.uid !== excetoUid && u.ativo === true && u.termoVersao === TERMO_FONTE_VERSAO);
}

export function projecaoPublica(e: EmpresaFonte, algumUsuarioComTermo: boolean): EmpresaFontePublica {
  return {
    id: e.id, nomeFantasia: e.nomeFantasia, tipo: e.tipo, estado: e.estado, cidade: e.cidade,
    verificada: fonteVerificada(e, algumUsuarioComTermo),
    status: e.status,
  };
}

export async function usuariosDaEmpresa(fs: Fs, empresaId: string): Promise<UsuarioFonte[]> {
  const docs = await consultar(fs, { from: [{ collectionId: 'usuariosFonte' }], where: filtroIgual('empresaId', empresaId), limit: 500 });
  return docs.map(usuarioDeDoc);
}

export function wPublico(fs: Fs, e: EmpresaFonte, algumUsuarioComTermo: boolean) {
  return wSet(nomeDoc(fs, 'fontesCotacaoPublico', e.id), projecaoPublica(e, algumUsuarioComTermo) as any);
}

export const emailValido = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
