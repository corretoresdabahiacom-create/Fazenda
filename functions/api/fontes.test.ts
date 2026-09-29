// Testes dos endpoints de Fontes Verificadas de Cotação, com um Firestore
// e um Firebase Authentication falsos em memória (fetch simulado).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sessao = vi.hoisted(() => ({ atual: null as null | { uid: string; email?: string; email_verified?: boolean } }));

vi.mock('./_googleAuth', async (original) => {
  const real = await original<typeof import('./_googleAuth')>();
  const { isAdminEmail } = await import('../../shared/adminEmails');
  const erro = (s: number, m: string) => new Response(JSON.stringify({ error: m }), { status: s });
  return {
    ...real,
    getGoogleAccessToken: vi.fn(async () => 'token-google'),
    requireUser: vi.fn(async () => sessao.atual ?? erro(401, 'Faça login.')),
    requireAdmin: vi.fn(async () => {
      if (!sessao.atual) return erro(401, 'Faça login.');
      return isAdminEmail(sessao.atual.email, sessao.atual.email_verified) ? sessao.atual : erro(403, 'Não autorizado.');
    }),
    // "idtoken:<uid>:<email>" é aceito como login válido.
    verifyFirebaseIdToken: vi.fn(async (t: string) => {
      const [p, uid, email] = t.split(':');
      return p === 'idtoken' ? { uid, email, email_verified: true } : null;
    }),
  };
});

import { DATABASE_ID, getGoogleAccessToken } from './_googleAuth';
import { paraCampos, deCampos, sha256Hex } from './_fontesFirestore';
import { onRequestPost as cotacoesPost } from './fonte-cotacoes';
import { onRequestPost as convitePost } from './fonte-convite';
import { onRequestPost as adminPost } from './admin-fontes';
import { onRequestPost as auditoriaPost } from './auditoria-fontes';
import { onRequestPost as catalogoPost } from './admin-catalogo';
import { LIMITE_CONVITE_POR_HORA } from './fonte-convite';
import { TERMO_FONTE_VERSAO, TERMO_FONTE_TEXTO } from '../../shared/fontesCotacao';

const BASE = `projects/p/databases/${DATABASE_ID}/documents`;
const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'e', FIREBASE_PRIVATE_KEY: 'k' };
const ADMIN = { uid: 'adm', email: 'admmeuarmazem@gmail.com', email_verified: true };
const AGORA = new Date().toISOString();
const DIAS = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();

// ---------- Firestore falso ----------
interface D { fields: Record<string, any>; updateTime: string }
let docs: Map<string, D>;
let contas: Map<string, { localId: string; senha?: string; disabled?: boolean }>;
let commits: any[][];
let chamadasAuth: any[];
let relogio = 0;
let antesDoCommit: (() => void) | null;

const novoTempo = () => `2026-09-24T00:00:00.${String(++relogio).padStart(6, '0')}Z`;
const ler = (caminho: string) => { const d = docs.get(`${BASE}/${caminho}`); return d ? deCampos(d.fields) : null; };
const semear = (caminho: string, dados: Record<string, any>) => docs.set(`${BASE}/${caminho}`, { fields: paraCampos(dados), updateTime: novoTempo() });
const eventos = () => [...docs.entries()].filter(([n]) => n.startsWith(`${BASE}/auditoriaFonte/`)).map(([, d]) => deCampos(d.fields));
const tipos = () => eventos().map(e => e.evento);
const negados = () => [...docs.entries()].filter(([n]) => n.startsWith(`${BASE}/auditoriaFonteNegados/`)).map(([, d]) => deCampos(d.fields));
const tocar = (caminho: string) => { docs.get(`${BASE}/${caminho}`)!.updateTime = `mudou-${caminho}-${++relogio}`; };

function casa(filtro: any, dados: Record<string, any>): boolean {
  if (!filtro) return true;
  if (filtro.compositeFilter) return filtro.compositeFilter.filters.every((f: any) => casa(f, dados));
  const f = filtro.fieldFilter;
  const valor = deCampos({ v: f.value }).v, campo = dados[f.field.fieldPath];
  if (f.op === 'GREATER_THAN_OR_EQUAL') return campo !== undefined && String(campo) >= String(valor);
  if (f.op === 'LESS_THAN') return campo !== undefined && String(campo) < String(valor);
  if (f.op === 'ARRAY_CONTAINS') return Array.isArray(campo) && campo.some(x => JSON.stringify(x) === JSON.stringify(valor));
  return f.op === 'EQUAL' && JSON.stringify(campo) === JSON.stringify(valor);
}

function resposta(status: number, corpo: unknown) { return new Response(JSON.stringify(corpo), { status }); }

async function fetchFalso(url: string, init: any = {}): Promise<Response> {
  const corpo = init.body ? JSON.parse(init.body) : {};
  if (url.endsWith(':batchGet')) {
    return resposta(200, corpo.documents.map((n: string) => {
      const d = docs.get(n);
      return d ? { found: { name: n, fields: d.fields, updateTime: d.updateTime } } : { missing: n };
    }));
  }
  if (url.endsWith(':runQuery')) {
    const q = corpo.structuredQuery;
    const col = q.from[0].collectionId;
    let lista = [...docs.entries()]
      .filter(([n]) => n.startsWith(`${BASE}/${col}/`) && !n.slice(`${BASE}/${col}/`.length).includes('/'))
      .filter(([, d]) => casa(q.where, deCampos(d.fields)));
    if (q.orderBy?.[0]) {
      const campo = q.orderBy[0].field.fieldPath, dir = q.orderBy[0].direction === 'DESCENDING' ? -1 : 1;
      lista.sort((a, b) => String(deCampos(a[1].fields)[campo]).localeCompare(String(deCampos(b[1].fields)[campo])) * dir);
    }
    if (q.limit) lista = lista.slice(0, q.limit);
    return resposta(200, lista.map(([n, d]) => ({ document: { name: n, fields: d.fields, updateTime: d.updateTime } })));
  }
  if (url.endsWith(':commit')) {
    // O contador de tentativas do convite não conta como "o commit" dos testes.
    const soContador = corpo.writes.every((w: any) => String(w.update?.name || '').includes('/limiteConvite/'));
    if (!soContador) { const f = antesDoCommit; antesDoCommit = null; f?.(); }
    const copia = new Map(docs);
    const transformacoes: any[][] = [];
    for (const w of corpo.writes) {
      const n = w.update?.name ?? w.delete, atual = copia.get(n), pre = w.currentDocument;
      if (pre?.exists === false && atual) return resposta(409, { error: { status: 'ALREADY_EXISTS' } });
      if (pre?.exists === true && !atual) return resposta(404, { error: { status: 'NOT_FOUND' } });
      if (pre?.updateTime && atual?.updateTime !== pre.updateTime) return resposta(400, { error: { status: 'FAILED_PRECONDITION' } });
      if (w.delete) { copia.delete(n); transformacoes.push([]); continue; }
      let fields: Record<string, any>;
      if (w.updateMask) {
        fields = { ...(atual?.fields || {}) };
        for (const c of w.updateMask.fieldPaths) { if (c in w.update.fields) fields[c] = w.update.fields[c]; else delete fields[c]; }
      } else fields = w.update.fields;
      const resultados: any[] = [];
      for (const t of w.updateTransforms || []) {
        const antes = Number(fields[t.fieldPath]?.integerValue || 0), soma = antes + Number(t.increment.integerValue);
        fields[t.fieldPath] = { integerValue: String(soma) };
        resultados.push({ integerValue: String(soma) });
      }
      transformacoes.push(resultados);
      // Como no Firestore: escrita que não muda nada mantém o updateTime.
      const mudou = !atual || JSON.stringify(atual.fields) !== JSON.stringify(fields);
      copia.set(n, { fields, updateTime: mudou ? novoTempo() : atual!.updateTime });
    }
    docs = copia;
    commits.push(corpo.writes);
    return resposta(200, { writeResults: transformacoes.map(r => (r.length ? { transformResults: r } : {})) });
  }
  if (url.includes('identitytoolkit') && url.endsWith(':lookup')) {
    chamadasAuth.push({ tipo: 'lookup', corpo });
    const users = (corpo.email || []).filter((e: string) => contas.has(e)).map((e: string) => ({ email: e, localId: contas.get(e)!.localId, disabled: contas.get(e)!.disabled }));
    return resposta(200, users.length ? { users } : {});
  }
  if (url.includes('identitytoolkit') && url.endsWith('/accounts')) {
    chamadasAuth.push({ tipo: 'criar', corpo });
    if (contas.has(corpo.email)) return resposta(400, { error: { message: 'EMAIL_EXISTS' } });
    const localId = `novo_${contas.size + 1}`;
    contas.set(corpo.email, { localId, senha: corpo.password });
    return resposta(200, { localId, email: corpo.email });
  }
  throw new Error('fetch inesperado: ' + url);
}

const chamar = (fn: any, corpo: unknown, opcoes: { headers?: Record<string, string>; bruto?: string } = {}) => fn({
  request: new Request('https://agro.example/api/x', {
    method: 'POST', body: opcoes.bruto ?? JSON.stringify(corpo),
    headers: { 'CF-Connecting-IP': '203.0.113.9', 'User-Agent': 'teste/1.0', ...(opcoes.headers || {}) },
  }),
  env,
});
const comoUsuario = (uid: string, email = `${uid}@x.com`) => { sessao.atual = { uid, email, email_verified: true }; };
const comoAdmin = () => { sessao.atual = ADMIN; };

// ---------- Cenário ----------
const empresaBase = (id: string, extra: Record<string, any> = {}) => ({
  razaoSocial: `${id} Ltda`, nomeFantasia: `Frigorífico ${id}`, cnpj: '11222333000181', cnpjValido: true, estado: 'BA', cidade: 'Feira de Santana',
  tipo: 'FRIGORIFICO', produtosAutorizados: ['p1'], pracasAutorizadas: ['l1'], status: 'VERIFIED',
  responsavel: { nome: 'Resp', email: `resp@${id}.com` }, criadoPorUid: 'adm', criadoEm: AGORA, ...extra,
});
const usuarioBase = (uid: string, empresaId: string, extra: Record<string, any> = {}) => ({
  uid, empresaId, papel: 'SOURCE_USER', ativo: true, email: `${uid}@x.com`, nome: uid, termoVersao: TERMO_FONTE_VERSAO, criadoEm: AGORA, ...extra,
});
const dadosOk = { produtoId: 'p1', localizacaoId: 'l1', unidade: 'R$/@', precoVista: 300, precoPrazo: 310, prazoDias: 30, fobCif: 'FOB', inspecao: 'SIF' };

beforeEach(() => {
  docs = new Map(); contas = new Map(); commits = []; chamadasAuth = []; antesDoCommit = null; sessao.atual = null;
  vi.stubGlobal('fetch', vi.fn(fetchFalso));
  semear('cotacoesManuais_produtos/p1', { nome: 'Boi gordo', categoria: 'Pecuária', icone: 'x' });
  semear('cotacoesManuais_produtos/p2', { nome: 'Vaca gorda', categoria: 'Pecuária', icone: 'x' });
  semear('cotacoesManuais_localizacoes/l1', { pais: 'Brasil', estado: 'Bahia', local: 'Feira de Santana', tipoLocal: 'cidade' });
  semear('cotacoesManuais_localizacoes/l2', { pais: 'Brasil', estado: 'Bahia', local: 'Itapetinga', tipoLocal: 'cidade' });
  semear('fontesCotacao/A', empresaBase('A'));
  semear('fontesCotacao/B', empresaBase('B', { cnpj: '11444777000161' }));
  semear('fontesCotacao/S', empresaBase('S', { status: 'SUSPENDED', cnpj: '00000000000191' }));
  semear('usuariosFonte/uA', usuarioBase('uA', 'A'));
  semear('usuariosFonte/uA2', usuarioBase('uA2', 'A'));
  semear('usuariosFonte/uGer', usuarioBase('uGer', 'A', { papel: 'SOURCE_MANAGER' }));
  semear('usuariosFonte/uB', usuarioBase('uB', 'B'));
  semear('usuariosFonte/uSemTermo', usuarioBase('uSemTermo', 'A', { termoVersao: undefined }));
  semear('usuariosFonte/uS', usuarioBase('uS', 'S'));
});
afterEach(() => vi.unstubAllGlobals());

async function criarComo(uid: string, dados: Record<string, any> = dadosOk, extra: Record<string, any> = {}) {
  comoUsuario(uid);
  const res = await chamar(cotacoesPost, { acao: 'criar', dados, ...extra });
  return { res, corpo: await res.json() as any };
}

// ====================================================================
describe('fonte-cotacoes: criar', () => {
  it('guarda os dois preços na MESMA cotação e ignora autoria/empresa/data mandadas pelo app', async () => {
    const { res, corpo } = await criarComo('uA', { ...dadosOk, criadoPorUid: 'hacker', empresaId: 'B', criadoEm: '2000-01-01', empresaNome: 'Falsa', versao: 99 });
    expect(res.status).toBe(200);
    const c = ler(`cotacoesFonte/${corpo.cotacao.id}`)!;
    expect(c).toMatchObject({
      precoVista: 300, precoPrazo: 310, prazoDias: 30, criadoPorUid: 'uA', empresaId: 'A', empresaNome: 'Frigorífico A', versao: 1,
      produtoNome: 'Boi gordo', estado: 'Bahia', praca: 'Feira de Santana',
    });
    expect(c.criadoEm).not.toBe('2000-01-01');
    expect(ler(`cotacoesFonte/${corpo.cotacao.id}/versoes/1`)).toMatchObject({ operacao: 'CRIACAO', precoVista: 300, precoPrazo: 310, alteracoes: [] });
    expect(tipos()).toEqual(['PRICE_CREATED']);
    expect(eventos()[0]).toMatchObject({ ip: '203.0.113.9', userAgent: 'teste/1.0', porUid: 'uA' });
  });

  it.each([
    ['produto não autorizado', 'uA', { ...dadosOk, produtoId: 'p2' }, /Produto não autorizado/],
    ['praça não autorizada', 'uA', { ...dadosOk, localizacaoId: 'l2' }, /Praça não autorizada/],
    ['sem termo aceito', 'uSemTermo', dadosOk, /Termo/],
    ['empresa suspensa', 'uS', dadosOk, /não está autorizada/],
  ])('%s → 403 e ACCESS_DENIED (fora da auditoria principal)', async (_n, uid, dados, msg) => {
    const { res, corpo } = await criarComo(uid, dados);
    expect(res.status).toBe(403);
    expect(corpo.error).toMatch(msg);
    expect(eventos()).toEqual([]);
    expect(negados()).toHaveLength(1);
    expect(negados()[0]).toMatchObject({ evento: 'ACCESS_DENIED', porUid: uid, motivo: corpo.error });
    expect([...docs.keys()].some(k => k.includes('/cotacoesFonte/'))).toBe(false);
  });

  it('sem vínculo ativo de fonte: só 403, nada gravado (não enche a auditoria)', async () => {
    const { res } = await criarComo('qualquer');
    expect(res.status).toBe(403);
    semear('usuariosFonte/uRev', usuarioBase('uRev', 'A', { ativo: false }));
    expect((await criarComo('uRev')).res.status).toBe(403);
    expect(negados()).toEqual([]);
    expect(commits).toHaveLength(0);
  });

  it('no máximo um ACCESS_DENIED por usuário por minuto', async () => {
    for (let i = 0; i < 5; i++) expect((await criarComo('uA', { ...dadosOk, produtoId: 'p2' })).res.status).toBe(403);
    expect(negados()).toHaveLength(1);
  });

  it('vínculo revogado entre a leitura e a gravação → 409, nada publicado', async () => {
    antesDoCommit = () => tocar('usuariosFonte/uA');
    const { res, corpo } = await criarComo('uA');
    expect(res.status).toBe(409);
    expect(corpo.error).toBe('Suas permissões mudaram; tente de novo.');
    expect([...docs.keys()].some(k => k.includes('/cotacoesFonte/'))).toBe(false);
  });

  it('admin não publica em nome de ninguém', async () => {
    comoAdmin();
    const res = await chamar(cotacoesPost, { acao: 'criar', dados: dadosOk });
    expect(res.status).toBe(403);
  });

  it('dados inválidos → 400 sem gravar', async () => {
    const { res } = await criarComo('uA', { ...dadosOk, precoVista: null, precoPrazo: null, prazoDias: null });
    expect(res.status).toBe(400);
    const r2 = await criarComo('uA', { ...dadosOk, fobCif: 'constructor' });
    expect(r2.res.status).toBe(400);
    expect(commits).toHaveLength(0);
  });

  it('preço fora do padrão exige confirmação; confirmado, grava com alerta', async () => {
    for (const [i, v] of [300, 305, 298].entries()) {
      semear(`cotacoesFonte/r${i}`, { produtoId: 'p1', localizacaoId: 'l1', unidade: 'R$/@', precoVista: v, precoPrazo: null, atualizadoEm: AGORA, empresaId: 'B' });
    }
    const primeiro = await criarComo('uA', { ...dadosOk, precoVista: 3000 });
    expect(primeiro.res.status).toBe(200);
    expect(primeiro.corpo).toMatchObject({ precisaConfirmar: true });
    expect(primeiro.corpo.aviso).toMatch(/acima/);
    expect(commits).toHaveLength(0);
    const segundo = await criarComo('uA', { ...dadosOk, precoVista: 3000 }, { confirmarAnomalia: true });
    expect(segundo.corpo.ok).toBe(true);
    expect(ler(`cotacoesFonte/${segundo.corpo.cotacao.id}`)!.alertaAnomalia).toMatch(/acima/);
  });
  it('uma cotação ativa por empresa + produto + praça: a 2ª vira 409 apontando a existente', async () => {
    const a = await criarComo('uA');
    expect(a.res.status).toBe(200);
    const b = await criarComo('uA2', { ...dadosOk, precoVista: 301 });
    expect(b.res.status).toBe(409);
    expect(b.corpo).toMatchObject({ error: expect.stringMatching(/Alterar/), cotacaoIdExistente: a.corpo.cotacao.id });
    // Outra empresa, mesmo produto e praça: pode.
    expect((await criarComo('uB')).res.status).toBe(200);
    // Excluída a primeira, a empresa pode criar de novo.
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: a.corpo.cotacao.id, motivo: 'Preço errado' })).status).toBe(200);
    expect((await criarComo('uA')).res.status).toBe(200);
  });

  it('amostra de anomalia: consulta ordenada por atualizadoEm (índice); sem o índice, cai na consulta antiga', async () => {
    for (const [i, v] of [300, 305, 298].entries()) {
      semear(`cotacoesFonte/r${i}`, { produtoId: 'p1', localizacaoId: 'l1', unidade: 'R$/@', precoVista: v, precoPrazo: null, atualizadoEm: AGORA, empresaId: 'B' });
    }
    const consultas = () => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).endsWith(':runQuery')).map(c => JSON.parse((c[1] as any).body).structuredQuery);
    expect((await criarComo('uA', { ...dadosOk, precoVista: 3000 })).corpo.precisaConfirmar).toBe(true);
    const ordenada = consultas().find(q => q.orderBy);
    expect(ordenada).toMatchObject({ orderBy: [{ field: { fieldPath: 'atualizadoEm' }, direction: 'DESCENDING' }], limit: 100 });
    expect(JSON.stringify(ordenada.where)).toContain('GREATER_THAN_OR_EQUAL');

    // Projeto ainda sem o índice: o Firestore recusa a consulta ordenada.
    vi.mocked(fetch).mockImplementation(async (url: any, init: any) => {
      if (String(url).endsWith(':runQuery') && JSON.parse(init.body).structuredQuery.orderBy) {
        return resposta(400, [{ error: { code: 400, message: 'The query requires an index. You can create it here: https://...', status: 'FAILED_PRECONDITION' } }]);
      }
      return fetchFalso(url, init);
    });
    const r = await criarComo('uA', { ...dadosOk, precoVista: 3000 });
    expect(r.res.status).toBe(200);
    expect(r.corpo.precisaConfirmar).toBe(true);
  });
  it('e-mail não confirmado: não publica (403 precisaConfirmarEmail); excluir continua liberado', async () => {
    const ok = await criarComo('uA');
    expect(ok.corpo.cotacao.ativa).toBe(true);
    sessao.atual = { uid: 'uA', email: 'uA@x.com', email_verified: false };
    const res = await chamar(cotacoesPost, { acao: 'criar', dados: { ...dadosOk, produtoId: 'p1', localizacaoId: 'l1' } });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ precisaConfirmarEmail: true });
    const upd = await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: ok.corpo.cotacao.id, dados: { precoVista: 301 } });
    expect(upd.status).toBe(403);
    const exc = await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: ok.corpo.cotacao.id, motivo: 'Preço errado' });
    expect(exc.status).toBe(200);
    expect(ler(`cotacoesFonte/${ok.corpo.cotacao.id}`)!.ativa).toBe(false);
  });

  it('ABORTED no commit (disputa momentânea): tenta de novo uma vez e grava', async () => {
    let vezes = 0;
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url: any, init: any) => {
      if (String(url).endsWith(':commit') && vezes++ === 0) return resposta(409, { error: { status: 'ABORTED' } });
      return original(url, init);
    });
    const { res } = await criarComo('uA');
    expect(res.status).toBe(200);
    expect(vezes).toBe(2);
  });
});

// ====================================================================
describe('fonte-cotacoes: atualizar / excluir / restaurar', () => {
  let id: string;
  beforeEach(async () => { id = (await criarComo('uA')).corpo.cotacao.id; commits = []; });
  const atualizarComo = async (uid: string | null, corpo: Record<string, any>) => {
    if (uid) comoUsuario(uid); else comoAdmin();
    const res = await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: id, ...corpo });
    return { res, corpo: await res.json() as any };
  };

  it('usuário de OUTRA empresa não altera nem exclui (403 + ACCESS_DENIED)', async () => {
    const a = await atualizarComo('uB', { dados: { precoVista: 1 } });
    expect(a.res.status).toBe(403);
    expect(a.corpo.error).toMatch(/outra empresa/);
    comoUsuario('uB');
    const e = await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'teste' });
    expect(e.status).toBe(403);
    expect(negados()).toHaveLength(1); // duas recusas no mesmo minuto → um registro
    expect(ler(`cotacoesFonte/${id}`)).toMatchObject({ precoVista: 300, versao: 1 });
  });

  it('colega comum da mesma empresa não altera cotação alheia; gerente altera', async () => {
    expect((await atualizarComo('uA2', { dados: { precoVista: 301 } })).res.status).toBe(403);
    expect((await atualizarComo('uGer', { dados: { precoVista: 301 } })).res.status).toBe(200);
  });

  it('não dá para trocar produto/praça nem enganar com empresaId do corpo', async () => {
    const r = await atualizarComo('uA', { dados: { produtoId: 'p2', precoVista: 301 } });
    expect(r.res.status).toBe(400);
    const r2 = await atualizarComo('uB', { dados: { precoVista: 301, empresaId: 'B', criadoPorUid: 'uB' } });
    expect(r2.res.status).toBe(403);
  });

  it('alterar só o preço a prazo mantém o à vista; versão registra só precoPrazo', async () => {
    const r = await atualizarComo('uA', { dados: { precoPrazo: 320 } });
    expect(r.res.status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)).toMatchObject({ precoVista: 300, precoPrazo: 320, prazoDias: 30, versao: 2 });
    const v2 = ler(`cotacoesFonte/${id}/versoes/2`)!;
    expect(v2.alteracoes).toEqual([{ campo: 'precoPrazo', antes: 310, depois: 320 }]);
    expect(v2.operacao).toBe('ALTERACAO');
    const escritaCotacao = commits[0].find((w: any) => w.update.name.endsWith(`/cotacoesFonte/${id}`));
    expect(escritaCotacao.updateMask.fieldPaths).not.toContain('precoVista');
    expect(escritaCotacao.currentDocument.updateTime).toBeTruthy();
    const ev = eventos().find(e => e.evento === 'PRICE_UPDATED')!;
    expect(ev).toMatchObject({ antes: { precoPrazo: 310 }, depois: { precoPrazo: 320 } });
  });

  it('alterar só o preço à vista mantém o a prazo', async () => {
    await atualizarComo('uA', { dados: { precoVista: 305 } });
    expect(ler(`cotacoesFonte/${id}`)).toMatchObject({ precoVista: 305, precoPrazo: 310, prazoDias: 30 });
    expect(ler(`cotacoesFonte/${id}/versoes/2`)!.alteracoes).toEqual([{ campo: 'precoVista', antes: 300, depois: 305 }]);
  });

  it('remover o preço a prazo é uma alteração; o histórico guarda o valor antigo', async () => {
    const r = await atualizarComo('uA', { dados: { precoPrazo: null } });
    expect(r.res.status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)).toMatchObject({ precoVista: 300, precoPrazo: null, prazoDias: null });
    const v2 = ler(`cotacoesFonte/${id}/versoes/2`)!;
    expect(v2.alteracoes).toEqual([{ campo: 'precoPrazo', antes: 310, depois: null }, { campo: 'prazoDias', antes: 30, depois: null }]);
    expect(ler(`cotacoesFonte/${id}/versoes/1`)).toMatchObject({ precoPrazo: 310, prazoDias: 30 });
  });

  it('sem mudança → semAlteracao, nada gravado', async () => {
    const r = await atualizarComo('uA', { dados: { precoVista: 300 } });
    expect(r.corpo.semAlteracao).toBe(true);
    expect(commits).toHaveLength(0);
  });

  it('admin: exige motivo e registra ADMIN_OVERRIDE', async () => {
    const sem = await atualizarComo(null, { dados: { precoVista: 299 } });
    expect(sem.res.status).toBe(400);
    const com = await atualizarComo(null, { dados: { precoVista: 299 }, motivo: 'Correção pedida pela empresa' });
    expect(com.res.status).toBe(200);
    expect(tipos()).toEqual(expect.arrayContaining(['PRICE_UPDATED', 'ADMIN_OVERRIDE']));
    expect(ler(`cotacoesFonte/${id}/versoes/2`)).toMatchObject({ adminOverride: true, motivo: 'Correção pedida pela empresa', porUid: 'adm' });
  });

  it('alteração concorrente → 409', async () => {
    antesDoCommit = () => { const d = docs.get(`${BASE}/cotacoesFonte/${id}`)!; d.updateTime = 'mudou-por-outro'; };
    const r = await atualizarComo('uA', { dados: { precoVista: 301 } });
    expect(r.res.status).toBe(409);
    expect(r.corpo.error).toMatch(/alterada por outra pessoa/);
    expect(ler(`cotacoesFonte/${id}/versoes/2`)).toBeNull();
  });

  it('empresa suspensa ou produto desautorizado depois: autor ainda EXCLUI, mas não altera', async () => {
    const emp = ler('fontesCotacao/A')!;
    semear('fontesCotacao/A', { ...emp, status: 'SUSPENDED', produtosAutorizados: [] });
    expect((await atualizarComo('uA', { dados: { precoVista: 301 } })).res.status).toBe(403);
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Tirando do ar' })).status).toBe(200);
    comoUsuario('uB');
    expect((await chamar(cotacoesPost, { acao: 'restaurar', cotacaoId: id, motivo: 'tentativa' })).status).toBe(403);
  });

  it('empresa muda entre a leitura e a gravação → 409 "permissões mudaram"', async () => {
    antesDoCommit = () => tocar('fontesCotacao/A');
    const r = await atualizarComo('uA', { dados: { precoVista: 301 } });
    expect(r.res.status).toBe(409);
    expect(r.corpo.error).toBe('Suas permissões mudaram; tente de novo.');
  });

  it('exclusão lógica com motivo; excluída não altera; restaurar volta', async () => {
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id })).status).toBe(400);
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' })).status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)).toMatchObject({ excluidoPorUid: 'uA', motivoExclusao: 'Preço errado', versao: 2, precoVista: 300 });
    expect(ler(`cotacoesFonte/${id}/versoes/2`)!.operacao).toBe('EXCLUSAO');
    expect((await atualizarComo('uA', { dados: { precoVista: 1 } })).res.status).toBe(409);
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'restaurar', cotacaoId: id, motivo: 'Estava certo' })).status).toBe(200);
    const c = ler(`cotacoesFonte/${id}`)!;
    expect(c.excluidoEm).toBeUndefined();
    expect(c.versao).toBe(3);
    expect(c.ativa).toBe(true);
    expect(tipos()).toEqual(expect.arrayContaining(['PRICE_DELETED', 'PRICE_RESTORED']));
  });

  it('restaurar é recusado se a empresa já tem outra cotação ativa da mesma chave', async () => {
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' })).status).toBe(200);
    const nova = await criarComo('uA', { ...dadosOk, precoVista: 302 });
    expect(nova.res.status).toBe(200);
    const r = await chamar(cotacoesPost, { acao: 'restaurar', cotacaoId: id, motivo: 'Estava certo' });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ cotacaoIdExistente: nova.corpo.cotacao.id });
    expect(ler(`cotacoesFonte/${id}`)!.excluidoEm).toBeDefined();
  });
});

describe('fonte-cotacoes: minhaEmpresa', () => {
  it('devolve só nome, status e listas autorizadas da própria empresa', async () => {
    comoUsuario('uA');
    const r = await (await chamar(cotacoesPost, { acao: 'minhaEmpresa' })).json() as any;
    expect(r.empresa).toEqual({ id: 'A', nomeFantasia: 'Frigorífico A', status: 'VERIFIED', produtosAutorizados: ['p1'], pracasAutorizadas: ['l1'] });
    expect(r.usuario).toMatchObject({ uid: 'uA', empresaId: 'A' });
    comoUsuario('ninguem');
    expect((await chamar(cotacoesPost, { acao: 'minhaEmpresa' })).status).toBe(404);
  });
});

// ====================================================================
describe('fonte-convite', () => {
  async function gerar(email = 'nova@frig.com') {
    comoAdmin();
    const res = await chamar(adminPost, { acao: 'gerarConvite', empresaId: 'A', email, nome: 'Nova Pessoa', papel: 'SOURCE_USER' });
    const corpo = await res.json() as any;
    sessao.atual = null;
    return { res, corpo, token: new URL(corpo.link).searchParams.get('convite')! };
  }
  const ativar = (token: string, extra: Record<string, any> = {}, headers?: Record<string, string>) =>
    chamar(convitePost, { acao: 'ativar', token, senha: 'segura123', aceitoTermo: true, termoVersao: TERMO_FONTE_VERSAO, ...extra }, { headers });

  it('o token nunca é gravado em texto puro; só o hash', async () => {
    const { res, corpo, token } = await gerar();
    expect(res.status).toBe(200);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const tudo = JSON.stringify([...docs.values()]);
    expect(tudo).not.toContain(token);
    expect(ler(`convitesFonte/${corpo.conviteId}`)).toMatchObject({ tokenHash: await sha256Hex(token), status: 'ENVIADO', email: 'nova@frig.com' });
    expect(tipos()).toContain('INVITE_CREATED');
  });

  it('novo convite para o mesmo e-mail cancela o anterior', async () => {
    const a = await gerar();
    await gerar();
    expect(ler(`convitesFonte/${a.corpo.conviteId}`)!.status).toBe('CANCELADO');
  });

  it('verificar devolve só o necessário', async () => {
    const { token } = await gerar();
    const r = await (await chamar(convitePost, { acao: 'verificar', token })).json() as any;
    expect(r).toEqual({
      valido: true, empresaNome: 'Frigorífico A', emailMascarado: 'no***@frig.com', nome: 'Nova Pessoa', contaExistente: false,
      termoVersao: TERMO_FONTE_VERSAO, termoTexto: TERMO_FONTE_TEXTO,
    });
    const falso = await (await chamar(convitePost, { acao: 'verificar', token: 'x'.repeat(43) })).json() as any;
    expect(falso).toEqual({ valido: false, motivo: expect.any(String) });
  });

  it('ativa: cria a conta (senha só vai ao Authentication), vínculo, termo e auditoria; uso único', async () => {
    const { token, corpo: conv } = await gerar();
    const res = await ativar(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, email: 'nova@frig.com', contaCriada: true });
    const criada = chamadasAuth.find(c => c.tipo === 'criar')!.corpo;
    // Ninguém provou ser dono do e-mail (link vai por WhatsApp).
    expect(criada).toMatchObject({ email: 'nova@frig.com', emailVerified: false, displayName: 'Nova Pessoa' });
    expect(JSON.stringify([...docs.values()])).not.toContain('segura123');
    const uid = contas.get('nova@frig.com')!.localId;
    expect(ler(`usuariosFonte/${uid}`)).toMatchObject({
      empresaId: 'A', papel: 'SOURCE_USER', ativo: true, termoVersao: TERMO_FONTE_VERSAO, termoHash: await sha256Hex(TERMO_FONTE_TEXTO),
    });
    expect(ler(`convitesFonte/${conv.conviteId}`)).toMatchObject({ status: 'UTILIZADO', usadoPorUid: uid });
    expect(ler('fontesCotacaoPublico/A')).toMatchObject({ verificada: true, nomeFantasia: 'Frigorífico A', status: 'VERIFIED' });
    expect(tipos()).toEqual(expect.arrayContaining(['INVITE_ACCEPTED', 'PASSWORD_CREATED', 'TERM_ACCEPTED', 'USER_CREATED']));
    expect(eventos().find(e => e.evento === 'TERM_ACCEPTED')).toMatchObject({ ip: '203.0.113.9', userAgent: 'teste/1.0' });

    const segunda = await ativar(token);
    expect(segunda.status).toBe(409);
    expect(((await segunda.json()) as any).error).toMatch(/já foi utilizado/);
  });

  it('duas ativações simultâneas: a pré-condição do commit deixa só uma passar', async () => {
    const { token, corpo: conv } = await gerar();
    // Outra pessoa usou o convite entre a leitura e o commit.
    antesDoCommit = () => {
      const d = docs.get(`${BASE}/convitesFonte/${conv.conviteId}`)!;
      d.fields = paraCampos({ ...deCampos(d.fields), status: 'UTILIZADO', usadoPorUid: 'outro' });
      d.updateTime = 'usado-por-outro';
    };
    const res = await ativar(token);
    expect(res.status).toBe(409);
    const corpo = await res.json() as any;
    expect(corpo.error).toMatch(/foi criada.*já foi utilizado/);
    expect(corpo.precisaLogin).toBeUndefined();
    expect([...docs.keys()].some(k => k.includes('/usuariosFonte/novo_'))).toBe(false);
    // A criação da conta fica auditada mesmo sem a ativação.
    expect(tipos()).toEqual(['INVITE_CREATED', 'PASSWORD_CREATED']);
  });

  it('ativação e suspensão da empresa ao mesmo tempo → 409, sem selo velho', async () => {
    const { token } = await gerar();
    antesDoCommit = () => {
      const d = docs.get(`${BASE}/fontesCotacao/A`)!;
      d.fields = paraCampos({ ...deCampos(d.fields), status: 'SUSPENDED' });
      tocar('fontesCotacao/A');
    };
    const res = await ativar(token);
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error).toMatch(/não está habilitada/);
    expect(ler('fontesCotacaoPublico/A')).toBeNull();
  });

  it('conflito passageiro (empresa tocada sem mudar status): relê e conclui na 2ª tentativa', async () => {
    const { token } = await gerar();
    antesDoCommit = () => tocar('fontesCotacao/A');
    const res = await ativar(token);
    expect(res.status).toBe(200);
    const uid = contas.get('nova@frig.com')!.localId;
    expect(ler(`usuariosFonte/${uid}`)).toMatchObject({ empresaId: 'A', ativo: true });
    expect(ler('fontesCotacaoPublico/A')).toMatchObject({ verificada: true });
    expect(tipos().filter(t => t === 'PASSWORD_CREATED')).toHaveLength(1);
  });

  it('conflito nas duas tentativas com conta criada: 409 precisaLogin, e a senha criada fica auditada', async () => {
    const { token } = await gerar();
    let vezes = 0;
    const tocarDeNovo = () => { tocar('fontesCotacao/A'); if (++vezes < 2) antesDoCommit = tocarDeNovo; };
    antesDoCommit = tocarDeNovo;
    const res = await ativar(token);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ precisaLogin: true, contaCriada: true, email: 'nova@frig.com', error: expect.stringMatching(/senha que você acabou de criar/) });
    expect([...docs.keys()].some(k => k.includes('/usuariosFonte/novo_'))).toBe(false);
    expect(tipos()).toEqual(['INVITE_CREATED', 'PASSWORD_CREATED']);
    // Entrando com a conta criada, o mesmo convite conclui.
    const uid = contas.get('nova@frig.com')!.localId;
    const r2 = await ativar(token, { senha: '' }, { Authorization: `Bearer idtoken:${uid}:nova@frig.com` });
    expect(r2.status).toBe(200);
    expect(ler(`usuariosFonte/${uid}`)).toMatchObject({ empresaId: 'A', ativo: true });
  });

  it('token com formato inválido ou ação desconhecida: recusa sem gerar token do Google', async () => {
    vi.mocked(getGoogleAccessToken).mockClear();
    const v = await (await chamar(convitePost, { acao: 'verificar', token: 'lixo' })).json() as any;
    expect(v.valido).toBe(false);
    expect((await chamar(convitePost, { acao: 'ativar', token: 'lixo', aceitoTermo: true, termoVersao: TERMO_FONTE_VERSAO })).status).toBe(404);
    expect((await chamar(convitePost, { acao: 'outra', token: 'x'.repeat(43) })).status).toBe(400);
    expect(getGoogleAccessToken).not.toHaveBeenCalled();
  });

  it('convite expirado é recusado', async () => {
    const { token, corpo: conv } = await gerar();
    const d = docs.get(`${BASE}/convitesFonte/${conv.conviteId}`)!;
    d.fields.expiraEm = { stringValue: DIAS(-1) };
    expect((await ativar(token)).status).toBe(409);
    expect(chamadasAuth.some(c => c.tipo === 'criar')).toBe(false);
  });

  it('termo de outra versão, termo não aceito ou senha fraca → 400', async () => {
    const { token } = await gerar();
    expect((await ativar(token, { termoVersao: '1999-01-01' })).status).toBe(400);
    expect((await ativar(token, { aceitoTermo: false })).status).toBe(400);
    expect((await ativar(token, { senha: 'abcdefgh' })).status).toBe(400);
    expect(chamadasAuth.some(c => c.tipo === 'criar')).toBe(false);
  });

  it('e-mail com conta existente: exige login da própria conta e não mexe na senha', async () => {
    contas.set('nova@frig.com', { localId: 'antigo' });
    const { token } = await gerar();
    const semLogin = await ativar(token);
    expect(semLogin.status).toBe(409);
    expect(((await semLogin.json()) as any).precisaLogin).toBe(true);
    const outraConta = await ativar(token, {}, { Authorization: 'Bearer idtoken:outro:outro@x.com' });
    expect(outraConta.status).toBe(409);
    const ok = await ativar(token, {}, { Authorization: 'Bearer idtoken:antigo:nova@frig.com' });
    expect(ok.status).toBe(200);
    expect(chamadasAuth.some(c => c.tipo === 'criar')).toBe(false);
    expect(tipos()).not.toContain('PASSWORD_CREATED');
    expect(ler('usuariosFonte/antigo')).toMatchObject({ empresaId: 'A', ativo: true });
  });

  it('corpo maior que 10 KB → 413', async () => {
    const res = await chamar(convitePost, null, { bruto: JSON.stringify({ acao: 'verificar', token: 'x'.repeat(11_000) }) });
    expect(res.status).toBe(413);
  });
});

// ====================================================================
describe('admin-fontes', () => {
  const empresaNova = {
    razaoSocial: 'Nova Carnes Ltda', nomeFantasia: 'Nova Carnes', cnpj: '11.444.777/0001-61', estado: 'ba', cidade: 'Jequié', tipo: 'FRIGORIFICO',
    produtosAutorizados: ['p1'], pracasAutorizadas: ['l1'], responsavel: { nome: 'Carlos', email: 'Carlos@Nova.com' },
  };

  it('só admin entra', async () => {
    comoUsuario('uA');
    expect((await chamar(adminPost, { acao: 'listar' })).status).toBe(403);
  });

  it('CNPJ único de verdade: guarda fontesCnpj criada no mesmo commit; troca de CNPJ move a guarda', async () => {
    comoAdmin();
    docs.delete(`${BASE}/fontesCotacao/B`); // libera o CNPJ usado no teste
    const r1 = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: empresaNova });
    expect(r1.status).toBe(200);
    const { empresa } = await r1.json() as any;
    expect(ler('fontesCnpj/11444777000161')).toEqual({ empresaId: empresa.id });
    // Outro cadastro simultâneo com o mesmo CNPJ: a consulta não vê (ainda
    // não gravado), mas a guarda existe → recusado.
    docs.delete(`${BASE}/fontesCotacao/${empresa.id}`);
    expect((await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...empresaNova, razaoSocial: 'Outra Ltda' } })).status).toBe(409);
    // Empresa antiga sem guarda ganha a guarda ao ser salva; trocar o CNPJ apaga a antiga.
    const a = ler('fontesCotacao/A')!;
    const r2 = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...a, id: 'A', cnpj: '11222333000181', telefone: '71 9999-0000' } });
    expect(r2.status).toBe(200);
    expect(ler('fontesCnpj/11222333000181')).toEqual({ empresaId: 'A' });
    const r3 = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...a, id: 'A', cnpj: '19131243000197' } });
    expect(r3.status).toBe(200);
    expect(ler('fontesCnpj/11222333000181')).toBeNull();
    expect(ler('fontesCnpj/19131243000197')).toEqual({ empresaId: 'A' });
  });

  it('cria empresa PENDING com autoria do servidor, projeção pública e auditoria', async () => {
    comoAdmin();
    docs.delete(`${BASE}/fontesCotacao/B`); // libera o CNPJ usado no teste
    const res = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...empresaNova, status: 'VERIFIED', criadoPorUid: 'x' } });
    expect(res.status).toBe(200);
    const { empresa } = await res.json() as any;
    expect(ler(`fontesCotacao/${empresa.id}`)).toMatchObject({
      status: 'PENDING', criadoPorUid: 'adm', cnpj: '11444777000161', cnpjValido: true, estado: 'BA', responsavel: { email: 'carlos@nova.com' },
    });
    expect(ler(`fontesCotacaoPublico/${empresa.id}`)).toEqual({
      id: empresa.id, nomeFantasia: 'Nova Carnes', tipo: 'FRIGORIFICO', estado: 'BA', cidade: 'Jequié', verificada: false, status: 'PENDING',
    });
    expect(tipos()).toEqual(expect.arrayContaining(['COMPANY_CREATED', 'PERMISSION_CHANGED']));
  });

  it('recusa produto/praça fora do catálogo e CNPJ repetido', async () => {
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...empresaNova, produtosAutorizados: ['naoexiste'] } })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...empresaNova, pracasAutorizadas: ['naoexiste'] } })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'salvarEmpresa', empresa: empresaNova })).status).toBe(409); // CNPJ da empresa B
  });

  it('item apagado do catálogo que já estava autorizado sai da lista com aviso (não trava o cadastro)', async () => {
    comoAdmin();
    const atual = ler('fontesCotacao/A')!;
    const doc = docs.get(`${BASE}/fontesCotacao/A`)!;
    doc.fields = paraCampos({ ...atual, produtosAutorizados: ['p1', 'apagado'] });
    const res = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...atual, id: 'A', produtosAutorizados: ['p1', 'apagado'] } });
    expect(res.status).toBe(200);
    const corpo = await res.json() as any;
    expect(corpo.avisos).toEqual([expect.stringMatching(/1 produto/)]);
    expect(ler('fontesCotacao/A')!.produtosAutorizados).toEqual(['p1']);
    // Id novo que não existe continua sendo erro.
    const r2 = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...atual, id: 'A', produtosAutorizados: ['p1', 'outroInexistente'] } });
    expect(r2.status).toBe(400);
  });

  it('mudança de permissões registra antes/depois', async () => {
    comoAdmin();
    const atual = ler('fontesCotacao/A')!;
    const res = await chamar(adminPost, { acao: 'salvarEmpresa', empresa: { ...atual, id: 'A', produtosAutorizados: ['p1', 'p2'] } });
    expect(res.status).toBe(200);
    const ev = eventos().find(e => e.evento === 'PERMISSION_CHANGED')!;
    expect(ev.antes).toEqual({ produtosAutorizados: ['p1'], pracasAutorizadas: ['l1'] });
    expect(ev.depois).toEqual({ produtosAutorizados: ['p1', 'p2'], pracasAutorizadas: ['l1'] });
  });

  it('suspender: auditoria e projeção pública; a fonte perde a publicação', async () => {
    comoAdmin();
    const res = await chamar(adminPost, { acao: 'alterarStatusEmpresa', empresaId: 'A', status: 'SUSPENDED', motivo: 'Denúncia' });
    expect(res.status).toBe(200);
    expect(ler('fontesCotacaoPublico/A')).toMatchObject({ status: 'SUSPENDED', verificada: false });
    expect(tipos()).toContain('COMPANY_SUSPENDED');
    expect((await criarComo('uA')).res.status).toBe(403);
  });

  it('mudança de status concorrente com ativação/revogação → 409', async () => {
    comoAdmin();
    antesDoCommit = () => tocar('fontesCotacao/A');
    expect((await chamar(adminPost, { acao: 'alterarStatusEmpresa', empresaId: 'A', status: 'SUSPENDED', motivo: 'Denúncia' })).status).toBe(409);
    antesDoCommit = () => tocar('fontesCotacao/A');
    expect((await chamar(adminPost, { acao: 'revogarUsuario', uid: 'uA', motivo: 'Saiu' })).status).toBe(409);
    expect(ler('usuariosFonte/uA')!.ativo).toBe(true);
  });

  it('revogar usuário recalcula o selo', async () => {
    comoAdmin();
    for (const u of ['uA2', 'uGer', 'uSemTermo']) docs.delete(`${BASE}/usuariosFonte/${u}`);
    const res = await chamar(adminPost, { acao: 'revogarUsuario', uid: 'uA', motivo: 'Saiu da empresa' });
    expect(res.status).toBe(200);
    expect(ler('usuariosFonte/uA')).toMatchObject({ ativo: false, revogadoPorUid: 'adm' });
    expect(ler('fontesCotacaoPublico/A')).toMatchObject({ verificada: false });
    expect(tipos()).toContain('USER_DISABLED');
  });

  it('listar: convite vencido aparece como EXPIRADO e sem tokenHash', async () => {
    semear('convitesFonte/c1', { empresaId: 'A', email: 'a@a.com', nome: 'A', papel: 'SOURCE_USER', tokenHash: 'h', status: 'ENVIADO', expiraEm: DIAS(-1), criadoPorUid: 'adm', criadoEm: AGORA });
    comoAdmin();
    const r = await (await chamar(adminPost, { acao: 'listar' })).json() as any;
    expect(r.convites[0]).toMatchObject({ id: 'c1', status: 'EXPIRADO' });
    expect(r.convites[0].tokenHash).toBeUndefined();
    expect(r.empresas.map((e: any) => e.id)).toEqual(expect.arrayContaining(['A', 'B', 'S']));
    expect(r.usuarios.length).toBeGreaterThan(0);
    // A auditoria vem à parte (aba própria), não na listagem principal.
    expect(r.auditoria).toBeUndefined();
    const a = await (await chamar(adminPost, { acao: 'listarAuditoria' })).json() as any;
    expect(Array.isArray(a.auditoria)).toBe(true);
    expect(Array.isArray(a.auditoriaNegados)).toBe(true);
  });

  it('listar: recusas vêm à parte e não empurram eventos reais', async () => {
    semear('auditoriaFonte/e1', { evento: 'PRICE_CREATED', porUid: 'uA', requestId: 'r', em: AGORA });
    for (let i = 0; i < 60; i++) semear(`auditoriaFonteNegados/n${i}`, { evento: 'ACCESS_DENIED', porUid: `u${i}`, requestId: 'r', em: AGORA });
    comoAdmin();
    const r = await (await chamar(adminPost, { acao: 'listarAuditoria' })).json() as any;
    expect(r.auditoria.map((e: any) => e.id)).toEqual(['e1']);
    expect(r.auditoriaNegados).toHaveLength(50);
  });
});

// ====================================================================
describe('P3: eventos de status, auditor, catálogo e limite do convite', () => {
  it('primeira verificação = COMPANY_VERIFIED; inativar = COMPANY_INACTIVATED; voltar de suspensa = COMPANY_REACTIVATED', async () => {
    comoAdmin();
    semear('fontesCotacao/P', empresaBase('P', { status: 'PENDING', cnpj: '19131243000197' }));
    expect((await chamar(adminPost, { acao: 'alterarStatusEmpresa', empresaId: 'P', status: 'VERIFIED', motivo: 'Documentos ok' })).status).toBe(200);
    expect((await chamar(adminPost, { acao: 'alterarStatusEmpresa', empresaId: 'P', status: 'INACTIVE', motivo: 'Encerrou' })).status).toBe(200);
    expect((await chamar(adminPost, { acao: 'alterarStatusEmpresa', empresaId: 'P', status: 'VERIFIED', motivo: 'Voltou' })).status).toBe(200);
    expect(tipos()).toEqual(['COMPANY_VERIFIED', 'COMPANY_INACTIVATED', 'COMPANY_REACTIVATED']);
  });

  it('auditor: admin habilita por e-mail; auditor só lê; revogado perde o acesso', async () => {
    contas.set('aud@x.com', { localId: 'uAud' });
    comoUsuario('uAud', 'aud@x.com');
    expect((await chamar(auditoriaPost, { acao: 'listar' })).status).toBe(403);
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'adicionarAuditor', email: 'semconta@x.com' })).status).toBe(404);
    expect((await chamar(adminPost, { acao: 'adicionarAuditor', email: 'AUD@x.com' })).status).toBe(200);
    expect(ler('auditoresFonte/uAud')).toMatchObject({ uid: 'uAud', email: 'aud@x.com', ativo: true, criadoPorUid: 'adm' });
    comoUsuario('uAud', 'aud@x.com');
    const r = await chamar(auditoriaPost, { acao: 'listar' });
    expect(r.status).toBe(200);
    const corpo = await r.json() as any;
    expect(corpo.empresas.length).toBeGreaterThan(0);
    const aud = await (await chamar(auditoriaPost, { acao: 'listarAuditoria' })).json() as any;
    expect(aud.auditoria.map((e: any) => e.evento)).toContain('AUDITOR_ADDED');
    // Nenhuma ação de escrita existe para o auditor.
    expect((await chamar(auditoriaPost, { acao: 'salvarEmpresa' })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'listar' })).status).toBe(403);
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'removerAuditor', uid: 'uAud' })).status).toBe(400); // sem motivo
    expect((await chamar(adminPost, { acao: 'removerAuditor', uid: 'uAud', motivo: 'Fim do contrato' })).status).toBe(200);
    comoUsuario('uAud', 'aud@x.com');
    expect((await chamar(auditoriaPost, { acao: 'listar' })).status).toBe(403);
    expect(tipos()).toEqual(expect.arrayContaining(['AUDITOR_ADDED', 'AUDITOR_REMOVED']));
  });

  it('catálogo: só admin; salvar grava item + CATALOG_CHANGED no mesmo commit', async () => {
    comoUsuario('uA');
    expect((await chamar(catalogoPost, { acao: 'salvarProduto', item: { nome: 'X', categoria: 'Y', icone: 'z' } })).status).toBe(403);
    comoAdmin();
    const r = await chamar(catalogoPost, { acao: 'salvarProduto', id: 'p1', item: { nome: 'Boi gordo (padrão)', categoria: 'Pecuária', icone: 'x' } });
    expect(r.status).toBe(200);
    expect(ler('cotacoesManuais_produtos/p1')).toEqual({ nome: 'Boi gordo (padrão)', categoria: 'Pecuária', icone: 'x' });
    expect(commits).toHaveLength(1);
    const ev = eventos().find(e => e.evento === 'CATALOG_CHANGED')!;
    expect(ev).toMatchObject({ alvo: 'cotacoesManuais_produtos/p1', antes: { nome: 'Boi gordo' }, depois: { nome: 'Boi gordo (padrão)' } });
    // A e B autorizam p1: a renomeação registra as empresas afetadas.
    expect(ev.depois.empresasAfetadas).toEqual(expect.arrayContaining(['A', 'B']));
    expect((await chamar(catalogoPost, { acao: 'salvarLocalizacao', item: { pais: 'Brasil', estado: 'Bahia', local: 'Jequié', tipoLocal: 'outro' } })).status).toBe(400);
  });

  it('catálogo: apagar item autorizado tira das empresas com PERMISSION_CHANGED de cada uma', async () => {
    comoAdmin();
    const r = await chamar(catalogoPost, { acao: 'excluirLocalizacao', id: 'l1' });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ empresasAfetadas: 3 });
    expect(ler('cotacoesManuais_localizacoes/l1')).toBeNull();
    for (const e of ['A', 'B', 'S']) expect(ler(`fontesCotacao/${e}`)!.pracasAutorizadas).toEqual([]);
    expect(tipos().filter(t => t === 'PERMISSION_CHANGED')).toHaveLength(3);
    expect(tipos()).toContain('CATALOG_CHANGED');
  });

  it(`convite: mais de ${LIMITE_CONVITE_POR_HORA} tentativas por hora do mesmo IP → 429`, async () => {
    for (let i = 0; i < LIMITE_CONVITE_POR_HORA; i++) {
      expect((await chamar(convitePost, { acao: 'verificar', token: 'x'.repeat(43) })).status).toBe(200);
    }
    const r = await chamar(convitePost, { acao: 'verificar', token: 'x'.repeat(43) });
    expect(r.status).toBe(429);
    // Outro IP não é afetado; o IP não é gravado em texto.
    expect((await chamar(convitePost, { acao: 'verificar', token: 'x'.repeat(43) }, { headers: { 'CF-Connecting-IP': '198.51.100.7' } })).status).toBe(200);
    expect(JSON.stringify([...docs.keys()])).not.toContain('203.0.113.9');
  });
});

// ====================================================================
describe('Admin sobre quem entrou pelo convite: suspender, reativar, cancelar, papel, bloqueio', () => {
  it('suspender (reversível): não publica e perde o selo; reativar devolve; motivo obrigatório', async () => {
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'suspenderUsuario', uid: 'uA' })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'suspenderUsuario', uid: 'uA', motivo: 'Preço suspeito' })).status).toBe(200);
    expect(ler('usuariosFonte/uA')).toMatchObject({ ativo: false, suspensoPorUid: 'adm' });
    expect((await criarComo('uA')).res.status).toBe(403);
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'suspenderUsuario', uid: 'uA', motivo: 'De novo' })).status).toBe(409);
    expect((await chamar(adminPost, { acao: 'reativarUsuario', uid: 'uA', motivo: 'Esclarecido' })).status).toBe(200);
    const u = ler('usuariosFonte/uA')!;
    expect(u.ativo).toBe(true);
    expect(u.suspensoEm).toBeUndefined();
    expect((await criarComo('uA')).res.status).toBe(200);
    expect(tipos()).toEqual(expect.arrayContaining(['USER_SUSPENDED', 'USER_REACTIVATED']));
  });

  it('cancelar acesso é definitivo: vale para suspenso, e revogado não é reativado', async () => {
    comoAdmin();
    await chamar(adminPost, { acao: 'suspenderUsuario', uid: 'uA2', motivo: 'Averiguação' });
    expect((await chamar(adminPost, { acao: 'revogarUsuario', uid: 'uA2', motivo: 'Saiu da empresa' })).status).toBe(200);
    expect(ler('usuariosFonte/uA2')).toMatchObject({ ativo: false, revogadoPorUid: 'adm' });
    expect(ler('usuariosFonte/uA2')!.suspensoEm).toBeUndefined();
    const r = await chamar(adminPost, { acao: 'reativarUsuario', uid: 'uA2', motivo: 'Voltou' });
    expect(r.status).toBe(409);
    expect(((await r.json()) as any).error).toMatch(/novo convite/);
    expect((await chamar(adminPost, { acao: 'revogarUsuario', uid: 'uA2', motivo: 'De novo' })).status).toBe(409);
  });

  it('trocar o papel (Usuário ↔ Gerente) com PERMISSION_CHANGED; o novo papel vale na hora', async () => {
    const outra = (await criarComo('uA2')).corpo.cotacao.id; // criada por uA2
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: outra, dados: { precoVista: 301 } })).status).toBe(403);
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'alterarPapel', uid: 'uA', papel: 'ADMIN', motivo: 'x y z' })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'alterarPapel', uid: 'uA', papel: 'SOURCE_MANAGER', motivo: 'Promovido a gerente' })).status).toBe(200);
    expect(ler('usuariosFonte/uA')!.papel).toBe('SOURCE_MANAGER');
    expect(eventos().find(e => e.evento === 'PERMISSION_CHANGED')).toMatchObject({ antes: { papel: 'SOURCE_USER' }, depois: { papel: 'SOURCE_MANAGER' } });
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: outra, dados: { precoVista: 301 } })).status).toBe(200);
  });

  it('conta bloqueada pelo admin (assinatura "Bloqueada") não publica; excluir continua', async () => {
    const id = (await criarComo('uA')).corpo.cotacao.id;
    semear('subscriptions/uA', { status: 'Bloqueada' });
    const r = await criarComo('uA', { ...dadosOk, localizacaoId: 'l1', produtoId: 'p1' });
    expect(r.res.status).toBe(403);
    expect(r.corpo.error).toMatch(/bloqueada/);
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' })).status).toBe(200);
  });
});

// ====================================================================
describe('Histórico público pelo servidor', () => {
  it('devolve só versão, data, operação e preços; excluída não tem histórico público', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    // O fake não entende runQuery em subcoleção: responde com as versões gravadas.
    const original = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url: any, init: any) => {
      if (String(url).includes(`/cotacoesFonte/${id}:runQuery`)) {
        const q = JSON.parse(init.body).structuredQuery;
        expect(q.from[0].collectionId).toBe('versoes');
        const v = docs.get(`${BASE}/cotacoesFonte/${id}/versoes/1`)!;
        return resposta(200, [{ document: { name: 'x', fields: v.fields, updateTime: v.updateTime } }]);
      }
      return original(url, init);
    });
    comoUsuario('qualquer');
    const { onRequestPost: historicoPost } = await import('./historico-cotacao');
    const r = await chamar(historicoPost, { cotacaoId: id });
    expect(r.status).toBe(200);
    const { versoes } = await r.json() as any;
    expect(versoes).toEqual([{ versao: 1, em: expect.any(String), operacao: 'CRIACAO', precoVista: 300, precoPrazo: 310, prazoDias: 30 }]);
    expect(JSON.stringify(versoes)).not.toContain('uA');
    comoUsuario('uA');
    await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' });
    comoUsuario('qualquer');
    expect((await chamar(historicoPost, { cotacaoId: id })).status).toBe(404);
  });
});

// ====================================================================
describe('Backup e limpeza (admin)', () => {
  it('só admin; página repassa os documentos do Firestore; cursor fora do banco é recusado', async () => {
    const { onRequestPost: backupPost } = await import('./admin-backup');
    comoUsuario('uA');
    expect((await chamar(backupPost, { acao: 'colecoes' })).status).toBe(403);
    comoAdmin();
    const r = await chamar(backupPost, { acao: 'pagina', colecao: 'fontesCotacao' });
    expect(r.status).toBe(200);
    const linhas = await r.json() as any[];
    expect(linhas.map(l => l.document.name.split('/').pop()).sort()).toEqual(['A', 'B', 'S']);
    expect(linhas[0].document.fields).toBeDefined(); // formato do Firestore, sem decodificar
    expect((await chamar(backupPost, { acao: 'pagina', colecao: 'fontesCotacao', depois: 'projects/outro/x' })).status).toBe(400);
    expect((await chamar(backupPost, { acao: 'pagina', colecao: '../x' })).status).toBe(400);
  });

  it('limpar contadores apaga só os vencidos', async () => {
    const { onRequestPost: backupPost } = await import('./admin-backup');
    docs.set(`${BASE}/limiteConvite/velho`, { fields: { expiraEm: { timestampValue: '2020-01-01T00:00:00Z' }, n: { integerValue: '3' } }, updateTime: novoTempo() });
    docs.set(`${BASE}/limiteConvite/novo`, { fields: { expiraEm: { timestampValue: '2999-01-01T00:00:00Z' }, n: { integerValue: '1' } }, updateTime: novoTempo() });
    semear('usoIA/u_2020-01-01', { uid: 'u', dia: '2020-01-01', usos: 5 });
    semear('usoIA/u_2999-01-01', { uid: 'u', dia: '2999-01-01', usos: 1 });
    comoAdmin();
    const r = await chamar(backupPost, { acao: 'limparContadores' });
    expect(await r.json()).toMatchObject({ ok: true, apagados: 2 });
    expect(docs.has(`${BASE}/limiteConvite/velho`)).toBe(false);
    expect(docs.has(`${BASE}/limiteConvite/novo`)).toBe(true);
    expect(ler('usoIA/u_2020-01-01')).toBeNull();
    expect(ler('usoIA/u_2999-01-01')).not.toBeNull();
  });
});

// ====================================================================
describe('Equipe pelo gerente, permissão por pessoa, troca de e-mail e sessões', () => {
  const equipe = async (uid: string, corpo: Record<string, any>) => {
    comoUsuario(uid);
    const { onRequestPost } = await import('./fonte-equipe');
    const res = await chamar(onRequestPost, corpo);
    return { res, corpo: await res.json() as any };
  };

  it('gerente lista, convida (sempre usuário comum), suspende, reativa e cancela acesso da própria equipe', async () => {
    expect((await equipe('uA', { acao: 'listar' })).res.status).toBe(403); // usuário comum
    const l = await equipe('uGer', { acao: 'listar' });
    expect(l.res.status).toBe(200);
    expect(l.corpo.usuarios.map((u: any) => u.uid)).toEqual(expect.arrayContaining(['uA', 'uA2', 'uGer']));
    const c = await equipe('uGer', { acao: 'convidar', email: 'novo@frig.com', nome: 'Novo', papel: 'SOURCE_MANAGER' });
    expect(c.res.status).toBe(200);
    expect(c.corpo.link).toMatch(/\?convite=/);
    expect(ler(`convitesFonte/${c.corpo.conviteId}`)).toMatchObject({ papel: 'SOURCE_USER', criadoPorUid: 'uGer', empresaId: 'A' });
    expect((await equipe('uGer', { acao: 'suspender', uid: 'uA', motivo: 'Averiguação' })).res.status).toBe(200);
    expect(ler('usuariosFonte/uA')).toMatchObject({ ativo: false, suspensoPorUid: 'uGer' });
    expect((await equipe('uGer', { acao: 'reativar', uid: 'uA', motivo: 'Esclarecido' })).res.status).toBe(200);
    expect((await equipe('uGer', { acao: 'revogar', uid: 'uA2', motivo: 'Saiu' })).res.status).toBe(200);
    // Limites: outra empresa, a si mesmo, outro gerente.
    expect((await equipe('uGer', { acao: 'suspender', uid: 'uB', motivo: 'xxx' })).res.status).toBe(404);
    expect((await equipe('uGer', { acao: 'suspender', uid: 'uGer', motivo: 'xxx' })).res.status).toBe(403);
    semear('usuariosFonte/uGer2', usuarioBase('uGer2', 'A', { papel: 'SOURCE_MANAGER' }));
    expect((await equipe('uGer', { acao: 'suspender', uid: 'uGer2', motivo: 'xxx' })).res.status).toBe(403);
    expect(eventos().filter(e => e.porUid === 'uGer').map(e => e.evento)).toEqual(expect.arrayContaining(['INVITE_CREATED', 'USER_SUSPENDED', 'USER_REACTIVATED', 'USER_DISABLED']));
  });

  it('permissão por pessoa: admin restringe produtos/praças dentro do que a empresa pode', async () => {
    const d = docs.get(`${BASE}/fontesCotacao/A`)!;
    d.fields = paraCampos({ ...deCampos(d.fields), produtosAutorizados: ['p1', 'p2'] });
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'alterarPermissoesUsuario', uid: 'uA', produtos: ['p9'], motivo: 'Teste' })).status).toBe(400);
    expect((await chamar(adminPost, { acao: 'alterarPermissoesUsuario', uid: 'uA', produtos: ['p2'], motivo: 'Só vaca' })).status).toBe(200);
    const r1 = await criarComo('uA');
    expect(r1.res.status).toBe(403);
    expect(r1.corpo.error).toMatch(/não liberado para você/);
    expect((await criarComo('uA', { ...dadosOk, produtoId: 'p2' })).res.status).toBe(200);
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'alterarPermissoesUsuario', uid: 'uA', produtos: null, motivo: 'Liberado' })).status).toBe(200);
    expect(ler('usuariosFonte/uA')!.produtosPermitidos).toBeUndefined();
    expect((await criarComo('uA')).res.status).toBe(200);
  });

  it('troca de e-mail: muda o login (e-mail volta a "não confirmado") e o cadastro, com auditoria', async () => {
    contas.set('ua@x.com', { localId: 'uA' });
    contas.set('ocupado@x.com', { localId: 'outro' });
    const original = vi.mocked(fetch).getMockImplementation()!;
    const atualizacoes: any[] = [];
    vi.mocked(fetch).mockImplementation(async (url: any, init: any) => {
      if (String(url).endsWith('accounts:update')) { atualizacoes.push(JSON.parse(init.body)); return resposta(200, {}); }
      return original(url, init);
    });
    comoAdmin();
    expect((await chamar(adminPost, { acao: 'trocarEmail', uid: 'uA', email: 'ocupado@x.com', motivo: 'Mudou' })).status).toBe(409);
    expect((await chamar(adminPost, { acao: 'trocarEmail', uid: 'uA', email: 'Novo@Frig.com', motivo: 'Mudou de e-mail' })).status).toBe(200);
    expect(atualizacoes).toEqual([{ localId: 'uA', email: 'novo@frig.com', emailVerified: false }]);
    expect(ler('usuariosFonte/uA')!.email).toBe('novo@frig.com');
    expect(eventos().find(e => e.evento === 'EMAIL_CHANGED')).toMatchObject({ antes: { email: 'uA@x.com' }, depois: { email: 'novo@frig.com' } });
  });

  it('LOGIN/LOGOUT: só fonte ativa registra, no máximo um de cada por minuto', async () => {
    comoUsuario('uA');
    for (let i = 0; i < 3; i++) expect((await chamar(cotacoesPost, { acao: 'sessao', evento: 'LOGIN' })).status).toBe(200);
    await chamar(cotacoesPost, { acao: 'sessao', evento: 'LOGOUT' });
    expect(tipos().filter(t => t === 'LOGIN')).toHaveLength(1);
    expect(tipos().filter(t => t === 'LOGOUT')).toHaveLength(1);
    comoUsuario('semVinculo');
    const r = await (await chamar(cotacoesPost, { acao: 'sessao', evento: 'LOGIN' })).json() as any;
    expect(r.registrado).toBe(false);
    expect((await chamar(cotacoesPost, { acao: 'sessao', evento: 'OUTRO' })).status).toBe(400);
  });
});

// ====================================================================
describe('Prazo de publicação de 7 dias (fontes)', () => {
  const VELHO = '2020-01-06T11:00:00.000Z';
  const envelhecer = (id: string) => semear(`cotacoesFonte/${id}`, { ...ler(`cotacoesFonte/${id}`)!, publicadoEm: VELHO, atualizadoEm: VELHO });

  it('criar e alterar gravam publicadoEm (alterar renova o prazo)', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    expect(ler(`cotacoesFonte/${id}`)!.publicadoEm).toBe(ler(`cotacoesFonte/${id}`)!.criadoEm);
    envelhecer(id);
    comoUsuario('uA');
    expect((await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: id, dados: { precoVista: 301 } })).status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)!.publicadoEm).not.toBe(VELHO);
  });

  it('"confirmar preço" renova sem mudar o preço, com versão e auditoria próprias', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    envelhecer(id);
    comoUsuario('uA');
    const r = await chamar(cotacoesPost, { acao: 'republicar', cotacaoId: id });
    expect(r.status).toBe(200);
    const c = ler(`cotacoesFonte/${id}`)!;
    expect(c.publicadoEm).not.toBe(VELHO);
    expect(c.precoVista).toBe(300);
    expect(c.versao).toBe(2);
    expect(ler(`cotacoesFonte/${id}/versoes/2`)).toMatchObject({ operacao: 'REPUBLICACAO', alteracoes: [] });
    expect(tipos()).toContain('PRICE_REPUBLISHED');
  });

  it('confirmar preço de outra empresa é negado; de cotação excluída, recusado', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    comoUsuario('uB');
    expect((await chamar(cotacoesPost, { acao: 'republicar', cotacaoId: id })).status).toBe(403);
    comoUsuario('uA');
    await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' });
    expect((await chamar(cotacoesPost, { acao: 'republicar', cotacaoId: id })).status).toBe(409);
  });

  it('excluir e restaurar NÃO renovam o prazo', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    envelhecer(id);
    comoUsuario('uA');
    await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' });
    await chamar(cotacoesPost, { acao: 'restaurar', cotacaoId: id, motivo: 'Estava certo' });
    expect(ler(`cotacoesFonte/${id}`)!.publicadoEm).toBe(VELHO);
  });

  it('cotação antiga sem publicadoEm: restaurar guarda a data que valia (atualizadoEm)', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    const { publicadoEm: _p, ...semCampo } = ler(`cotacoesFonte/${id}`)!;
    semear(`cotacoesFonte/${id}`, { ...semCampo, atualizadoEm: VELHO });
    comoUsuario('uA');
    await chamar(cotacoesPost, { acao: 'excluir', cotacaoId: id, motivo: 'Preço errado' });
    expect(ler(`cotacoesFonte/${id}`)!.publicadoEm).toBe(VELHO);
  });

  it('histórico público some quando o prazo termina', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    envelhecer(id);
    comoUsuario('qualquer');
    const { onRequestPost: historicoPost } = await import('./historico-cotacao');
    expect((await chamar(historicoPost, { cotacaoId: id })).status).toBe(404);
  });
});

describe('Quem recebe o aviso do último dia útil', () => {
  it('publicadoPorUid = quem publicou; correção do admin não troca o destinatário', async () => {
    const { corpo } = await criarComo('uA');
    const id = corpo.cotacao.id;
    expect(ler(`cotacoesFonte/${id}`)!.publicadoPorUid).toBe('uA');
    comoAdmin();
    expect((await chamar(cotacoesPost, { acao: 'atualizar', cotacaoId: id, dados: { precoVista: 305 }, motivo: 'Correção do admin' })).status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)!.publicadoPorUid).toBe('uA');
    comoAdmin();
    expect((await chamar(cotacoesPost, { acao: 'republicar', cotacaoId: id, motivo: 'Confirmado por telefone' })).status).toBe(200);
    expect(ler(`cotacoesFonte/${id}`)!.publicadoPorUid).toBe('uA');
  });
});
