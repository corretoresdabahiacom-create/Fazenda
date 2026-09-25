// Catálogo de produtos e praças (Cotações Manuais) — SÓ pelo servidor.
// POST { acao: 'salvarProduto' | 'excluirProduto' | 'salvarLocalizacao' | 'excluirLocalizacao', ... }
// Só administradores.
//
// Por que passa pelo servidor: as permissões das Fontes Verificadas apontam
// para ids deste catálogo. Renomear ou apagar um item muda o que as empresas
// podem publicar, e isso não pode acontecer sem registro. Cada mudança grava,
// no MESMO commit, o item e um CATALOG_CHANGED (antes/depois e as empresas
// afetadas). Apagar um item autorizado também o retira das empresas, com
// PERMISSION_CHANGED de cada uma. As regras do Firestore bloqueiam a escrita
// direta pelo app.

import { requireAdmin, GoogleServiceAccountEnv } from './_googleAuth';
import {
  json, ErroHttp, ConflitoFirestore, credenciaisOk, abrirFirestore, Fs, nomeDoc, idValido, lerDocs, consultar, gravar,
  wSet, wMerge, wApagar, wAuditoria, lerCorpo, respostaDeErro, paraValor, Doc,
} from './_fontesFirestore';

type Env = GoogleServiceAccountEnv;

type Tipo = 'produto' | 'localizacao';
const COLECAO: Record<Tipo, string> = { produto: 'cotacoesManuais_produtos', localizacao: 'cotacoesManuais_localizacoes' };
const CAMPO_PERMISSAO: Record<Tipo, 'produtosAutorizados' | 'pracasAutorizadas'> = { produto: 'produtosAutorizados', localizacao: 'pracasAutorizadas' };
export const TIPOS_LOCAL = ['cidade', 'praca', 'regiao'] as const;
export const MAX_EMPRESAS_AFETADAS = 100;

const texto = (v: unknown, rotulo: string, min: number, max: number): string => {
  const t = typeof v === 'string' ? v.trim() : '';
  if (t.length < min || t.length > max) throw new ErroHttp(400, `Informe ${rotulo} (${min} a ${max} caracteres).`);
  return t;
};

/** Valida e normaliza os campos do item. Só os campos conhecidos são gravados. */
export function lerItem(tipo: Tipo, b: any): Record<string, string> {
  const d = b && typeof b === 'object' ? b : {};
  if (tipo === 'produto') {
    return { nome: texto(d.nome, 'o nome', 1, 60), categoria: texto(d.categoria, 'a categoria', 1, 40), icone: texto(d.icone ?? '📦', 'o ícone', 1, 16) };
  }
  const tipoLocal = String(d.tipoLocal || '');
  if (!(TIPOS_LOCAL as readonly string[]).includes(tipoLocal)) throw new ErroHttp(400, 'Tipo de local inválido.');
  return { pais: texto(d.pais, 'o país', 2, 40), estado: texto(d.estado, 'o estado', 2, 40), local: texto(d.local, 'o local', 1, 80), tipoLocal };
}

/** Empresas cuja lista de permissões contém este id. */
async function empresasCom(fs: Fs, tipo: Tipo, id: string): Promise<Doc[]> {
  return consultar(fs, {
    from: [{ collectionId: 'fontesCotacao' }],
    where: { fieldFilter: { field: { fieldPath: CAMPO_PERMISSAO[tipo] }, op: 'ARRAY_CONTAINS', value: paraValor(id) } },
    limit: MAX_EMPRESAS_AFETADAS + 1,
  });
}

async function salvar(fs: Fs, adminUid: string, tipo: Tipo, corpo: any) {
  const item = lerItem(tipo, corpo.item);
  const idInformado = corpo.id;
  if (idInformado !== undefined && idInformado !== null && idInformado !== '' && !idValido(COLECAO[tipo], idInformado)) throw new ErroHttp(400, 'Id inválido.');
  const id = idInformado ? String(idInformado) : `${tipo === 'produto' ? 'prod' : 'loc'}_${Date.now()}`;
  const nome = nomeDoc(fs, COLECAO[tipo], id);
  const atual = (await lerDocs(fs, [nome])).get(nome);
  const antes = atual ? Object.fromEntries(Object.keys(item).map(k => [k, atual.dados[k] ?? null])) : null;
  if (antes && Object.keys(item).every(k => antes[k] === item[k])) return json(200, { ok: true, semAlteracao: true, id });
  // Renomear muda o que as empresas autorizadas veem publicado: registra quais.
  const afetadas = atual ? (await empresasCom(fs, tipo, id)).map(d => d.id) : [];
  await gravar(fs, [
    wSet(nome, item, atual ? { updateTime: atual.updateTime } : { exists: false }),
    wAuditoria(fs, 'CATALOG_CHANGED', adminUid, {
      alvo: `${COLECAO[tipo]}/${id}`, antes: antes ?? undefined,
      depois: { ...item, ...(afetadas.length ? { empresasAfetadas: afetadas.slice(0, MAX_EMPRESAS_AFETADAS) } : {}) },
    }),
  ]);
  return json(200, { ok: true, id });
}

async function excluir(fs: Fs, adminUid: string, tipo: Tipo, corpo: any) {
  if (!idValido(COLECAO[tipo], corpo.id)) throw new ErroHttp(400, 'Id inválido.');
  const id = String(corpo.id);
  const nome = nomeDoc(fs, COLECAO[tipo], id);
  const atual = (await lerDocs(fs, [nome])).get(nome);
  if (!atual) throw new ErroHttp(404, 'Item não encontrado.');
  const empresas = await empresasCom(fs, tipo, id);
  if (empresas.length > MAX_EMPRESAS_AFETADAS) throw new ErroHttp(409, `Mais de ${MAX_EMPRESAS_AFETADAS} empresas usam este item; retire-o delas antes de apagar.`);
  const campo = CAMPO_PERMISSAO[tipo];
  const writes: any[] = [];
  for (const e of empresas) {
    const listaAntes: string[] = Array.isArray(e.dados[campo]) ? e.dados[campo] : [];
    const listaDepois = listaAntes.filter(x => x !== id);
    writes.push(
      wMerge(e.nome, { [campo]: listaDepois, atualizadoPorUid: adminUid, atualizadoEm: fs.agora }, [campo, 'atualizadoPorUid', 'atualizadoEm'], { updateTime: e.updateTime }),
      wAuditoria(fs, 'PERMISSION_CHANGED', adminUid, {
        empresaId: e.id, alvo: `fontesCotacao/${e.id}`, antes: { [campo]: listaAntes }, depois: { [campo]: listaDepois },
        motivo: `Item apagado do catálogo (${COLECAO[tipo]}/${id}).`,
      }),
    );
  }
  const antes = Object.fromEntries(Object.entries(atual.dados).filter(([k]) => ['nome', 'categoria', 'icone', 'pais', 'estado', 'local', 'tipoLocal'].includes(k)));
  writes.push(
    wApagar(nome, { updateTime: atual.updateTime }),
    wAuditoria(fs, 'CATALOG_CHANGED', adminUid, {
      alvo: `${COLECAO[tipo]}/${id}`, antes, depois: { apagado: true, ...(empresas.length ? { empresasAfetadas: empresas.map(e => e.id) } : {}) },
    }),
  );
  try {
    await gravar(fs, writes);
  } catch (e) {
    if (e instanceof ConflitoFirestore) throw new ErroHttp(409, 'O item ou uma empresa que o usa mudou ao mesmo tempo. Recarregue e tente de novo.');
    throw e;
  }
  return json(200, { ok: true, empresasAfetadas: empresas.length });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const admin = await requireAdmin(request, env);
    if (admin instanceof Response) return admin;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 8 * 1024);
    const fs = await abrirFirestore(request, env);
    switch (corpo.acao) {
      case 'salvarProduto': return await salvar(fs, admin.uid, 'produto', corpo);
      case 'salvarLocalizacao': return await salvar(fs, admin.uid, 'localizacao', corpo);
      case 'excluirProduto': return await excluir(fs, admin.uid, 'produto', corpo);
      case 'excluirLocalizacao': return await excluir(fs, admin.uid, 'localizacao', corpo);
      default: return json(400, { error: 'Ação inválida.' });
    }
  } catch (e) {
    return respostaDeErro(e, 'admin-catalogo');
  }
};
