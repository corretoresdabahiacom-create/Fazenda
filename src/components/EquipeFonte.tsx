/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// "Equipe" dentro de "Minhas cotações (fonte)", só para o GERENTE: convida
// usuários comuns da própria empresa e suspende, reativa ou cancela o acesso
// deles. Tudo passa por /api/fonte-equipe, que confere e registra na auditoria.

import { useCallback, useEffect, useState } from 'react';
import { Copy, Send, UserPlus } from 'lucide-react';
import { fonteEquipe, type MembroEquipe, type ConviteEquipe } from '../lib/fontesApi';
import { mensagemDeErro } from '../lib/mensagemErro';
import { dataHoraBR } from '../lib/cotacoesFonteFiltros';
import { VALIDADE_CONVITE_DIAS } from '../../shared/fontesCotacao';
import ModalFonte from './ModalFonte';

const campo = 'w-full px-3 py-2 rounded-xl border border-theme bg-theme-card text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const rot = 'block text-xs font-bold text-theme-secondary mb-1';
const btnMini = 'text-xs font-bold px-2.5 py-1.5 rounded-lg border border-theme text-theme-primary bg-theme-card disabled:opacity-50';
const btnPrim = 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50';
const ERRO = 'text-sm rounded-xl p-3 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300';

export default function EquipeFonte({ uidAtual, nomeEmpresa }: { uidAtual: string; nomeEmpresa: string }) {
  const [usuarios, setUsuarios] = useState<MembroEquipe[] | null>(null);
  const [convites, setConvites] = useState<ConviteEquipe[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [novo, setNovo] = useState<{ nome: string; email: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [acao, setAcao] = useState<{ tipo: 'suspender' | 'reativar' | 'revogar'; m: MembroEquipe } | null>(null);
  const [motivo, setMotivo] = useState('');

  const carregar = useCallback(async () => {
    try {
      const r = await fonteEquipe.listar();
      setUsuarios(r.usuarios.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))); setConvites(r.convites); setErro(null);
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível carregar a equipe.'));
    }
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const executar = async (f: () => Promise<unknown>, texto: string) => {
    if (ocupado) return false;
    setOcupado(true); setErro(null); setOk(null);
    try { await f(); setOk(texto); await carregar(); return true; }
    catch (err) { setErro(mensagemDeErro(err, 'Não foi possível concluir.')); return false; }
    finally { setOcupado(false); }
  };

  const textoWhats = (l: string) => `Olá! Você foi convidado para publicar cotações da ${nomeEmpresa} no Agro Gestão. Abra o link para criar sua senha (vale uma vez só e expira em ${VALIDADE_CONVITE_DIAS} dias): ${l}`;
  const status = (m: MembroEquipe) => (m.ativo ? 'Ativo' : m.revogadoEm || !m.suspensoEm ? 'Cancelado' : 'Suspenso');

  return (
    <section className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="font-bold text-theme-primary">Equipe da empresa</h2>
        <button onClick={() => { setNovo({ nome: '', email: '' }); setLink(null); setErro(null); setOk(null); }} className={`${btnPrim} flex items-center gap-1.5`}><UserPlus size={15} /> Convidar pessoa</button>
      </div>
      <p className="text-[11px] text-theme-secondary">Como gerente, você convida usuários comuns (eles alteram só as cotações que criarem) e pode suspender ou cancelar o acesso deles. Papel, permissões e e-mail são com o administrador.</p>
      {ok && <p role="status" className="text-sm text-green-700 dark:text-green-400">{ok}</p>}
      {erro && !acao && !novo && <p role="alert" className={ERRO}>{erro}</p>}
      {usuarios === null && !erro && <p className="text-sm text-theme-secondary">Carregando equipe...</p>}
      {(usuarios || []).map(m => (
        <div key={m.uid} className="border border-theme rounded-xl p-2.5 flex items-start justify-between gap-2 flex-wrap text-xs text-theme-primary">
          <div className="min-w-0">
            <p className="font-bold text-sm">{m.nome}{m.uid === uidAtual ? ' (você)' : ''} <span className="font-normal text-theme-secondary">({m.papel === 'SOURCE_MANAGER' ? 'Gerente' : 'Usuário'})</span></p>
            <p className="text-theme-secondary break-all">{m.email} · {status(m)}</p>
          </div>
          {m.papel === 'SOURCE_USER' && m.uid !== uidAtual && !m.revogadoEm && (m.ativo || m.suspensoEm) && (
            <div className="flex gap-1.5 flex-wrap">
              {m.ativo
                ? <button onClick={() => { setAcao({ tipo: 'suspender', m }); setMotivo(''); setErro(null); }} className={btnMini}>Suspender</button>
                : <button onClick={() => { setAcao({ tipo: 'reativar', m }); setMotivo(''); setErro(null); }} className={btnMini}>Reativar</button>}
              <button onClick={() => { setAcao({ tipo: 'revogar', m }); setMotivo(''); setErro(null); }} className={btnMini}>Cancelar acesso</button>
            </div>
          )}
        </div>
      ))}
      {convites.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-theme-secondary">Convites em aberto</p>
          {convites.map(c => (
            <div key={c.id} className="border border-dashed border-theme rounded-xl p-2.5 flex items-center justify-between gap-2 flex-wrap text-xs text-theme-primary">
              <span className="break-all">{c.nome} · {c.email} · expira em {dataHoraBR(c.expiraEm)}</span>
              <button disabled={ocupado} onClick={() => executar(() => fonteEquipe.cancelarConvite(c.id), 'Convite cancelado.')} className={btnMini}>Cancelar convite</button>
            </div>
          ))}
        </div>
      )}

      {novo && (
        <ModalFonte titulo="Convidar pessoa" onClose={() => { setNovo(null); setLink(null); setErro(null); }}>
          {!link ? (
            <form className="space-y-3" onSubmit={async ev => {
              ev.preventDefault();
              if (ocupado || !novo.nome.trim() || !novo.email.trim()) return;
              setOcupado(true); setErro(null);
              try { const r = await fonteEquipe.convidar(novo.email.trim(), novo.nome.trim()); setLink(r.link); await carregar(); }
              catch (err) { setErro(mensagemDeErro(err, 'Não foi possível gerar o convite.')); }
              finally { setOcupado(false); }
            }}>
              <div><label className={rot} htmlFor="eq-nome">Nome</label><input id="eq-nome" className={campo} value={novo.nome} onChange={e => setNovo({ ...novo, nome: e.target.value })} autoFocus /></div>
              <div><label className={rot} htmlFor="eq-email">E-mail</label><input id="eq-email" type="email" className={campo} value={novo.email} onChange={e => setNovo({ ...novo, email: e.target.value })} /></div>
              <p className="text-[11px] text-theme-secondary">A pessoa entra como Usuário (altera só as cotações que criar).</p>
              {erro && <p role="alert" className={ERRO}>{erro}</p>}
              <button type="submit" disabled={ocupado || !novo.nome.trim() || !novo.email.trim()} className={btnPrim}>{ocupado ? 'Gerando...' : 'Gerar link'}</button>
            </form>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-theme-secondary">Envie este link para <strong className="text-theme-primary">{novo.email}</strong>. Ele só aparece agora.</p>
              <div className="rounded-xl border border-theme bg-theme-secondary p-2 text-xs font-mono break-all text-theme-primary select-all">{link}</div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => navigator.clipboard?.writeText(link).then(() => setOk('Link copiado.')).catch(() => setOk(null))} className={`${btnMini} flex items-center gap-1`}><Copy size={13} /> Copiar link</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(textoWhats(link))}`} target="_blank" rel="noopener noreferrer" className={`${btnMini} flex items-center gap-1`}><Send size={13} /> Enviar pelo WhatsApp</a>
              </div>
            </div>
          )}
        </ModalFonte>
      )}

      {acao && (
        <ModalFonte titulo={`${acao.tipo === 'suspender' ? 'Suspender' : acao.tipo === 'reativar' ? 'Reativar' : 'Cancelar o acesso de'} ${acao.m.nome}`} onClose={() => { setAcao(null); setErro(null); }}>
          <p className="text-sm text-theme-secondary">
            {acao.tipo === 'suspender' ? 'Temporário: a pessoa não publica nem altera até você reativar.' : acao.tipo === 'reativar' ? 'A pessoa volta a publicar e alterar.' : 'Definitivo: para voltar, só com um convite novo. O histórico fica guardado.'}
          </p>
          <label className={rot} htmlFor="eq-motivo">Motivo (obrigatório)</label>
          <input id="eq-motivo" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} autoFocus />
          {motivo.trim().length > 0 && motivo.trim().length < 3 && <p className="text-[11px] text-theme-secondary">Pelo menos 3 caracteres.</p>}
          {erro && <p role="alert" className={ERRO}>{erro}</p>}
          <button disabled={ocupado || motivo.trim().length < 3} className={btnPrim}
            onClick={async () => {
              const a = acao, m = motivo.trim();
              const f = a.tipo === 'suspender' ? () => fonteEquipe.suspender(a.m.uid, m) : a.tipo === 'reativar' ? () => fonteEquipe.reativar(a.m.uid, m) : () => fonteEquipe.revogar(a.m.uid, m);
              if (await executar(f, a.tipo === 'suspender' ? 'Acesso suspenso.' : a.tipo === 'reativar' ? 'Acesso reativado.' : 'Acesso cancelado.')) setAcao(null);
            }}>
            Confirmar
          </button>
        </ModalFonte>
      )}
    </section>
  );
}
