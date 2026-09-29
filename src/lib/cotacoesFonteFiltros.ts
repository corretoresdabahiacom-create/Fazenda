/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Funções puras das "Fontes Verificadas de Cotação" usadas pelas telas:
// filtros, médias (à vista e a prazo SEMPRE separadas), série do
// histórico e formatação. Sem Firebase aqui — tudo testável.

import { format } from 'date-fns';
import { dataLocal } from './datas';
import {
  ROTULO_FOB_CIF, ROTULO_INSPECAO, TIPOS_EMPRESA,
  type CotacaoFonte, type EmpresaFontePublica, type RegimeInspecao, type VersaoCotacao, type FobCif,
} from '../../shared/fontesCotacao';

export const PRAZOS_RAPIDOS = [7, 15, 30, 45] as const;

export function brl(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** "dd/MM/yyyy HH:mm" (ou só a data) no fuso do aparelho; '' se inválida. */
export function dataHoraBR(iso: string | undefined | null, comHora = true): string {
  if (!iso) return '';
  const d = dataLocal(iso);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, comHora ? 'dd/MM/yyyy HH:mm' : 'dd/MM/yyyy');
}

/**
 * Lê um preço digitado no jeito brasileiro ("350", "350,5", "1.234,56",
 * "R$ 350,00"). Vazio → null; texto que não é número → NaN (a validação
 * do contrato recusa).
 */
export function lerPreco(texto: string): number | null {
  const t = String(texto ?? '').replace(/R\$/gi, '').replace(/\s/g, '');
  if (!t) return null;
  // Só formato brasileiro, sem adivinhar: "1.234,56", "1234,56", "350",
  // "1.000" (milhar) ou "350.5" (ponto decimal, até 2 casas). "1,350.50"
  // (americano) e "12,345" (3 casas) são recusados — antes viravam 1,35 e 12,35.
  let normal: string;
  if (t.includes(',')) {
    if (!/^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/.test(t)) return NaN;
    normal = t.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, '');
  else normal = t;
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return NaN;
  return Math.round(Number(normal) * 100) / 100;
}

/** Preço para o campo do formulário ("350,00"). */
export function precoParaTexto(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Unidade sugerida pela categoria do produto (o usuário pode trocar). */
export function unidadePadrao(categoria: string | undefined): string {
  const c = String(categoria ?? '').toLowerCase();
  if (/pecu|bovin|gado/.test(c)) return 'R$/@';
  if (/gr[aã]o|gr[aã]os|soja|milho/.test(c)) return 'R$/sc 60kg';
  return 'R$/@';
}

/** "/@" a partir de "R$/@" — para escrever "R$ 350,00/@". */
export function sufixoUnidade(unidade: string): string {
  const u = String(unidade ?? '').trim().replace(/^R\$\s*/i, '');
  if (!u) return '';
  return u.startsWith('/') ? u : `/${u}`;
}

export function textoVista(c: Pick<CotacaoFonte, 'precoVista' | 'unidade'>): string | null {
  return c.precoVista === null ? null : `À vista ${brl(c.precoVista)}${sufixoUnidade(c.unidade)}`;
}

export function textoPrazo(c: Pick<CotacaoFonte, 'precoPrazo' | 'prazoDias' | 'unidade'>): string | null {
  if (c.precoPrazo === null) return null;
  return `A prazo ${brl(c.precoPrazo)}${sufixoUnidade(c.unidade)}${c.prazoDias ? ` · ${c.prazoDias} dias` : ''}`;
}

export function rotuloTipo(tipo: string | undefined): string {
  return (tipo && (TIPOS_EMPRESA as Record<string, string>)[tipo]) || 'Outra instituição';
}

// ---------- Filtros ----------

export type CondicaoFiltro = 'todas' | 'vista' | 'prazo' | 'ambos';
export type PrazoFiltro = '' | '7' | '15' | '30' | '45' | 'outros';

export interface FiltrosCotacaoFonte {
  produtoId: string;       // '' = todos
  estado: string;          // UF; '' = todos
  localizacaoId: string;   // '' = todas
  empresaId: string;       // '' = todas
  soVerificadas: boolean;
  /** false (padrão) = esconde empresas cuja projeção pública não está VERIFIED (suspensas, inativas, pendentes ou sem projeção). */
  incluirNaoVerificadas: boolean;
  condicao: CondicaoFiltro;
  prazo: PrazoFiltro;
  fob: boolean;            // FOB e CIF desmarcados = qualquer condição
  cif: boolean;
  inspecao: '' | RegimeInspecao;
  dias: 0 | 7 | 30 | 90;   // 0 = qualquer data
  regiao?: '' | Regiao;
}

// ---------- Regiões (IBGE) ----------
export type Regiao = 'Norte' | 'Nordeste' | 'Centro-Oeste' | 'Sudeste' | 'Sul';
export const REGIOES: Regiao[] = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
const ESTADOS: [string, string, Regiao][] = [
  ['AC', 'Acre', 'Norte'], ['AP', 'Amapá', 'Norte'], ['AM', 'Amazonas', 'Norte'], ['PA', 'Pará', 'Norte'], ['RO', 'Rondônia', 'Norte'], ['RR', 'Roraima', 'Norte'], ['TO', 'Tocantins', 'Norte'],
  ['AL', 'Alagoas', 'Nordeste'], ['BA', 'Bahia', 'Nordeste'], ['CE', 'Ceará', 'Nordeste'], ['MA', 'Maranhão', 'Nordeste'], ['PB', 'Paraíba', 'Nordeste'], ['PE', 'Pernambuco', 'Nordeste'],
  ['PI', 'Piauí', 'Nordeste'], ['RN', 'Rio Grande do Norte', 'Nordeste'], ['SE', 'Sergipe', 'Nordeste'],
  ['DF', 'Distrito Federal', 'Centro-Oeste'], ['GO', 'Goiás', 'Centro-Oeste'], ['MT', 'Mato Grosso', 'Centro-Oeste'], ['MS', 'Mato Grosso do Sul', 'Centro-Oeste'],
  ['ES', 'Espírito Santo', 'Sudeste'], ['MG', 'Minas Gerais', 'Sudeste'], ['RJ', 'Rio de Janeiro', 'Sudeste'], ['SP', 'São Paulo', 'Sudeste'],
  ['PR', 'Paraná', 'Sul'], ['RS', 'Rio Grande do Sul', 'Sul'], ['SC', 'Santa Catarina', 'Sul'],
];
const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
/** Região do estado ("Bahia" ou "BA"); null se não reconhecer (não chuta). */
export function regiaoDeEstado(estado: string | undefined | null): Regiao | null {
  const t = semAcento(String(estado || ''));
  const achado = ESTADOS.find(([uf, nome]) => uf.toLowerCase() === t || semAcento(nome) === t);
  return achado ? achado[2] : null;
}

export const FILTROS_VAZIOS: FiltrosCotacaoFonte = {
  produtoId: '', estado: '', localizacaoId: '', empresaId: '', soVerificadas: false, incluirNaoVerificadas: false,
  condicao: 'todas', prazo: '', fob: false, cif: false, inspecao: '', dias: 0, regiao: '',
};

function publicaDe(empresaId: string, publicas: Map<string, EmpresaFontePublica> | Record<string, EmpresaFontePublica>) {
  return publicas instanceof Map ? publicas.get(empresaId) : publicas[empresaId];
}

/** A empresa está com status VERIFIED na projeção pública? Sem projeção = não. */
export function empresaAtiva(empresaId: string, publicas: Map<string, EmpresaFontePublica> | Record<string, EmpresaFontePublica>): boolean {
  return publicaDe(empresaId, publicas)?.status === 'VERIFIED';
}

/** A empresa está verificada? Só o que a projeção pública diz — nunca presume. */
export function empresaVerificada(empresaId: string, publicas: Map<string, EmpresaFontePublica> | Record<string, EmpresaFontePublica>): boolean {
  const e = publicas instanceof Map ? publicas.get(empresaId) : publicas[empresaId];
  return e?.verificada === true;
}

const chaveCotacao = (c: Pick<CotacaoFonte, 'empresaId' | 'produtoId' | 'localizacaoId'>) => `${c.empresaId}|${c.produtoId}|${c.localizacaoId}`;

/**
 * Uma cotação por empresa + produto + praça: a atualizada por último.
 * O servidor recusa a segunda cotação ativa da mesma chave, mas duplicadas
 * antigas (ou dois cadastros no mesmo instante) não podem pesar em dobro
 * na média nem mostrar um preço velho ao lado do novo. Excluídas saem.
 */
export function ultimaPorChave(cotacoes: CotacaoFonte[]): CotacaoFonte[] {
  const ultima = new Map<string, CotacaoFonte>();
  for (const c of cotacoes) {
    if (c.excluidoEm) continue;
    const k = chaveCotacao(c), atual = ultima.get(k);
    if (!atual || String(c.atualizadoEm || '') > String(atual.atualizadoEm || '')) ultima.set(k, c);
  }
  return cotacoes.filter(c => !c.excluidoEm && ultima.get(chaveCotacao(c)) === c);
}

export function filtrarCotacoesFonte(
  cotacoes: CotacaoFonte[],
  f: FiltrosCotacaoFonte,
  publicas: Map<string, EmpresaFontePublica> | Record<string, EmpresaFontePublica>,
  agora: Date = new Date(),
): CotacaoFonte[] {
  const limite = f.dias > 0 ? agora.getTime() - f.dias * 24 * 60 * 60 * 1000 : null;
  // Antes dos filtros: uma duplicada velha não pode "aparecer" quando a
  // nova é que foi filtrada fora.
  return ultimaPorChave(cotacoes).filter(c => {
    if (f.produtoId && c.produtoId !== f.produtoId) return false;
    if (f.regiao && regiaoDeEstado(c.estado) !== f.regiao) return false;
    if (f.estado && c.estado !== f.estado) return false;
    if (f.localizacaoId && c.localizacaoId !== f.localizacaoId) return false;
    if (f.empresaId && c.empresaId !== f.empresaId) return false;
    if (!f.incluirNaoVerificadas && !empresaAtiva(c.empresaId, publicas)) return false;
    if (f.soVerificadas && !empresaVerificada(c.empresaId, publicas)) return false;
    const temVista = c.precoVista !== null, temPrazo = c.precoPrazo !== null;
    if (f.condicao === 'vista' && !temVista) return false;
    if (f.condicao === 'prazo' && !temPrazo) return false;
    if (f.condicao === 'ambos' && !(temVista && temPrazo)) return false;
    if (f.prazo) {
      if (!temPrazo || c.prazoDias === null) return false;
      if (f.prazo === 'outros') {
        if ((PRAZOS_RAPIDOS as readonly number[]).includes(c.prazoDias)) return false;
      } else if (c.prazoDias !== Number(f.prazo)) return false;
    }
    if (f.fob || f.cif) {
      const aceitas: FobCif[] = [];
      if (f.fob) aceitas.push('FOB');
      if (f.cif) aceitas.push('CIF');
      if (!aceitas.includes(c.fobCif)) return false;
    }
    if (f.inspecao && c.inspecao !== f.inspecao) return false;
    if (limite !== null) {
      const t = dataLocal(c.atualizadoEm).getTime();
      if (!(t >= limite)) return false;
    }
    return true;
  });
}

// ---------- Médias (à vista e a prazo NUNCA se misturam) ----------

export interface ResumoPreco { media: number; min: number; max: number; n: number }

function resumir(valores: number[]): ResumoPreco | null {
  const v = valores.filter(x => typeof x === 'number' && Number.isFinite(x) && x > 0);
  if (!v.length) return null;
  const soma = v.reduce((a, b) => a + b, 0);
  return { media: Math.round((soma / v.length) * 100) / 100, min: Math.min(...v), max: Math.max(...v), n: v.length };
}

export interface MediasSeparadas {
  vista: ResumoPreco | null;
  prazo: ResumoPreco | null;
  /** Prazos (dias) que entraram na média a prazo — mais de um = prazos diferentes misturados. */
  prazosDias: number[];
  /** Unidades presentes — mais de uma = médias não comparáveis. */
  unidades: string[];
}

export function mediasSeparadas(cotacoes: Pick<CotacaoFonte, 'precoVista' | 'precoPrazo' | 'prazoDias' | 'unidade'>[]): MediasSeparadas {
  const vista = resumir(cotacoes.map(c => c.precoVista).filter((v): v is number => v !== null));
  const comPrazo = cotacoes.filter(c => c.precoPrazo !== null);
  const prazo = resumir(comPrazo.map(c => c.precoPrazo as number));
  const prazosDias = Array.from(new Set(comPrazo.map(c => c.prazoDias).filter((d): d is number => typeof d === 'number'))).sort((a, b) => a - b);
  const unidades = Array.from(new Set(cotacoes.map(c => c.unidade).filter(Boolean)));
  return { vista, prazo, prazosDias, unidades };
}

/**
 * Médias para a tela pública: só fazem sentido com UM produto escolhido
 * (misturar boi e vaca, ou R$/@ com R$/sc, daria um número sem sentido).
 * À vista e a prazo continuam separadas.
 */
export interface GrupoMedias { unidade: string; medias: MediasSeparadas; nPracas: number }
export type ResumoMediasPublico =
  | { disponivel: false; motivo: string }
  | { disponivel: true; grupos: GrupoMedias[] };

/**
 * Um grupo por unidade: R$/@ e R$/kg nunca entram na mesma média (dariam
 * um número que não existe). Com uma unidade só, há um grupo só.
 */
export function mediasParaPublico(filtradas: CotacaoFonte[], f: Pick<FiltrosCotacaoFonte, 'produtoId'>): ResumoMediasPublico {
  if (!f.produtoId) return { disponivel: false, motivo: 'Escolha um produto para ver a média.' };
  const doProduto = filtradas.filter(c => c.produtoId === f.produtoId);
  const porUnidade = new Map<string, CotacaoFonte[]>();
  for (const c of doProduto) {
    const u = c.unidade || '';
    porUnidade.set(u, [...(porUnidade.get(u) || []), c]);
  }
  const grupos = [...porUnidade.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([unidade, lista]) => ({ unidade, medias: mediasSeparadas(lista), nPracas: new Set(lista.map(c => c.localizacaoId)).size }));
  return { disponivel: true, grupos };
}

// ---------- Histórico ----------

export interface PontoHistorico { versao: number; em: string; rotulo: string; vista: number | null; prazo: number | null; prazoDias: number | null }

/** Série do gráfico: uma linha por versão com preço (exclusões ficam de fora). */
/** O que o gráfico usa de cada versão (o histórico público só traz isto). */
export type VersaoPublica = Pick<VersaoCotacao, 'versao' | 'em' | 'operacao' | 'precoVista' | 'precoPrazo' | 'prazoDias'>;

export function serieHistorico(versoes: VersaoPublica[]): PontoHistorico[] {
  return [...versoes]
    .filter(v => v.operacao !== 'EXCLUSAO')
    .sort((a, b) => a.versao - b.versao)
    .map(v => ({
      versao: v.versao,
      em: v.em,
      rotulo: dataHoraBR(v.em, false) || `v${v.versao}`,
      vista: v.precoVista ?? null,
      prazo: v.precoPrazo ?? null,
      prazoDias: v.prazoDias ?? null,
    }));
}

const ROTULO_CAMPO: Record<string, string> = {
  unidade: 'Unidade', precoVista: 'Preço à vista', precoPrazo: 'Preço a prazo', prazoDias: 'Prazo (dias)',
  fobCif: 'Condição', inspecao: 'Inspeção', observacao: 'Observação', excluido: 'Situação',
};

export function rotuloCampo(campo: string): string {
  return ROTULO_CAMPO[campo] || campo;
}

export function valorCampoTexto(campo: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if ((campo === 'precoVista' || campo === 'precoPrazo') && typeof v === 'number') return brl(v);
  if (campo === 'prazoDias' && typeof v === 'number') return `${v} dias`;
  if (campo === 'fobCif') return (ROTULO_FOB_CIF as Record<string, string>)[String(v)] || String(v);
  if (campo === 'inspecao') return (ROTULO_INSPECAO as Record<string, string>)[String(v)] || String(v);
  if (campo === 'excluido' && typeof v === 'boolean') return v ? 'Excluída' : 'Ativa';
  return String(v);
}

export const ROTULO_OPERACAO: Record<VersaoCotacao['operacao'], string> = {
  CRIACAO: 'Criada', ALTERACAO: 'Alterada', EXCLUSAO: 'Excluída', RESTAURACAO: 'Restaurada', REPUBLICACAO: 'Preço confirmado',
};

/** JSON curto para a auditoria (antes → depois). */
export function jsonCurto(v: unknown, max = 160): string {
  if (v === undefined) return '';
  let s: string;
  try { s = JSON.stringify(v); } catch { s = String(v); }
  if (s === undefined) return '';
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Senha do convite: 8+ caracteres, com letras e números. null = ok. */
export function problemaSenha(senha: string, confirmar: string): string | null {
  if (senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[A-Za-zÀ-ÿ]/.test(senha) || !/\d/.test(senha)) return 'Use letras e números na senha.';
  if (senha !== confirmar) return 'As duas senhas não são iguais.';
  return null;
}
