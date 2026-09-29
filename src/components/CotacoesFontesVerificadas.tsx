/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Bloco "Fontes verificadas" dentro da tela de Cotações: preços
// publicados diretamente por frigoríficos, cooperativas e compradores
// cadastrados pelo admin. À vista e a prazo aparecem e são calculados
// SEPARADOS; o selo "Fonte verificada" só aparece quando a projeção
// pública da empresa diz que ela está verificada.

import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where, orderBy, limit } from 'firebase/firestore';
import { BadgeCheck, ChevronDown, ChevronUp, SlidersHorizontal, LineChart as IconeGrafico } from 'lucide-react';
import { db, auth } from '../lib/firebase';
import {
  ROTULO_FOB_CIF, ROTULO_INSPECAO, type CotacaoFonte, type EmpresaFontePublica, type RegimeInspecao,
} from '../../shared/fontesCotacao';
import {
  filtrarCotacoesFonte, mediasParaPublico, empresaAtiva, FILTROS_VAZIOS, textoVista, textoPrazo, dataHoraBR, rotuloTipo, brl,
  sufixoUnidade, regiaoDeEstado, REGIOES, type FiltrosCotacaoFonte, type CondicaoFiltro, type PrazoFiltro, type ResumoPreco, type Regiao,
} from '../lib/cotacoesFonteFiltros';

/** Quantas cotações ativas (as atualizadas por último) a tela baixa. */
export const LIMITE_COTACOES_PUBLICAS = 500;
import { ufDeTexto } from './AdminNotificationsBanner';
import { useHistoricoPublico, GraficoHistoricoFonte } from './HistoricoCotacaoFonte';
import { fimPublicacaoFonte, estaPublicado, textoFimPublicacao, DIAS_PUBLICACAO } from '../../shared/validadePublicacao';
import { useAgoraPublicacao } from '../lib/usePublicacao';

const sel = 'w-full px-2.5 py-2 rounded-xl border border-theme bg-theme-card text-theme-primary text-xs';
const rot = 'block text-[10px] font-bold text-theme-secondary uppercase mb-0.5';

export default function CotacoesFontesVerificadas() {
  const [cotacoes, setCotacoes] = useState<CotacaoFonte[]>([]);
  const [publicas, setPublicas] = useState<Map<string, EmpresaFontePublica>>(new Map());
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [f, setF] = useState<FiltrosCotacaoFonte>(FILTROS_VAZIOS);
  const [aberto, setAberto] = useState(true);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  const [graficoDe, setGraficoDe] = useState<string>('');
  const [noLimite, setNoLimite] = useState(false);

  // Sem login no Firebase (modo demonstração) as regras recusam a leitura:
  // o bloco simplesmente não aparece, em vez de um erro vermelho.
  const logado = !!auth.currentUser;

  useEffect(() => {
    if (!logado) return;
    // Só as ativas (as regras não deixam o público ler excluídas), as mais
    // recentes primeiro, com teto — não baixa a coleção inteira. E só as
    // mexidas nos últimos 8 dias: um preço fica no ar no máximo 7 dias
    // (shared/validadePublicacao.ts), então nada mais velho pode estar no
    // ar. O corte exato (23:59:59 do 7º dia) é feito logo abaixo.
    const corte = new Date(Date.now() - (DIAS_PUBLICACAO + 1) * 86_400_000).toISOString();
    const q = query(collection(db, 'cotacoesFonte'), where('ativa', '==', true), where('atualizadoEm', '>=', corte), orderBy('atualizadoEm', 'desc'), limit(LIMITE_COTACOES_PUBLICAS));
    const u1 = onSnapshot(q, s => {
      setCotacoes(s.docs.map(d => ({ ...(d.data() as CotacaoFonte), id: d.id })).filter(c => !c.excluidoEm));
      setNoLimite(s.size >= LIMITE_COTACOES_PUBLICAS);
      setCarregando(false); setErro(null);
    }, () => { setCarregando(false); setErro('Não foi possível carregar as cotações das fontes verificadas.'); });
    const u2 = onSnapshot(collection(db, 'fontesCotacaoPublico'), s => {
      setPublicas(new Map(s.docs.map(d => [d.id, { ...(d.data() as EmpresaFontePublica), id: d.id }])));
    }, () => setPublicas(new Map()));
    return () => { u1(); u2(); };
  }, [logado]);

  const uf = (e: string) => ufDeTexto(e) || e;

  // Prazo de publicação: passado o 7º dia, o preço some — inclusive com a
  // tela aberta (o relógio re-renderiza no instante do vencimento).
  const agora = useAgoraPublicacao(cotacoes.map(fimPublicacaoFonte));
  const noAr = useMemo(() => cotacoes.filter(c => estaPublicado(fimPublicacaoFonte(c), agora)), [cotacoes, agora]);

  // Opções dos filtros saem das cotações que existem (nada de opção vazia).
  const opcoes = useMemo(() => {
    const produtos = new Map<string, string>(), estados = new Set<string>(), pracas = new Map<string, string>(), empresas = new Map<string, string>();
    for (const c of noAr) {
      // Empresa escondida pelo filtro de status não vira opção (escolhê-la
      // daria uma lista vazia).
      if (!f.incluirNaoVerificadas && !empresaAtiva(c.empresaId, publicas)) continue;
      produtos.set(c.produtoId, c.produtoNome);
      if (!f.regiao || regiaoDeEstado(c.estado) === f.regiao) estados.add(c.estado);
      if (!f.estado || c.estado === f.estado) pracas.set(c.localizacaoId, `${c.praca} — ${uf(c.estado)}`);
      empresas.set(c.empresaId, publicas.get(c.empresaId)?.nomeFantasia || c.empresaNome);
    }
    const ord = (m: Map<string, string>) => [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    return { produtos: ord(produtos), estados: [...estados].sort(), pracas: ord(pracas), empresas: ord(empresas) };
  }, [noAr, publicas, f.estado, f.incluirNaoVerificadas, f.regiao]);

  const filtradas = useMemo(() => filtrarCotacoesFonte(noAr, f, publicas), [noAr, f, publicas]);
  const resumo = useMemo(() => mediasParaPublico(filtradas, f), [filtradas, f]);
  const grupos = resumo.disponivel ? resumo.grupos : [];
  const cotGrafico = filtradas.find(c => c.id === graficoDe) || null;
  const { versoes, erro: erroHistorico } = useHistoricoPublico(cotGrafico ? cotGrafico.id : null, cotGrafico?.versao ?? 0);

  // Nada publicado ainda e sem erro (ou sem login): não ocupa a tela.
  if (!logado || (!carregando && !erro && noAr.length === 0)) return null;

  const set = <K extends keyof FiltrosCotacaoFonte>(k: K, v: FiltrosCotacaoFonte[K]) => setF(prev => ({ ...prev, [k]: v }));
  const filtrosAtivos = JSON.stringify(f) !== JSON.stringify(FILTROS_VAZIOS);
  // "Só à vista" / "Só a prazo": o cartão e as médias mostram só essa condição.
  const mostraVista = f.condicao !== 'prazo';
  const mostraPrazo = f.condicao !== 'vista';

  const Resumo = ({ titulo, r, extra, unidade }: { titulo: string; r: ResumoPreco | null; extra?: string; unidade: string }) => (
    <div className="bg-theme-secondary rounded-xl p-3">
      <p className="text-[10px] font-bold text-theme-secondary uppercase">{titulo}</p>
      {r ? (
        <>
          <p className="text-base font-bold text-theme-primary">{brl(r.media)}{unidade ? sufixoUnidade(unidade) : ''}</p>
          <p className="text-[10px] text-theme-secondary">{r.n} cotação(ões) · mín. {brl(r.min)} · máx. {brl(r.max)}</p>
          {extra && <p className="text-[10px] text-theme-secondary">{extra}</p>}
        </>
      ) : <p className="text-xs text-theme-secondary mt-1">Nenhuma cotação com este preço no filtro.</p>}
    </div>
  );

  return (
    <section className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3">
      <button onClick={() => setAberto(!aberto)} className="w-full flex items-center justify-between gap-2 text-left">
        <span className="flex items-center gap-2">
          <BadgeCheck size={18} className="text-[var(--primary)]" />
          <span>
            <span className="block font-bold text-sm text-theme-primary">Cotações de fontes cadastradas</span>
            <span className="block text-[11px] text-theme-secondary">Preços publicados pelas próprias empresas (frigoríficos, cooperativas, compradores).</span>
          </span>
        </span>
        {aberto ? <ChevronUp size={18} className="text-theme-secondary" /> : <ChevronDown size={18} className="text-theme-secondary" />}
      </button>

      {aberto && (
        <>
          {carregando && <p className="text-xs text-theme-secondary">Carregando...</p>}
          {erro && <p className="text-xs text-red-600 dark:text-red-400">{erro}</p>}

          {!carregando && !erro && (
            <>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button onClick={() => setMostrarFiltros(!mostrarFiltros)} className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border border-theme text-theme-primary bg-theme-card">
                  <SlidersHorizontal size={13} /> Filtros{filtrosAtivos ? ' (ativos)' : ''}
                </button>
                {filtrosAtivos && <button onClick={() => setF(FILTROS_VAZIOS)} className="text-xs underline text-theme-secondary">Limpar filtros</button>}
              </div>

              {mostrarFiltros && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className={rot} htmlFor="cfv-produto">Produto</label>
                    <select id="cfv-produto" className={sel} value={f.produtoId} onChange={e => set('produtoId', e.target.value)}>
                      <option value="">Todos</option>
                      {opcoes.produtos.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-regiao">Região</label>
                    <select id="cfv-regiao" className={sel} value={f.regiao || ''} onChange={e => setF(p => ({ ...p, regiao: e.target.value as '' | Regiao, estado: '', localizacaoId: '' }))}>
                      <option value="">Todas</option>
                      {REGIOES.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-estado">Estado</label>
                    <select id="cfv-estado" className={sel} value={f.estado} onChange={e => setF(p => ({ ...p, estado: e.target.value, localizacaoId: '' }))}>
                      <option value="">Todos</option>
                      {opcoes.estados.map(e => <option key={e} value={e}>{e}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-praca">Praça</label>
                    <select id="cfv-praca" className={sel} value={f.localizacaoId} onChange={e => set('localizacaoId', e.target.value)}>
                      <option value="">Todas</option>
                      {opcoes.pracas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-empresa">Empresa</label>
                    <select id="cfv-empresa" className={sel} value={f.empresaId} onChange={e => set('empresaId', e.target.value)}>
                      <option value="">Todas</option>
                      {opcoes.empresas.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-cond">Condição</label>
                    <select id="cfv-cond" className={sel} value={f.condicao} onChange={e => set('condicao', e.target.value as CondicaoFiltro)}>
                      <option value="todas">Todas</option>
                      <option value="vista">Só à vista</option>
                      <option value="prazo">Só a prazo</option>
                      <option value="ambos">À vista e a prazo</option>
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-prazo">Prazo</label>
                    <select id="cfv-prazo" className={sel} value={f.prazo} onChange={e => set('prazo', e.target.value as PrazoFiltro)}>
                      <option value="">Qualquer</option>
                      <option value="7">7 dias</option>
                      <option value="15">15 dias</option>
                      <option value="30">30 dias</option>
                      <option value="45">45 dias</option>
                      <option value="outros">Outros prazos</option>
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-insp">Inspeção</label>
                    <select id="cfv-insp" className={sel} value={f.inspecao} onChange={e => set('inspecao', e.target.value as '' | RegimeInspecao)}>
                      <option value="">Qualquer</option>
                      {(['SIF', 'SIE', 'SIM', 'SISBI'] as RegimeInspecao[]).map(k => <option key={k} value={k}>{ROTULO_INSPECAO[k]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rot} htmlFor="cfv-dias">Data</label>
                    <select id="cfv-dias" className={sel} value={f.dias} onChange={e => set('dias', Number(e.target.value) as FiltrosCotacaoFonte['dias'])}>
                      <option value={0}>Qualquer data</option>
                      <option value={7}>Últimos 7 dias</option>
                      <option value={30}>Últimos 30 dias</option>
                      <option value={90}>Últimos 90 dias</option>
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-theme-primary">
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-[var(--primary)]" checked={f.incluirNaoVerificadas} onChange={e => set('incluirNaoVerificadas', e.target.checked)} /> Mostrar também fontes suspensas/não verificadas</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-[var(--primary)]" checked={f.soVerificadas} onChange={e => set('soVerificadas', e.target.checked)} /> Só fontes verificadas</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-[var(--primary)]" checked={f.fob} onChange={e => set('fob', e.target.checked)} /> FOB</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-[var(--primary)]" checked={f.cif} onChange={e => set('cif', e.target.checked)} /> CIF</label>
                  </div>
                </div>
              )}

              {filtradas.length === 0 ? (
                <p className="text-sm text-theme-secondary bg-theme-secondary rounded-xl p-3">
                  Nenhuma fonte verificada publicou cotação para este filtro.
                </p>
              ) : (
                <>
                  {!resumo.disponivel ? (
                    <p className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-3">{resumo.motivo}</p>
                  ) : (<>
                  {grupos.length > 1 && <p className="text-[11px] text-theme-secondary">Este produto tem cotações em unidades diferentes; cada unidade tem a sua média.</p>}
                  {grupos.map(g => (
                    <div key={g.unidade} className="space-y-1">
                      {grupos.length > 1 && <p className="text-[11px] font-bold text-theme-primary">Em {g.unidade || 'unidade não informada'}</p>}
                      {g.nPracas > 1 && <p className="text-[11px] text-theme-secondary">Média de {g.nPracas} praças — escolha uma praça para comparar num lugar só.</p>}
                      <div className="grid sm:grid-cols-2 gap-2">
                        {mostraVista && <Resumo titulo="Média à vista" r={g.medias.vista} unidade={g.unidade} />}
                        {mostraPrazo && <Resumo titulo="Média a prazo" r={g.medias.prazo} unidade={g.unidade}
                          extra={g.medias.prazosDias.length > 1 ? `Mistura prazos diferentes (${g.medias.prazosDias.join(', ')} dias) — filtre por prazo para comparar.` : g.medias.prazosDias.length === 1 ? `Prazo de ${g.medias.prazosDias[0]} dias.` : undefined} />}
                      </div>
                    </div>
                  ))}
                  {f.incluirNaoVerificadas && <p className="text-[11px] text-amber-700 dark:text-amber-400">A média inclui fontes suspensas ou não verificadas, porque você escolheu mostrá-las.</p>}
                  </>)}

                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {filtradas.map(c => {
                      const pub = publicas.get(c.empresaId);
                      const ativa = empresaAtiva(c.empresaId, publicas);
                      const vista = textoVista(c), prazo = textoPrazo(c);
                      return (
                        <article key={c.id} className={`border rounded-xl p-3 space-y-0.5 bg-theme-card ${ativa ? 'border-theme' : 'border-amber-300 dark:border-amber-700 opacity-80'}`}>
                          {!ativa && (
                            <p className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                              {pub?.status === 'SUSPENDED' ? 'Fonte suspensa' : pub?.status === 'INACTIVE' ? 'Fonte inativa' : 'Fonte não verificada'} — use com cautela
                            </p>
                          )}
                          <p className="font-bold text-sm text-theme-primary uppercase">{c.produtoNome}</p>
                          <p className="text-xs text-theme-secondary">{c.praca} — {uf(c.estado)}</p>
                          {mostraVista && vista && <p className="text-sm font-semibold text-theme-primary pt-1">{vista}</p>}
                          {mostraPrazo && prazo && <p className="text-sm font-semibold text-theme-primary">{prazo}</p>}
                          {c.fobCif !== 'NAO_INFORMADO' && <p className="text-xs text-theme-secondary">{ROTULO_FOB_CIF[c.fobCif]}</p>}
                          {c.inspecao !== 'NAO_INFORMADO' && <p className="text-xs text-theme-secondary">{c.inspecao === 'NAO_SE_APLICA' ? 'Inspeção: não se aplica' : ROTULO_INSPECAO[c.inspecao]}</p>}
                          <p className="text-xs text-theme-secondary">Fonte: {pub?.nomeFantasia || c.empresaNome}{pub ? ` (${rotuloTipo(pub.tipo)})` : ''}</p>
                          <p className="text-[11px] text-theme-secondary">Publicado em {dataHoraBR(c.publicadoEm || c.atualizadoEm)} · no ar até {textoFimPublicacao(fimPublicacaoFonte(c)!)}</p>
                          {c.observacao && <p className="text-[11px] text-theme-secondary italic">{c.observacao}</p>}
                          {pub?.verificada === true
                            ? <p className="text-xs font-bold text-green-700 dark:text-green-400">✓ Fonte verificada</p>
                            : <p className="text-[11px] text-theme-secondary">Fonte não verificada</p>}
                          <button onClick={() => setGraficoDe(graficoDe === c.id ? '' : c.id)} className="mt-1 flex items-center gap-1 text-[11px] font-bold text-[var(--primary)]">
                            <IconeGrafico size={12} /> {graficoDe === c.id ? 'Esconder histórico' : 'Ver histórico'}
                          </button>
                        </article>
                      );
                    })}
                  </div>

                  {cotGrafico && (
                    <div className="border border-theme rounded-xl p-3 space-y-2">
                      <p className="text-xs font-bold text-theme-primary">
                        Histórico — {cotGrafico.produtoNome}, {cotGrafico.praca} — {uf(cotGrafico.estado)} ({publicas.get(cotGrafico.empresaId)?.nomeFantasia || cotGrafico.empresaNome})
                      </p>
                      {erroHistorico ? <p className="text-xs text-red-600 dark:text-red-400">{erroHistorico}</p>
                        : versoes === null
                        ? <p className="text-xs text-theme-secondary">Carregando...</p>
                        : <GraficoHistoricoFonte versoes={versoes} unidade={cotGrafico.unidade} />}
                      <p className="text-[10px] text-theme-secondary">Duas linhas separadas: à vista e a prazo. Elas nunca são somadas nem misturadas.</p>
                    </div>
                  )}
                </>
              )}
              {noLimite && <p className="text-[10px] text-theme-secondary">Mostrando as {LIMITE_COTACOES_PUBLICAS} cotações atualizadas mais recentemente.</p>}
              <p className="text-[10px] text-theme-secondary">
                À vista e a prazo são mostrados e calculados separados. FOB/CIF e inspeção são informações à parte, informadas pela empresa. O selo "Fonte verificada" segue critérios objetivos — veja na Ajuda.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
