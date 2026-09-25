/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Painel Admin → "Fontes Verificadas": cadastro das empresas-fonte de
// cotação, convites, usuários e trilha de auditoria. Tudo passa pelo
// servidor (/api/admin-fontes), que grava e registra a auditoria.

import type { FormEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Edit3, X, Copy, Send, Ban, RefreshCw, BadgeCheck, UserX } from 'lucide-react';
import { adminFontes, auditoriaFontes, type ListaAdminFontes, type AuditoriaFontes } from '../lib/fontesApi';
import { auth } from '../lib/firebase';
import Modal from './ModalFonte';
import AdminCotacoesFonte from './AdminCotacoesFonte';
import { mensagemDeErro } from '../lib/mensagemErro';
import { useCatalogoCotacoes } from '../lib/useCatalogoCotacoes';
import { dataHoraBR, jsonCurto } from '../lib/cotacoesFonteFiltros';
import {
  TIPOS_EMPRESA, VALIDADE_CONVITE_DIAS, TERMO_FONTE_VERSAO, validarCnpj, soDigitos, fonteVerificada,
  type EmpresaFonte, type StatusEmpresa, type TipoEmpresa, type PapelFonte, type StatusConvite,
} from '../../shared/fontesCotacao';

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

const ROTULO_STATUS: Record<StatusEmpresa, string> = {
  PENDING: 'Pendente', VERIFIED: 'Verificada', SUSPENDED: 'Suspensa', INACTIVE: 'Inativa',
};
const COR_STATUS: Record<StatusEmpresa, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  VERIFIED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  SUSPENDED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  INACTIVE: 'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
};
const ROTULO_CONVITE: Record<StatusConvite, string> = {
  PENDENTE: 'Pendente', ENVIADO: 'Enviado', UTILIZADO: 'Utilizado', EXPIRADO: 'Expirado', CANCELADO: 'Cancelado',
};
const ROTULO_PAPEL: Record<PapelFonte, string> = { SOURCE_MANAGER: 'Gerente', SOURCE_USER: 'Usuário' };

const campo = 'w-full px-3 py-2 rounded-xl border border-theme bg-theme-card text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const rot = 'block text-[11px] font-bold text-theme-secondary mb-1';
const btnPrim = 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50';
const btnSec = 'border border-theme text-theme-primary bg-theme-card px-4 py-2 rounded-xl font-semibold text-sm disabled:opacity-50';
const btnMini = 'flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg border border-theme text-theme-primary bg-theme-card disabled:opacity-50';
const CLASSE_ERRO = 'text-sm rounded-xl p-3 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300';

function formatarCnpj(c: string): string {
  const d = soDigitos(c);
  if (d.length !== 14) return c;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}
const uidCurto = (u: string | null | undefined) => (u ? `${u.slice(0, 6)}…` : 'sistema');

interface FormEmpresa {
  id?: string;
  razaoSocial: string; nomeFantasia: string; cnpj: string; inscricaoEstadual: string;
  estado: string; cidade: string; endereco: string; telefone: string; site: string; tipo: TipoEmpresa;
  produtosAutorizados: string[]; pracasAutorizadas: string[];
  respNome: string; respCargo: string; respEmail: string; respTelefone: string;
}
const FORM_VAZIO: FormEmpresa = {
  razaoSocial: '', nomeFantasia: '', cnpj: '', inscricaoEstadual: '', estado: 'BA', cidade: '', endereco: '',
  telefone: '', site: '', tipo: 'FRIGORIFICO', produtosAutorizados: [], pracasAutorizadas: [],
  respNome: '', respCargo: '', respEmail: '', respTelefone: '',
};

type Secao = 'empresas' | 'convites' | 'usuarios' | 'cotacoes' | 'auditoria' | 'auditores';

/**
 * modo "auditor": mesma tela, SÓ LEITURA — dados de /api/auditoria-fontes e
 * nenhum botão que grava (o servidor também não aceita escrita do auditor).
 */
export default function AdminFontesVerificadas({ modo = 'admin' }: { modo?: 'admin' | 'auditor' }) {
  const soLeitura = modo === 'auditor';
  const formRef = useRef<HTMLFormElement>(null);
  const [emailAuditor, setEmailAuditor] = useState('');
  const [removerAud, setRemoverAud] = useState<{ uid: string; email: string } | null>(null);
  const { produtos, localizacoes, carregado: catalogoCarregado } = useCatalogoCotacoes();
  const [dados, setDados] = useState<ListaAdminFontes | null>(null);
  // Aba "Auditoria": lida só quando aberta (e a cada "Atualizar" com ela aberta).
  const [dadosAuditoria, setDadosAuditoria] = useState<AuditoriaFontes | null>(null);
  const [erroAuditoria, setErroAuditoria] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [secao, setSecao] = useState<Secao>('empresas');
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const [form, setForm] = useState<FormEmpresa | null>(null);
  const [statusAcao, setStatusAcao] = useState<{ empresa: EmpresaFonte; status: StatusEmpresa } | null>(null);
  const [convite, setConvite] = useState<{ empresa: EmpresaFonte; email: string; nome: string; papel: PapelFonte } | null>(null);
  const [linkGerado, setLinkGerado] = useState<{ link: string; empresa: string; email: string } | null>(null);
  // Ação do admin sobre quem entrou pelo convite (sempre com motivo).
  const [revogar, setRevogar] = useState<{ uid: string; nome: string; tipo: 'revogar' | 'suspender' | 'reativar' | 'papel'; papel?: PapelFonte } | null>(null);
  // Permissões por pessoa (null = tudo o que a empresa pode) e troca de e-mail.
  const [permissoes, setPermissoes] = useState<{ uid: string; nome: string; empresaId: string; produtos: string[] | null; pracas: string[] | null } | null>(null);
  const [trocaEmail, setTrocaEmail] = useState<{ uid: string; nome: string; atual: string; novo: string } | null>(null);
  const [motivo, setMotivo] = useState('');
  const [copiado, setCopiado] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setDados(await (soLeitura ? auditoriaFontes.listar() : adminFontes.listar()));
      setErro(null);
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível carregar as fontes verificadas.'));
    } finally {
      setCarregando(false);
    }
  }, [soLeitura]);
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    if (secao !== 'auditoria') return;
    let vivo = true;
    setErroAuditoria(null);
    (soLeitura ? auditoriaFontes.listarAuditoria() : adminFontes.listarAuditoria())
      .then(r => { if (vivo) setDadosAuditoria(r); })
      .catch(err => { if (vivo) setErroAuditoria(mensagemDeErro(err, 'Não foi possível carregar a auditoria.')); });
    return () => { vivo = false; };
  }, [secao, soLeitura, dados]);
  // Abrir o formulário leva a tela até ele (a página rola dentro do <main>,
  // não na janela — window.scrollTo não fazia nada).
  useEffect(() => { if (form) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [form?.id, !!form]); // eslint-disable-line react-hooks/exhaustive-deps

  const empresas = dados?.empresas ?? [];
  const nomeEmpresa = (id?: string) => (id && empresas.find(e => e.id === id)?.nomeFantasia) || (id ? id.slice(0, 6) : '—');
  const seloDe = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const e of empresas) {
      const comTermo = (dados?.usuarios ?? []).some(u => u.empresaId === e.id && u.ativo && u.termoVersao === TERMO_FONTE_VERSAO);
      m.set(e.id, fonteVerificada(e, comTermo));
    }
    return m;
  }, [empresas, dados?.usuarios]);

  const executar = async (acao: () => Promise<unknown>, ok: string | (() => string)) => {
    if (ocupado) return false;
    setOcupado(true); setMsg(null);
    try {
      await acao();
      setMsg({ tipo: 'ok', texto: typeof ok === 'function' ? ok() : ok });
      await carregar();
      return true;
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemDeErro(err, 'Não foi possível concluir. Tente de novo.') });
      return false;
    } finally {
      setOcupado(false);
    }
  };

  // ---------- Empresa ----------
  const editar = (e: EmpresaFonte) => setForm({
    id: e.id, razaoSocial: e.razaoSocial, nomeFantasia: e.nomeFantasia, cnpj: formatarCnpj(e.cnpj),
    inscricaoEstadual: e.inscricaoEstadual || '', estado: e.estado, cidade: e.cidade, endereco: e.endereco || '',
    telefone: e.telefone || '', site: e.site || '', tipo: e.tipo,
    produtosAutorizados: [...(e.produtosAutorizados || [])], pracasAutorizadas: [...(e.pracasAutorizadas || [])],
    respNome: e.responsavel?.nome || '', respCargo: e.responsavel?.cargo || '',
    respEmail: e.responsavel?.email || '', respTelefone: e.responsavel?.telefone || '',
  });

  const cnpjDigitos = form ? soDigitos(form.cnpj) : '';
  const cnpjOk = form ? validarCnpj(form.cnpj) : false;

  const salvarEmpresa = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!form) return;
    const faltando: string[] = [];
    if (!form.razaoSocial.trim()) faltando.push('razão social');
    if (!form.nomeFantasia.trim()) faltando.push('nome fantasia');
    if (!form.cidade.trim()) faltando.push('cidade');
    if (!form.respNome.trim()) faltando.push('nome do responsável');
    if (!form.respEmail.trim()) faltando.push('e-mail do responsável');
    if (faltando.length) { setMsg({ tipo: 'erro', texto: `Preencha: ${faltando.join(', ')}.` }); return; }
    const opc = (v: string) => (v.trim() ? v.trim() : undefined);
    const empresa: Partial<EmpresaFonte> = {
      ...(form.id ? { id: form.id } : {}),
      razaoSocial: form.razaoSocial.trim(), nomeFantasia: form.nomeFantasia.trim(), cnpj: cnpjDigitos,
      inscricaoEstadual: opc(form.inscricaoEstadual), estado: form.estado, cidade: form.cidade.trim(),
      endereco: opc(form.endereco), telefone: opc(form.telefone), site: opc(form.site), tipo: form.tipo,
      produtosAutorizados: form.produtosAutorizados, pracasAutorizadas: form.pracasAutorizadas,
      responsavel: {
        nome: form.respNome.trim(), email: form.respEmail.trim(),
        ...(opc(form.respCargo) ? { cargo: form.respCargo.trim() } : {}),
        ...(opc(form.respTelefone) ? { telefone: form.respTelefone.trim() } : {}),
      },
    };
    let avisos: string[] = [];
    const ok = await executar(
      async () => { avisos = (await adminFontes.salvarEmpresa(empresa)).avisos ?? []; },
      () => [form.id ? 'Empresa atualizada.' : 'Empresa cadastrada (status: pendente).', ...avisos].join(' '),
    );
    if (ok) setForm(null);
  };

  const alternar = (lista: string[], id: string) => (lista.includes(id) ? lista.filter(x => x !== id) : [...lista, id]);
  // Ids autorizados que não existem mais no catálogo (item apagado em
  // Cotações Manuais): aparecem para o admin tirar; o servidor também os
  // retira ao salvar. Só depois de o catálogo vir do servidor.
  const orfaosProd = form && catalogoCarregado ? form.produtosAutorizados.filter(id => !produtos.some(p => p.id === id)) : [];
  const orfaosLoc = form && catalogoCarregado ? form.pracasAutorizadas.filter(id => !localizacoes.some(l => l.id === id)) : [];
  // Erro com janela aberta aparece DENTRO dela (atrás do fundo escuro
  // ninguém lê); com o formulário aberto, junto do botão Salvar.
  const erroMsg = msg?.tipo === 'erro' ? msg.texto : null;
  const erroEmJanela = !!(statusAcao || revogar || convite || form || removerAud || permissoes || trocaEmail);
  const motivoOk = motivo.trim().length >= 3;

  // ---------- Convite ----------
  const gerarConvite = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!convite || ocupado) return;
    if (!convite.email.trim() || !convite.nome.trim()) { setMsg({ tipo: 'erro', texto: 'Informe o nome e o e-mail da pessoa.' }); return; }
    setOcupado(true); setMsg(null);
    try {
      const r = await adminFontes.gerarConvite(convite.empresa.id, convite.email.trim(), convite.nome.trim(), convite.papel);
      setLinkGerado({ link: r.link, empresa: convite.empresa.nomeFantasia, email: convite.email.trim() });
      setConvite(null); setCopiado(false);
      await carregar();
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemDeErro(err, 'Não foi possível gerar o convite.') });
    } finally {
      setOcupado(false);
    }
  };

  const copiar = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); }
    catch { setCopiado(false); window.prompt('Copie o link:', texto); }
  };

  const textoWhats = (l: { link: string; empresa: string }) =>
    `Olá! Você foi convidado para publicar cotações da ${l.empresa} no Agro Gestão. Abra o link para criar sua senha (vale uma vez só e expira em ${VALIDADE_CONVITE_DIAS} dias): ${l.link}`;

  if (carregando && !dados) return <p className="text-sm text-theme-secondary p-2">Carregando fontes verificadas...</p>;

  const convites = [...(dados?.convites ?? [])].sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
  const usuarios = [...(dados?.usuarios ?? [])].sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
  const auditoria = [...(dadosAuditoria?.auditoria ?? [])].sort((a, b) => (b.em || '').localeCompare(a.em || ''));
  const negados = [...(Array.isArray(dadosAuditoria?.auditoriaNegados) ? dadosAuditoria!.auditoriaNegados! : [])].sort((a, b) => (b.em || '').localeCompare(a.em || ''));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-sm font-bold text-theme-primary flex items-center gap-1.5"><BadgeCheck size={16} className="text-[var(--primary)]" /> Fontes Verificadas de Cotação</h2>
          <p className="text-[11px] text-theme-secondary">Empresas que publicam as próprias cotações. Toda ação fica na auditoria.</p>
        </div>
        <button onClick={carregar} disabled={carregando} className={btnMini}><RefreshCw size={13} /> Atualizar</button>
      </div>

      {erro && <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">{erro}</p>}
      {msg && (msg.tipo === 'ok' || !erroEmJanela) && (
        <p role={msg.tipo === 'ok' ? 'status' : 'alert'} className={`text-sm rounded-xl p-3 border ${msg.tipo === 'ok'
          ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
          : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'}`}>{msg.texto}</p>
      )}

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 bg-theme-secondary p-1 rounded-xl" role="tablist">
        {([['empresas', `Empresas (${empresas.length})`], ['convites', `Convites (${convites.length})`], ['usuarios', `Usuários (${usuarios.length})`], ['cotacoes', 'Cotações'], ['auditoria', 'Auditoria'],
          ...(soLeitura ? [] : [['auditores', `Auditores (${(dados?.auditores ?? []).filter(a => a.ativo).length})`]])] as [Secao, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={secao === id} onClick={() => setSecao(id)}
            className={`px-2 py-1.5 rounded-lg text-[11px] font-bold ${secao === id ? 'bg-theme-card text-[var(--primary)] shadow-sm' : 'text-theme-secondary'}`}>
            {label}
          </button>
        ))}
      </div>

      {/* ---------- Empresas ---------- */}
      {secao === 'empresas' && (
        <div className="space-y-2">
          {!form && !soLeitura && <button onClick={() => { setForm({ ...FORM_VAZIO }); setMsg(null); }} className={`${btnPrim} flex items-center gap-1.5`}><Plus size={15} /> Nova empresa</button>}

          {form && (
            <form ref={formRef} onSubmit={salvarEmpresa} className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3 scroll-mt-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-theme-primary text-sm">{form.id ? 'Editar empresa' : 'Nova empresa'}</h3>
                <button type="button" onClick={() => { setForm(null); setMsg(null); }} className="p-1 text-theme-secondary" aria-label="Fechar"><X size={18} /></button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={rot} htmlFor="afv-form-razaoSocial">Razão social *</label><input id="afv-form-razaoSocial" className={campo} value={form.razaoSocial} onChange={e => setForm({ ...form, razaoSocial: e.target.value })} /></div>
                <div><label className={rot} htmlFor="afv-form-nomeFantasia">Nome fantasia * (aparece para o público)</label><input id="afv-form-nomeFantasia" className={campo} value={form.nomeFantasia} onChange={e => setForm({ ...form, nomeFantasia: e.target.value })} /></div>
                <div>
                  <label className={rot} htmlFor="afv-form-cnpj">CNPJ</label>
                  <input id="afv-form-cnpj" className={campo} inputMode="numeric" value={form.cnpj} onChange={e => setForm({ ...form, cnpj: e.target.value })} placeholder="00.000.000/0000-00" />
                  {cnpjDigitos.length > 0 && (
                    <p className={`text-[11px] mt-1 ${cnpjOk ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                      {cnpjOk ? '✓ Dígitos verificadores conferem (não consulta a Receita).' : cnpjDigitos.length < 14 ? `Faltam ${14 - cnpjDigitos.length} dígito(s).` : 'CNPJ inválido: dígitos verificadores não conferem. Sem CNPJ válido a empresa não recebe o selo.'}
                    </p>
                  )}
                </div>
                <div><label className={rot} htmlFor="afv-form-inscricaoEstadual">Inscrição estadual</label><input id="afv-form-inscricaoEstadual" className={campo} value={form.inscricaoEstadual} onChange={e => setForm({ ...form, inscricaoEstadual: e.target.value })} /></div>
                <div>
                  <label className={rot} htmlFor="afv-form-tipo">Tipo</label>
                  <select id="afv-form-tipo" className={campo} value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value as TipoEmpresa })}>
                    {(Object.keys(TIPOS_EMPRESA) as TipoEmpresa[]).map(t => <option key={t} value={t}>{TIPOS_EMPRESA[t]}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-[5rem_1fr] gap-2">
                  <div>
                    <label className={rot} htmlFor="afv-form-estado">UF</label>
                    <select id="afv-form-estado" className={campo} value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value })}>
                      {UFS.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div><label className={rot} htmlFor="afv-form-cidade">Cidade *</label><input id="afv-form-cidade" className={campo} value={form.cidade} onChange={e => setForm({ ...form, cidade: e.target.value })} /></div>
                </div>
                <div><label className={rot} htmlFor="afv-form-endereco">Endereço</label><input id="afv-form-endereco" className={campo} value={form.endereco} onChange={e => setForm({ ...form, endereco: e.target.value })} /></div>
                <div><label className={rot} htmlFor="afv-form-telefone">Telefone</label><input id="afv-form-telefone" className={campo} inputMode="tel" value={form.telefone} onChange={e => setForm({ ...form, telefone: e.target.value })} /></div>
                <div className="sm:col-span-2"><label className={rot} htmlFor="afv-form-site">Site</label><input id="afv-form-site" className={campo} value={form.site} onChange={e => setForm({ ...form, site: e.target.value })} placeholder="https://" /></div>
              </div>

              <fieldset className="border border-theme rounded-xl p-3 space-y-2">
                <legend className="text-xs font-bold text-theme-secondary px-1">Responsável (não aparece para o público)</legend>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div><label className={rot} htmlFor="afv-form-respNome">Nome *</label><input id="afv-form-respNome" className={campo} value={form.respNome} onChange={e => setForm({ ...form, respNome: e.target.value })} /></div>
                  <div><label className={rot} htmlFor="afv-form-respCargo">Cargo</label><input id="afv-form-respCargo" className={campo} value={form.respCargo} onChange={e => setForm({ ...form, respCargo: e.target.value })} /></div>
                  <div><label className={rot} htmlFor="afv-form-respEmail">E-mail *</label><input id="afv-form-respEmail" type="email" className={campo} value={form.respEmail} onChange={e => setForm({ ...form, respEmail: e.target.value })} /></div>
                  <div><label className={rot} htmlFor="afv-form-respTelefone">Telefone</label><input id="afv-form-respTelefone" className={campo} inputMode="tel" value={form.respTelefone} onChange={e => setForm({ ...form, respTelefone: e.target.value })} /></div>
                </div>
              </fieldset>

              <div className="grid sm:grid-cols-2 gap-3">
                <fieldset className="border border-theme rounded-xl p-3">
                  <legend className="text-xs font-bold text-theme-secondary px-1">Produtos autorizados ({form.produtosAutorizados.length})</legend>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {produtos.length === 0 && <p className="text-xs text-theme-secondary">Nenhum produto no catálogo (cadastre em Cotações Manuais).</p>}
                    {produtos.map(p => (
                      <label key={p.id} className="flex items-center gap-2 text-sm text-theme-primary">
                        <input type="checkbox" className="accent-[var(--primary)]" checked={form.produtosAutorizados.includes(p.id)}
                          onChange={() => setForm({ ...form, produtosAutorizados: alternar(form.produtosAutorizados, p.id) })} />
                        {p.icone} {p.nome} <span className="text-[10px] text-theme-secondary">({p.categoria})</span>
                      </label>
                    ))}
                    {orfaosProd.map(id => (
                      <label key={id} className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                        <input type="checkbox" className="accent-[var(--primary)]" checked
                          onChange={() => setForm({ ...form, produtosAutorizados: form.produtosAutorizados.filter(x => x !== id) })} />
                        Não existe mais no catálogo <span className="text-[10px] font-mono">({id})</span> — desmarque (sai ao salvar)
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="border border-theme rounded-xl p-3">
                  <legend className="text-xs font-bold text-theme-secondary px-1">Praças autorizadas ({form.pracasAutorizadas.length})</legend>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {localizacoes.length === 0 && <p className="text-xs text-theme-secondary">Nenhuma praça no catálogo (cadastre em Cotações Manuais).</p>}
                    {localizacoes.map(l => (
                      <label key={l.id} className="flex items-center gap-2 text-sm text-theme-primary">
                        <input type="checkbox" className="accent-[var(--primary)]" checked={form.pracasAutorizadas.includes(l.id)}
                          onChange={() => setForm({ ...form, pracasAutorizadas: alternar(form.pracasAutorizadas, l.id) })} />
                        {l.local} — {l.estado}
                      </label>
                    ))}
                    {orfaosLoc.map(id => (
                      <label key={id} className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                        <input type="checkbox" className="accent-[var(--primary)]" checked
                          onChange={() => setForm({ ...form, pracasAutorizadas: form.pracasAutorizadas.filter(x => x !== id) })} />
                        Não existe mais no catálogo <span className="text-[10px] font-mono">({id})</span> — desmarque (sai ao salvar)
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>

              {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={ocupado} className={btnPrim}>{ocupado ? 'Salvando...' : 'Salvar'}</button>
                <button type="button" onClick={() => { setForm(null); setMsg(null); }} className={btnSec}>Cancelar</button>
              </div>
            </form>
          )}

          {empresas.length === 0 && !form && <p className="text-sm text-theme-secondary">Nenhuma empresa cadastrada ainda.</p>}
          {empresas.map(e => (
            <div key={e.id} className="bg-theme-card border border-theme rounded-2xl p-3 space-y-2">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="font-bold text-theme-primary text-sm">{e.nomeFantasia}</p>
                  <p className="text-xs text-theme-secondary truncate">{e.razaoSocial} · {TIPOS_EMPRESA[e.tipo] || e.tipo} · {e.cidade}/{e.estado}</p>
                  <p className="text-xs text-theme-secondary">
                    CNPJ {formatarCnpj(e.cnpj) || '—'} {e.cnpjValido ? <span className="text-green-700 dark:text-green-400">✓</span> : <span className="text-red-600 dark:text-red-400">(inválido)</span>}
                    {' · '}Responsável: {e.responsavel?.nome || '—'}
                  </p>
                  <p className="text-[11px] text-theme-secondary">{e.produtosAutorizados?.length || 0} produto(s) · {e.pracasAutorizadas?.length || 0} praça(s)</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${COR_STATUS[e.status]}`}>{ROTULO_STATUS[e.status] || e.status}</span>
                  {seloDe.get(e.id)
                    ? <span className="text-[10px] font-bold text-green-700 dark:text-green-400">✓ Selo ativo</span>
                    : <span className="text-[10px] text-theme-secondary" title="Selo exige: status Verificada, CNPJ válido, responsável com nome e e-mail e ao menos um usuário ativo com o termo atual aceito.">Sem selo</span>}
                </div>
              </div>
              {!soLeitura && <div className="flex flex-wrap gap-1.5">
                <button onClick={() => { editar(e); setMsg(null); }} className={btnMini}><Edit3 size={12} /> Editar</button>
                {/* O servidor recusa "verificada" com CNPJ inválido e convite para empresa suspensa/inativa. */}
                {e.status !== 'VERIFIED' && (
                  <button onClick={() => { setStatusAcao({ empresa: e, status: 'VERIFIED' }); setMotivo(''); setMsg(null); }} disabled={!e.cnpjValido} className={btnMini}
                    title={e.cnpjValido ? undefined : 'CNPJ inválido: corrija em Editar antes de verificar.'}>Marcar verificada</button>
                )}
                {e.status !== 'SUSPENDED' && <button onClick={() => { setStatusAcao({ empresa: e, status: 'SUSPENDED' }); setMotivo(''); setMsg(null); }} className={btnMini}>Suspender</button>}
                {e.status !== 'INACTIVE' && <button onClick={() => { setStatusAcao({ empresa: e, status: 'INACTIVE' }); setMotivo(''); setMsg(null); }} className={btnMini}>Inativar</button>}
                {e.status !== 'PENDING' && <button onClick={() => { setStatusAcao({ empresa: e, status: 'PENDING' }); setMotivo(''); setMsg(null); }} className={btnMini}>Voltar a pendente</button>}
                {e.status !== 'SUSPENDED' && e.status !== 'INACTIVE' && (
                  <button onClick={() => { setConvite({ empresa: e, email: '', nome: '', papel: 'SOURCE_USER' }); setLinkGerado(null); setMsg(null); }} className={btnMini}><Send size={12} /> Gerar convite</button>
                )}
              </div>}
              {!soLeitura && !e.cnpjValido && e.status !== 'VERIFIED' && <p className="text-[11px] text-red-600 dark:text-red-400">CNPJ inválido: corrija em Editar para poder marcar como verificada.</p>}
              {!soLeitura && (e.status === 'SUSPENDED' || e.status === 'INACTIVE') && <p className="text-[11px] text-theme-secondary">Para convidar pessoas, reative a empresa (Marcar verificada ou Voltar a pendente).</p>}
            </div>
          ))}
        </div>
      )}

      {/* ---------- Convites ---------- */}
      {secao === 'convites' && (
        <div className="space-y-2">
          {convites.length === 0 && <p className="text-sm text-theme-secondary">Nenhum convite gerado.</p>}
          {convites.map(c => (
            <div key={c.id} className="bg-theme-card border border-theme rounded-xl p-3 flex items-start justify-between gap-2 flex-wrap">
              <div className="min-w-0 text-xs text-theme-primary">
                <p className="font-bold text-sm">{c.nome} <span className="font-normal text-theme-secondary">({ROTULO_PAPEL[c.papel] || c.papel})</span></p>
                <p className="text-theme-secondary break-all">{c.email} · {nomeEmpresa(c.empresaId)}</p>
                <p className="text-theme-secondary">Criado em {dataHoraBR(c.criadoEm)} · expira em {dataHoraBR(c.expiraEm)}{c.usadoEm ? ` · usado em ${dataHoraBR(c.usadoEm)}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-theme-secondary text-theme-secondary">{ROTULO_CONVITE[c.status] || c.status}</span>
                {!soLeitura && (c.status === 'PENDENTE' || c.status === 'ENVIADO') && (
                  <button disabled={ocupado} onClick={() => { if (window.confirm(`Cancelar o convite de ${c.nome}? O link deixa de funcionar.`)) executar(() => adminFontes.cancelarConvite(c.id), 'Convite cancelado.'); }} className={btnMini}><Ban size={12} /> Cancelar</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ---------- Usuários ---------- */}
      {secao === 'usuarios' && (
        <div className="space-y-2">
          {usuarios.length === 0 && <p className="text-sm text-theme-secondary">Nenhum usuário de fonte ativado ainda.</p>}
          {usuarios.map(u => (
            <div key={u.uid} className="bg-theme-card border border-theme rounded-xl p-3 flex items-start justify-between gap-2 flex-wrap">
              <div className="min-w-0 text-xs text-theme-primary">
                <p className="font-bold text-sm">{u.nome} <span className="font-normal text-theme-secondary">({ROTULO_PAPEL[u.papel] || u.papel})</span></p>
                <p className="text-theme-secondary break-all">{u.email} · {nomeEmpresa(u.empresaId)} · uid {uidCurto(u.uid)}</p>
                <p className="text-theme-secondary">
                  Termo: {u.termoVersao ? `versão ${u.termoVersao}${u.termoVersao === TERMO_FONTE_VERSAO ? ' (atual)' : ' (desatualizado)'}` : 'não aceito'}
                  {u.termoAceitoEm ? ` em ${dataHoraBR(u.termoAceitoEm)}` : ''}
                </p>
                {u.revogadoEm && <p className="text-red-600 dark:text-red-400">Acesso cancelado em {dataHoraBR(u.revogadoEm)} (definitivo)</p>}
                {!u.revogadoEm && u.suspensoEm && <p className="text-amber-700 dark:text-amber-400">Suspenso em {dataHoraBR(u.suspensoEm)}</p>}
                {(u.produtosPermitidos || u.pracasPermitidas) && (
                  <p className="text-theme-secondary">Restrito a {u.produtosPermitidos ? `${u.produtosPermitidos.length} produto(s)` : 'todos os produtos da empresa'} e {u.pracasPermitidas ? `${u.pracasPermitidas.length} praça(s)` : 'todas as praças da empresa'}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${u.ativo ? COR_STATUS.VERIFIED : u.revogadoEm || !u.suspensoEm ? COR_STATUS.INACTIVE : COR_STATUS.PENDING}`}>
                  {u.ativo ? 'Ativo' : u.revogadoEm || !u.suspensoEm ? 'Cancelado' : 'Suspenso'}
                </span>
                {!soLeitura && !u.revogadoEm && (u.ativo || u.suspensoEm) && (<>
                  {u.ativo
                    ? <button onClick={() => { setRevogar({ uid: u.uid, nome: u.nome, tipo: 'suspender' }); setMotivo(''); setMsg(null); }} className={btnMini}>Suspender</button>
                    : <button onClick={() => { setRevogar({ uid: u.uid, nome: u.nome, tipo: 'reativar' }); setMotivo(''); setMsg(null); }} className={btnMini}>Reativar</button>}
                  <button onClick={() => { setRevogar({ uid: u.uid, nome: u.nome, tipo: 'papel', papel: u.papel === 'SOURCE_MANAGER' ? 'SOURCE_USER' : 'SOURCE_MANAGER' }); setMotivo(''); setMsg(null); }} className={btnMini}>
                    Tornar {u.papel === 'SOURCE_MANAGER' ? 'Usuário' : 'Gerente'}
                  </button>
                  <button onClick={() => { setPermissoes({ uid: u.uid, nome: u.nome, empresaId: u.empresaId, produtos: u.produtosPermitidos ? [...u.produtosPermitidos] : null, pracas: u.pracasPermitidas ? [...u.pracasPermitidas] : null }); setMotivo(''); setMsg(null); }} className={btnMini}>Permissões</button>
                  <button onClick={() => { setTrocaEmail({ uid: u.uid, nome: u.nome, atual: u.email, novo: '' }); setMotivo(''); setMsg(null); }} className={btnMini}>Trocar e-mail</button>
                  <button onClick={() => { setRevogar({ uid: u.uid, nome: u.nome, tipo: 'revogar' }); setMotivo(''); setMsg(null); }} className={btnMini}><UserX size={12} /> Cancelar acesso</button>
                </>)}
              </div>
            </div>
          ))}
          {!soLeitura && usuarios.length > 0 && (
            <p className="text-[11px] text-theme-secondary">
              Suspender é temporário (Reativar devolve). Cancelar acesso é definitivo: para voltar, só com um convite novo. Produtos e praças: os da empresa (Empresas → Editar); "Permissões" restringe por pessoa. O gerente da empresa também convida, suspende e cancela usuários comuns dela. Para impedir a pessoa de entrar no app, use Painel Admin → Usuários → Desativar conta.
            </p>
          )}
        </div>
      )}

      {/* ---------- Auditoria ---------- */}
      {secao === 'auditoria' && (
        <div className="space-y-2">
          {erroAuditoria && <p role="alert" className={CLASSE_ERRO}>{erroAuditoria}</p>}
          {!dadosAuditoria && !erroAuditoria && <p className="text-sm text-theme-secondary">Carregando auditoria...</p>}
          <details className="bg-theme-card border border-theme rounded-xl p-2.5">
            <summary className="cursor-pointer text-xs font-bold text-theme-primary">Tentativas negadas ({negados.length})</summary>
            <div className="mt-2 space-y-1.5">
              {negados.length === 0 && <p className="text-xs text-theme-secondary">Nenhuma tentativa negada registrada.</p>}
              {negados.map(a => (
                <div key={a.id} className="border-t border-theme pt-1.5 text-xs text-theme-primary space-y-0.5">
                  <p><strong>{a.evento}</strong> · {dataHoraBR(a.em)} · por <span className="font-mono">{uidCurto(a.porUid)}</span>{a.empresaId ? ` · ${nomeEmpresa(a.empresaId)}` : ''}</p>
                  {a.alvo && <p className="text-theme-secondary break-all">Alvo: {a.alvo}</p>}
                  {a.motivo && <p className="text-theme-secondary">Motivo: {a.motivo}</p>}
                  {a.depois !== undefined && <p className="font-mono text-[10px] break-all text-theme-secondary">{jsonCurto(a.depois)}</p>}
                </div>
              ))}
            </div>
          </details>
          {auditoria.length === 0 && <p className="text-sm text-theme-secondary">Nenhum evento registrado.</p>}
          <div className="hidden sm:block overflow-x-auto">
            {auditoria.length > 0 && (
              <table className="w-full text-xs text-theme-primary">
                <thead>
                  <tr className="text-left text-theme-secondary border-b border-theme">
                    <th className="py-1.5 pr-2">Evento</th><th className="pr-2">Quando</th><th className="pr-2">Quem</th>
                    <th className="pr-2">Empresa</th><th className="pr-2">Alvo</th><th className="pr-2">Motivo</th><th>Antes → depois</th>
                  </tr>
                </thead>
                <tbody>
                  {auditoria.map(a => (
                    <tr key={a.id} className="border-b border-theme align-top">
                      <td className="py-1.5 pr-2 font-bold whitespace-nowrap">{a.evento}</td>
                      <td className="pr-2 whitespace-nowrap">{dataHoraBR(a.em)}</td>
                      <td className="pr-2 font-mono">{uidCurto(a.porUid)}</td>
                      <td className="pr-2">{a.empresaId ? nomeEmpresa(a.empresaId) : '—'}</td>
                      <td className="pr-2 break-all">{a.alvo || '—'}</td>
                      <td className="pr-2">{a.motivo || '—'}</td>
                      <td className="font-mono text-[10px] break-all">{a.antes !== undefined || a.depois !== undefined ? `${jsonCurto(a.antes) || '∅'} → ${jsonCurto(a.depois) || '∅'}` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="sm:hidden space-y-2">
            {auditoria.map(a => (
              <div key={a.id} className="bg-theme-card border border-theme rounded-xl p-2.5 text-xs text-theme-primary space-y-0.5">
                <p className="font-bold">{a.evento}</p>
                <p className="text-theme-secondary">{dataHoraBR(a.em)} · por {uidCurto(a.porUid)}{a.empresaId ? ` · ${nomeEmpresa(a.empresaId)}` : ''}</p>
                {a.alvo && <p className="text-theme-secondary break-all">Alvo: {a.alvo}</p>}
                {a.motivo && <p>Motivo: {a.motivo}</p>}
                {(a.antes !== undefined || a.depois !== undefined) && (
                  <p className="font-mono text-[10px] break-all">{jsonCurto(a.antes) || '∅'} → {jsonCurto(a.depois) || '∅'}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- Cotações (admin corrige; auditor só lê) ---------- */}
      {secao === 'cotacoes' && <AdminCotacoesFonte empresas={empresas} somenteLeitura={soLeitura} uidAtual={auth.currentUser?.uid} />}

      {/* ---------- Auditores (perfil só leitura) ---------- */}
      {secao === 'auditores' && !soLeitura && (
        <div className="space-y-2">
          <p className="text-[11px] text-theme-secondary">O auditor vê empresas, convites, usuários, cotações (inclusive excluídas), histórico e auditoria, sem poder alterar nada. A pessoa precisa ter conta no app.</p>
          <form className="flex flex-wrap items-end gap-2" onSubmit={async ev => {
            ev.preventDefault();
            if (!emailAuditor.trim()) return;
            const ok = await executar(() => adminFontes.adicionarAuditor(emailAuditor.trim()), `Auditor habilitado: ${emailAuditor.trim()}.`);
            if (ok) setEmailAuditor('');
          }}>
            <div className="min-w-[14rem] flex-1">
              <label className={rot} htmlFor="afv-aud-email">E-mail do auditor</label>
              <input id="afv-aud-email" type="email" className={campo} value={emailAuditor} onChange={e => setEmailAuditor(e.target.value)} />
            </div>
            <button type="submit" disabled={ocupado || !emailAuditor.trim()} className={btnPrim}>Habilitar auditor</button>
          </form>
          {(dados?.auditores ?? []).length === 0 && <p className="text-sm text-theme-secondary">Nenhum auditor habilitado.</p>}
          {(dados?.auditores ?? []).map(a => (
            <div key={a.uid} className="bg-theme-card border border-theme rounded-xl p-3 flex items-start justify-between gap-2 flex-wrap text-xs text-theme-primary">
              <div className="min-w-0">
                <p className="font-bold text-sm break-all">{a.email}</p>
                <p className="text-theme-secondary">Habilitado em {dataHoraBR(a.criadoEm)}{a.revogadoEm ? ` · revogado em ${dataHoraBR(a.revogadoEm)}` : ''}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${a.ativo ? COR_STATUS.VERIFIED : COR_STATUS.INACTIVE}`}>{a.ativo ? 'Ativo' : 'Revogado'}</span>
                {a.ativo && <button onClick={() => { setRemoverAud({ uid: a.uid, email: a.email }); setMotivo(''); setMsg(null); }} className={btnMini}><UserX size={12} /> Revogar</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {removerAud && (
        <Modal onClose={() => { setRemoverAud(null); setMsg(null); }} titulo={`Revogar auditor ${removerAud.email}`}>
          <label className={rot} htmlFor="afv-motivo-aud">Motivo (obrigatório)</label>
          <input id="afv-motivo-aud" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus maxLength={300} />
          {motivo.trim().length > 0 && !motivoOk && <p className="text-[11px] text-theme-secondary">Pelo menos 3 caracteres.</p>}
          {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
          <div className="flex gap-2">
            <button disabled={ocupado || !motivoOk} className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50"
              onClick={async () => { const ok = await executar(() => adminFontes.removerAuditor(removerAud.uid, motivo.trim()), 'Auditor revogado.'); if (ok) setRemoverAud(null); }}>
              Revogar
            </button>
            <button onClick={() => { setRemoverAud(null); setMsg(null); }} className={btnSec}>Cancelar</button>
          </div>
        </Modal>
      )}

      {/* ---------- Modal: status ---------- */}
      {statusAcao && (
        <Modal onClose={() => { setStatusAcao(null); setMsg(null); }} titulo={`${ROTULO_STATUS[statusAcao.status]}: ${statusAcao.empresa.nomeFantasia}`}>
          <p className="text-sm text-theme-secondary">
            {statusAcao.status === 'VERIFIED'
              ? 'A empresa passa a poder publicar. O selo só aparece se também tiver CNPJ válido, responsável identificado e ao menos um usuário ativo com o termo aceito.'
              : statusAcao.status === 'PENDING'
                ? 'A empresa volta para análise e não consegue publicar.'
                : 'A empresa deixa de poder publicar e perde o selo.'}
          </p>
          <label className={rot} htmlFor="afv-motivo">Motivo (obrigatório)</label>
          <input id="afv-motivo" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus maxLength={300} />
          {motivo.trim().length > 0 && !motivoOk && <p className="text-[11px] text-theme-secondary -mt-2">Pelo menos 3 caracteres.</p>}
          {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
          <div className="flex gap-2">
            <button disabled={ocupado || !motivoOk} className={btnPrim}
              onClick={async () => { const ok = await executar(() => adminFontes.alterarStatusEmpresa(statusAcao.empresa.id, statusAcao.status, motivo.trim()), 'Status alterado.'); if (ok) setStatusAcao(null); }}>
              Confirmar
            </button>
            <button onClick={() => { setStatusAcao(null); setMsg(null); }} className={btnSec}>Cancelar</button>
          </div>
        </Modal>
      )}

      {/* ---------- Modal: ação sobre usuário (suspender/reativar/papel/cancelar) ---------- */}
      {revogar && (
        <Modal onClose={() => { setRevogar(null); setMsg(null); }} titulo={
          revogar.tipo === 'revogar' ? `Cancelar o acesso de ${revogar.nome}` : revogar.tipo === 'suspender' ? `Suspender ${revogar.nome}`
            : revogar.tipo === 'reativar' ? `Reativar ${revogar.nome}` : `Tornar ${revogar.nome} ${revogar.papel === 'SOURCE_MANAGER' ? 'Gerente' : 'Usuário'}`}>
          <p className="text-sm text-theme-secondary">
            {revogar.tipo === 'revogar' && 'Definitivo: a pessoa deixa de publicar e alterar cotações e, para voltar, precisa de um convite novo. O histórico continua guardado.'}
            {revogar.tipo === 'suspender' && 'Temporário: a pessoa deixa de publicar e alterar cotações até você reativar. O histórico continua guardado.'}
            {revogar.tipo === 'reativar' && 'A pessoa volta a publicar e alterar cotações com o mesmo papel de antes.'}
            {revogar.tipo === 'papel' && (revogar.papel === 'SOURCE_MANAGER' ? 'Gerente altera e exclui as cotações de toda a empresa.' : 'Usuário altera e exclui só as cotações que ele mesmo criou.')}
          </p>
          <label className={rot} htmlFor="afv-motivo-rev">Motivo (obrigatório)</label>
          <input id="afv-motivo-rev" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus maxLength={300} />
          {motivo.trim().length > 0 && !motivoOk && <p className="text-[11px] text-theme-secondary -mt-2">Pelo menos 3 caracteres.</p>}
          {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
          <div className="flex gap-2">
            <button disabled={ocupado || !motivoOk} className={revogar.tipo === 'revogar' || revogar.tipo === 'suspender' ? 'bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50' : btnPrim}
              onClick={async () => {
                const m = motivo.trim(), r = revogar;
                const ok = r.tipo === 'revogar' ? await executar(() => adminFontes.revogarUsuario(r.uid, m), 'Acesso cancelado.')
                  : r.tipo === 'suspender' ? await executar(() => adminFontes.suspenderUsuario(r.uid, m), 'Acesso suspenso.')
                    : r.tipo === 'reativar' ? await executar(() => adminFontes.reativarUsuario(r.uid, m), 'Acesso reativado.')
                      : await executar(() => adminFontes.alterarPapel(r.uid, r.papel!, m), 'Papel alterado.');
                if (ok) setRevogar(null);
              }}>
              {revogar.tipo === 'revogar' ? 'Cancelar acesso' : revogar.tipo === 'suspender' ? 'Suspender' : revogar.tipo === 'reativar' ? 'Reativar' : 'Alterar papel'}
            </button>
            <button onClick={() => { setRevogar(null); setMsg(null); }} className={btnSec}>Voltar</button>
          </div>
        </Modal>
      )}

      {/* ---------- Modal: permissões por pessoa ---------- */}
      {permissoes && (() => {
        const emp = empresas.find(e => e.id === permissoes.empresaId);
        const prodEmp = emp?.produtosAutorizados || [], locEmp = emp?.pracasAutorizadas || [];
        const nomeProd = (id: string) => produtos.find(p => p.id === id)?.nome || id;
        const nomeLoc = (id: string) => { const l = localizacoes.find(x => x.id === id); return l ? `${l.local} — ${l.estado}` : id; };
        const Lista = ({ titulo, daEmpresa, sel, rotulo, mudar }: { titulo: string; daEmpresa: string[]; sel: string[] | null; rotulo: (id: string) => string; mudar: (v: string[] | null) => void }) => (
          <fieldset className="border border-theme rounded-xl p-2 space-y-1">
            <legend className="text-xs font-bold text-theme-secondary px-1">{titulo}</legend>
            <label className="flex items-center gap-2 text-sm text-theme-primary">
              <input type="checkbox" className="accent-[var(--primary)]" checked={sel === null} onChange={e => mudar(e.target.checked ? null : [...daEmpresa])} /> Todos os da empresa
            </label>
            {sel !== null && daEmpresa.map(id => (
              <label key={id} className="flex items-center gap-2 text-sm text-theme-primary pl-4">
                <input type="checkbox" className="accent-[var(--primary)]" checked={sel.includes(id)} onChange={() => mudar(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id])} /> {rotulo(id)}
              </label>
            ))}
            {daEmpresa.length === 0 && <p className="text-xs text-theme-secondary">A empresa não tem nenhum autorizado.</p>}
          </fieldset>
        );
        return (
          <Modal onClose={() => { setPermissoes(null); setMsg(null); }} titulo={`Permissões de ${permissoes.nome}`}>
            <p className="text-xs text-theme-secondary">Só dentro do que a empresa pode publicar. "Todos os da empresa" acompanha as mudanças no cadastro da empresa.</p>
            <Lista titulo="Produtos" daEmpresa={prodEmp} sel={permissoes.produtos} rotulo={nomeProd} mudar={v => setPermissoes({ ...permissoes, produtos: v })} />
            <Lista titulo="Praças" daEmpresa={locEmp} sel={permissoes.pracas} rotulo={nomeLoc} mudar={v => setPermissoes({ ...permissoes, pracas: v })} />
            <label className={rot} htmlFor="afv-motivo-perm">Motivo (obrigatório)</label>
            <input id="afv-motivo-perm" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} />
            {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
            <div className="flex gap-2">
              <button disabled={ocupado || !motivoOk} className={btnPrim}
                onClick={async () => { const p = permissoes; const ok = await executar(() => adminFontes.alterarPermissoesUsuario(p.uid, p.produtos, p.pracas, motivo.trim()), 'Permissões alteradas.'); if (ok) setPermissoes(null); }}>
                Salvar permissões
              </button>
              <button onClick={() => { setPermissoes(null); setMsg(null); }} className={btnSec}>Voltar</button>
            </div>
          </Modal>
        );
      })()}

      {/* ---------- Modal: trocar e-mail ---------- */}
      {trocaEmail && (
        <Modal onClose={() => { setTrocaEmail(null); setMsg(null); }} titulo={`Trocar o e-mail de ${trocaEmail.nome}`}>
          <p className="text-xs text-theme-secondary">E-mail atual: {trocaEmail.atual}. O login passa a ser o novo e-mail; a pessoa precisa confirmá-lo (link enviado pelo app) antes de voltar a publicar.</p>
          <label className={rot} htmlFor="afv-email-novo">Novo e-mail</label>
          <input id="afv-email-novo" type="email" className={campo} value={trocaEmail.novo} onChange={e => setTrocaEmail({ ...trocaEmail, novo: e.target.value })} autoFocus />
          <label className={rot} htmlFor="afv-motivo-email">Motivo (obrigatório)</label>
          <input id="afv-motivo-email" className={campo} value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} />
          {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
          <div className="flex gap-2">
            <button disabled={ocupado || !motivoOk || !trocaEmail.novo.trim()} className={btnPrim}
              onClick={async () => { const t = trocaEmail; const ok = await executar(() => adminFontes.trocarEmail(t.uid, t.novo.trim(), motivo.trim()), `E-mail trocado para ${t.novo.trim().toLowerCase()}.`); if (ok) setTrocaEmail(null); }}>
              Trocar e-mail
            </button>
            <button onClick={() => { setTrocaEmail(null); setMsg(null); }} className={btnSec}>Voltar</button>
          </div>
        </Modal>
      )}

      {/* ---------- Modal: gerar convite ---------- */}
      {convite && (
        <Modal onClose={() => { setConvite(null); setMsg(null); }} titulo={`Convite — ${convite.empresa.nomeFantasia}`}>
          <form onSubmit={gerarConvite} className="space-y-3">
            <div><label className={rot} htmlFor="afv-convite-nome">Nome da pessoa</label><input id="afv-convite-nome" className={campo} value={convite.nome} onChange={e => setConvite({ ...convite, nome: e.target.value })} autoFocus /></div>
            <div><label className={rot} htmlFor="afv-convite-email">E-mail</label><input id="afv-convite-email" type="email" className={campo} value={convite.email} onChange={e => setConvite({ ...convite, email: e.target.value })} /></div>
            <div>
              <label className={rot} htmlFor="afv-convite-papel">Papel</label>
              <select id="afv-convite-papel" className={campo} value={convite.papel} onChange={e => setConvite({ ...convite, papel: e.target.value as PapelFonte })}>
                <option value="SOURCE_USER">Usuário — altera só as cotações que criar</option>
                <option value="SOURCE_MANAGER">Gerente — altera as cotações de toda a empresa</option>
              </select>
            </div>
            {erroMsg && <p role="alert" className={CLASSE_ERRO}>{erroMsg}</p>}
            <div className="flex gap-2">
              <button type="submit" disabled={ocupado} className={btnPrim}>{ocupado ? 'Gerando...' : 'Gerar link'}</button>
              <button type="button" onClick={() => { setConvite(null); setMsg(null); }} className={btnSec}>Cancelar</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ---------- Modal: link gerado ---------- */}
      {linkGerado && (
        <Modal onClose={() => setLinkGerado(null)} titulo="Convite gerado">
          <p className="text-sm text-theme-secondary">Envie este link para <strong className="text-theme-primary">{linkGerado.email}</strong>. Ele só aparece agora — guarde ou envie antes de fechar.</p>
          <div className="rounded-xl border border-theme bg-theme-secondary p-2 text-xs font-mono break-all text-theme-primary select-all">{linkGerado.link}</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => copiar(linkGerado.link)} className={`${btnPrim} flex items-center gap-1.5`}><Copy size={14} /> {copiado ? 'Copiado!' : 'Copiar link'}</button>
            <a href={`https://wa.me/?text=${encodeURIComponent(textoWhats(linkGerado))}`} target="_blank" rel="noopener noreferrer" className={`${btnSec} flex items-center gap-1.5`}>
              <Send size={14} /> Enviar pelo WhatsApp
            </a>
          </div>
          <p className="text-[11px] text-theme-secondary">O link vale uma única vez e expira em {VALIDADE_CONVITE_DIAS} dias. Ao abrir, a pessoa cria a senha e aceita o Termo de Responsabilidade.</p>
        </Modal>
      )}
    </div>
  );
}
