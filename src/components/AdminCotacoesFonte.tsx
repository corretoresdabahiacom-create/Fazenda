/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Cotações das Fontes Verificadas vistas pelo ADMIN (corrige, exclui,
// restaura — sempre com motivo, e o servidor grava ADMIN_OVERRIDE) e pelo
// AUDITOR (só lê). Inclui as excluídas e o histórico de versões.
// Toda gravação vai por /api/fonte-cotacoes; esta tela não grava nada direto.

import type { FormEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { History, Edit3, Trash2, RotateCcw, AlertTriangle } from 'lucide-react';
import { db } from '../lib/firebase';
import { fonteCotacoes } from '../lib/fontesApi';
import { mensagemDeErro } from '../lib/mensagemErro';
import {
  ROTULO_FOB_CIF, ROTULO_INSPECAO, validarDadosCotacao,
  type CotacaoFonte, type EmpresaFonte, type DadosCotacaoEntrada, type FobCif, type RegimeInspecao,
} from '../../shared/fontesCotacao';
import { dataHoraBR, textoVista, textoPrazo, lerPreco, precoParaTexto } from '../lib/cotacoesFonteFiltros';
import { useVersoesCotacao, ListaVersoesFonte } from './HistoricoCotacaoFonte';
import { fimPublicacaoFonte, estaPublicado, textoFimPublicacao } from '../../shared/validadePublicacao';
import { useAgoraPublicacao } from '../lib/usePublicacao';
import Modal from './ModalFonte';

const campo = 'w-full px-3 py-2 rounded-xl border border-theme bg-theme-card text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const rot = 'block text-xs font-bold text-theme-secondary mb-1';
const btnPrim = 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50';
const btnSec = 'border border-theme text-theme-primary bg-theme-card px-4 py-2 rounded-xl font-semibold text-sm disabled:opacity-50';
const btnMini = 'flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-theme text-theme-primary bg-theme-card disabled:opacity-50';
const CLASSE_ERRO = 'text-sm rounded-xl p-3 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300';

interface FormCorrecao {
  precoVista: string; precoPrazo: string; prazoDias: string; unidade: string;
  fobCif: FobCif; inspecao: RegimeInspecao; observacao: string; motivo: string;
}

export default function AdminCotacoesFonte({ empresas, somenteLeitura, uidAtual }: { empresas: EmpresaFonte[]; somenteLeitura: boolean; uidAtual?: string }) {
  const [cotacoes, setCotacoes] = useState<CotacaoFonte[] | null>(null);
  const agora = useAgoraPublicacao((cotacoes || []).filter(c => !c.excluidoEm).map(fimPublicacaoFonte));
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [empresaId, setEmpresaId] = useState('');
  const [verExcluidas, setVerExcluidas] = useState(false);
  const [historicoDe, setHistoricoDe] = useState<string | null>(null);
  const [corrigindo, setCorrigindo] = useState<CotacaoFonte | null>(null);
  const [form, setForm] = useState<FormCorrecao | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [acao, setAcao] = useState<{ tipo: 'excluir' | 'restaurar'; cot: CotacaoFonte } | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Admin e auditor leem todas (inclusive excluídas) pelas regras.
  useEffect(() => onSnapshot(collection(db, 'cotacoesFonte'),
    s => { setCotacoes(s.docs.map(d => ({ ...(d.data() as CotacaoFonte), id: d.id }))); setErroLista(null); },
    () => setErroLista('Não foi possível carregar as cotações.')), []);

  const nomeEmpresa = (id: string) => empresas.find(e => e.id === id)?.nomeFantasia || id.slice(0, 8);
  const lista = useMemo(() => (cotacoes || [])
    .filter(c => (verExcluidas ? !!c.excluidoEm : !c.excluidoEm) && (!empresaId || c.empresaId === empresaId))
    .sort((a, b) => String(b.atualizadoEm || '').localeCompare(String(a.atualizadoEm || ''))), [cotacoes, verExcluidas, empresaId]);

  const abrirCorrecao = (c: CotacaoFonte) => {
    setCorrigindo(c); setAviso(null); setErro(null); setOk(null);
    setForm({
      precoVista: precoParaTexto(c.precoVista), precoPrazo: precoParaTexto(c.precoPrazo), prazoDias: c.prazoDias ? String(c.prazoDias) : '',
      unidade: c.unidade, fobCif: c.fobCif, inspecao: c.inspecao, observacao: c.observacao || '', motivo: '',
    });
  };
  const fecharCorrecao = () => { setCorrigindo(null); setForm(null); setAviso(null); setErro(null); };

  const dadosDoForm = (c: CotacaoFonte, f: FormCorrecao): DadosCotacaoEntrada => {
    const prazo = lerPreco(f.precoPrazo);
    return {
      produtoId: c.produtoId, localizacaoId: c.localizacaoId, unidade: f.unidade.trim(),
      precoVista: lerPreco(f.precoVista), precoPrazo: prazo,
      prazoDias: prazo === null || f.prazoDias.trim() === '' ? null : Number(f.prazoDias),
      fobCif: f.fobCif, inspecao: f.inspecao, observacao: f.observacao.trim(),
    };
  };

  const salvarCorrecao = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!corrigindo || !form || ocupado) return;
    const dados = dadosDoForm(corrigindo, form);
    const erros = validarDadosCotacao(dados);
    if (form.motivo.trim().length < 3) erros.push('Informe o motivo da correção (pelo menos 3 caracteres). Ele fica no histórico e na auditoria.');
    if (erros.length) { setErro(erros.join(' ')); return; }
    setOcupado(true); setErro(null);
    try {
      const r = await fonteCotacoes.atualizar(corrigindo.id, dados, form.motivo.trim(), !!aviso);
      if (r.precisaConfirmar) { setAviso(r.aviso || 'Confira o preço antes de gravar.'); return; }
      setOk(r.semAlteracao ? 'Nada mudou — a cotação continua igual.' : 'Cotação corrigida. A versão anterior ficou no histórico, e a correção na auditoria.');
      fecharCorrecao();
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível corrigir. Tente de novo.'));
    } finally {
      setOcupado(false);
    }
  };

  const executarAcao = async () => {
    if (!acao || ocupado || motivo.trim().length < 3) return;
    setOcupado(true); setErro(null);
    try {
      if (acao.tipo === 'excluir') await fonteCotacoes.excluir(acao.cot.id, motivo.trim());
      else await fonteCotacoes.restaurar(acao.cot.id, motivo.trim());
      setOk(acao.tipo === 'excluir' ? 'Cotação excluída (o histórico foi mantido).' : 'Cotação restaurada.');
      setAcao(null); setMotivo('');
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível concluir. Tente de novo.'));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[12rem]">
          <label className={rot} htmlFor="acf-empresa">Empresa</label>
          <select id="acf-empresa" className={campo} value={empresaId} onChange={e => setEmpresaId(e.target.value)}>
            <option value="">Todas</option>
            {empresas.map(e => <option key={e.id} value={e.id}>{e.nomeFantasia}</option>)}
          </select>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-theme-primary pb-2">
          <input type="checkbox" className="accent-[var(--primary)]" checked={verExcluidas} onChange={e => setVerExcluidas(e.target.checked)} /> Ver excluídas
        </label>
      </div>
      {somenteLeitura && <p className="text-[11px] text-theme-secondary">Perfil auditor: só leitura.</p>}
      {ok && <p role="status" className="text-sm rounded-xl p-3 border bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300">{ok}</p>}
      {erro && !corrigindo && !acao && <p role="alert" className={CLASSE_ERRO}>{erro}</p>}
      {erroLista && <p role="alert" className={CLASSE_ERRO}>{erroLista}</p>}
      {cotacoes === null && !erroLista && <p className="text-sm text-theme-secondary">Carregando cotações...</p>}
      {cotacoes !== null && lista.length === 0 && <p className="text-sm text-theme-secondary">{verExcluidas ? 'Nenhuma cotação excluída.' : 'Nenhuma cotação ativa.'}</p>}

      {lista.map(c => {
        const vista = textoVista(c), prazo = textoPrazo(c);
        return (
          <div key={c.id} className="bg-theme-card border border-theme rounded-xl p-3 space-y-1">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="min-w-0">
                <p className="font-bold text-sm text-theme-primary">{c.produtoNome} — {c.praca}/{c.estado}</p>
                <p className="text-xs text-theme-secondary">{nomeEmpresa(c.empresaId)} · v{c.versao} · atualizada em {dataHoraBR(c.atualizadoEm)}</p>
              </div>
            </div>
            {vista && <p className="text-sm font-semibold text-theme-primary">{vista}</p>}
            {prazo && <p className="text-sm font-semibold text-theme-primary">{prazo}</p>}
            <p className="text-xs text-theme-secondary">{ROTULO_FOB_CIF[c.fobCif] || c.fobCif} · {ROTULO_INSPECAO[c.inspecao] || c.inspecao}</p>
            {c.alertaAnomalia && <p className="text-[11px] text-amber-700 dark:text-amber-400">Alerta registrado: {c.alertaAnomalia}</p>}
            {c.excluidoEm && <p className="text-xs text-red-600 dark:text-red-400">Excluída em {dataHoraBR(c.excluidoEm)}{c.motivoExclusao ? ` — ${c.motivoExclusao}` : ''}</p>}
            {!c.excluidoEm && (() => {
              const fim = fimPublicacaoFonte(c);
              return estaPublicado(fim, agora)
                ? <p className="text-[11px] font-semibold text-green-700 dark:text-green-400">No ar para o público até {textoFimPublicacao(fim!)}</p>
                : <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">Fora do ar (prazo de 7 dias terminou{fim ? ` — ${textoFimPublicacao(fim)}` : ''}). Só volta se a empresa alterar ou confirmar o preço.</p>;
            })()}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {!somenteLeitura && !c.excluidoEm && <button onClick={() => abrirCorrecao(c)} className={btnMini}><Edit3 size={12} /> Corrigir</button>}
              {!somenteLeitura && !c.excluidoEm && <button onClick={() => { setAcao({ tipo: 'excluir', cot: c }); setMotivo(''); setErro(null); setOk(null); }} className={btnMini}><Trash2 size={12} /> Excluir</button>}
              {!somenteLeitura && c.excluidoEm && <button onClick={() => { setAcao({ tipo: 'restaurar', cot: c }); setMotivo(''); setErro(null); setOk(null); }} className={btnMini}><RotateCcw size={12} /> Restaurar</button>}
              <button onClick={() => setHistoricoDe(historicoDe === c.id ? null : c.id)} className={btnMini} aria-expanded={historicoDe === c.id}><History size={12} /> Histórico</button>
            </div>
            {historicoDe === c.id && <HistoricoAdmin cotacaoId={c.id} versao={c.versao} uidAtual={uidAtual} />}
          </div>
        );
      })}

      {corrigindo && form && (
        <Modal titulo={`Corrigir: ${corrigindo.produtoNome} — ${corrigindo.praca}`} onClose={fecharCorrecao}>
          <form onSubmit={salvarCorrecao} className="space-y-3">
            <p className="text-xs text-theme-secondary">Correção do administrador em nome de {nomeEmpresa(corrigindo.empresaId)}: fica no histórico da cotação e na auditoria (ADMIN_OVERRIDE), com o motivo.</p>
            <div className="grid grid-cols-2 gap-2">
              <div><label className={rot} htmlFor="acf-vista">Preço à vista (R$)</label><input id="acf-vista" inputMode="decimal" className={campo} value={form.precoVista} onChange={e => setForm({ ...form, precoVista: e.target.value })} /></div>
              <div><label className={rot} htmlFor="acf-prazo">Preço a prazo (R$)</label><input id="acf-prazo" inputMode="decimal" className={campo} value={form.precoPrazo} onChange={e => setForm({ ...form, precoPrazo: e.target.value })} /></div>
              {form.precoPrazo.trim() !== '' && (
                <div><label className={rot} htmlFor="acf-dias">Prazo (dias)</label><input id="acf-dias" type="number" min={1} max={365} className={campo} value={form.prazoDias} onChange={e => setForm({ ...form, prazoDias: e.target.value })} /></div>
              )}
              <div><label className={rot} htmlFor="acf-unid">Unidade</label><input id="acf-unid" maxLength={30} className={campo} value={form.unidade} onChange={e => setForm({ ...form, unidade: e.target.value })} /></div>
              <div>
                <label className={rot} htmlFor="acf-fob">Condição</label>
                <select id="acf-fob" className={campo} value={form.fobCif} onChange={e => setForm({ ...form, fobCif: e.target.value as FobCif })}>
                  {(Object.keys(ROTULO_FOB_CIF) as FobCif[]).map(k => <option key={k} value={k}>{ROTULO_FOB_CIF[k]}</option>)}
                </select>
              </div>
              <div>
                <label className={rot} htmlFor="acf-insp">Inspeção</label>
                <select id="acf-insp" className={campo} value={form.inspecao} onChange={e => setForm({ ...form, inspecao: e.target.value as RegimeInspecao })}>
                  {(Object.keys(ROTULO_INSPECAO) as RegimeInspecao[]).map(k => <option key={k} value={k}>{ROTULO_INSPECAO[k]}</option>)}
                </select>
              </div>
            </div>
            <div><label className={rot} htmlFor="acf-obs">Observação</label><textarea id="acf-obs" rows={2} maxLength={500} className={campo} value={form.observacao} onChange={e => setForm({ ...form, observacao: e.target.value })} /></div>
            <div><label className={rot} htmlFor="acf-motivo">Motivo da correção (obrigatório)</label><input id="acf-motivo" maxLength={300} className={campo} value={form.motivo} onChange={e => setForm({ ...form, motivo: e.target.value })} /></div>
            {aviso && (
              <div role="alert" className="flex gap-2 text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
                <AlertTriangle size={18} className="shrink-0 mt-0.5" /><p>{aviso} Se estiver certo, grave de novo.</p>
              </div>
            )}
            {erro && <p role="alert" className={CLASSE_ERRO}>{erro}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={ocupado} className={btnPrim}>{ocupado ? 'Gravando...' : aviso ? 'O preço está certo — gravar' : 'Gravar correção'}</button>
              <button type="button" onClick={fecharCorrecao} disabled={ocupado} className={btnSec}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}

      {acao && (
        <Modal titulo={`${acao.tipo === 'excluir' ? 'Excluir' : 'Restaurar'}: ${acao.cot.produtoNome} — ${acao.cot.praca}`} onClose={() => { setAcao(null); setErro(null); }}>
          <p className="text-sm text-theme-secondary">{acao.tipo === 'excluir' ? 'Sai da tela pública; o histórico continua guardado.' : 'Volta a aparecer na tela pública.'} Fica registrado como ação do administrador.</p>
          <label className={rot} htmlFor="acf-motivo-acao">Motivo (obrigatório)</label>
          <input id="acf-motivo-acao" className={campo} maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus />
          {motivo.trim().length > 0 && motivo.trim().length < 3 && <p className="text-[11px] text-theme-secondary">Pelo menos 3 caracteres.</p>}
          {erro && <p role="alert" className={CLASSE_ERRO}>{erro}</p>}
          <div className="flex gap-2">
            <button onClick={executarAcao} disabled={ocupado || motivo.trim().length < 3} className={btnPrim}>{ocupado ? 'Enviando...' : acao.tipo === 'excluir' ? 'Excluir' : 'Restaurar'}</button>
            <button onClick={() => { setAcao(null); setErro(null); }} disabled={ocupado} className={btnSec}>Cancelar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function HistoricoAdmin({ cotacaoId, versao, uidAtual }: { cotacaoId: string; versao: number; uidAtual?: string }) {
  const { versoes, erro } = useVersoesCotacao(cotacaoId, versao);
  return (
    <div className="border-t border-theme pt-2">
      {erro ? <p className="text-xs text-red-600 dark:text-red-400">{erro}</p>
        : versoes === null ? <p className="text-xs text-theme-secondary">Carregando histórico...</p>
          : <ListaVersoesFonte versoes={versoes} uidAtual={uidAtual} />}
    </div>
  );
}
