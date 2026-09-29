/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Painel de Cotações Manuais — permite ao admin cadastrar produto,
// localização e preço manualmente, pra suprir a ausência de fontes
// automáticas (ex: SEAGRI-BA, que está com o sistema vazio no momento).
// Estrutura pensada pra virar uma fonte "manual" dentro do mesmo
// pipeline que já mostra Scot/Datagro/IEA-SP etc. em Cotações.

import { useEffect, useState } from 'react';
import { collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { hojeLocalISO } from '../lib/dataCotacao';
import { fimPublicacaoManual, estaPublicado, textoFimPublicacao, DIAS_PUBLICACAO } from '../../shared/validadePublicacao';
import { useAgoraPublicacao } from '../lib/usePublicacao';
import { adminCatalogo } from '../lib/fontesApi';
import { mensagemDeErro } from '../lib/mensagemErro';
import { Plus, Trash2, Edit3, X, Save } from 'lucide-react';

export interface ProdutoManual {
  id: string;
  nome: string;
  categoria: string; // "Pecuária", "Grãos", etc.
  icone: string; // emoji representando o produto
}

export interface LocalizacaoManual {
  id: string;
  pais: string;
  estado: string;
  local: string; // cidade, praça ou região — mesmo campo, o "tipo" abaixo esclarece qual é
  tipoLocal: 'cidade' | 'praca' | 'regiao';
}

export interface PrecoManual {
  id: string;
  produtoId: string;
  localizacaoId: string;
  preco: number;
  unidade: string; // "R$/@", "R$/kg", "R$/cabeça", "R$/sc 60kg" etc.
  prazoDias: number; // 0 = à vista
  tipoNegocio: 'SIF' | 'FOB' | 'nao_informado';
  dataCotacao: string; // ISO date
  observacao?: string;
  criadoEm: string;
  atualizadoEm: string;
  /** Início dos 7 dias no ar (shared/validadePublicacao.ts). */
  publicadoEm?: string;
}

const PRODUTOS_PADRAO: Omit<ProdutoManual, 'id'>[] = [
  { nome: 'Boi Gordo', categoria: 'Pecuária', icone: '🐂' },
  { nome: 'Vaca', categoria: 'Pecuária', icone: '🐄' },
  { nome: 'Novilho', categoria: 'Pecuária', icone: '🐂' },
  { nome: 'Novilha', categoria: 'Pecuária', icone: '🐮' },
  { nome: 'Bezerro', categoria: 'Pecuária', icone: '🐮' },
  { nome: 'Bezerra', categoria: 'Pecuária', icone: '🐮' },
];

// Lista curada de emoji cobrindo os produtos agropecuários mais comuns
// — inclusive pra produtos que não estão em nenhuma lista fixa do
// sistema, já que o Admin pode cadastrar qualquer nome de produto.
const ICONES_DISPONIVEIS = [
  '🐂', '🐄', '🐮', '🐷', '🐖', '🐑', '🐐', '🐔', '🐓', '🐣', '🐴', '🐇',
  '🌱', '🌾', '🌽', '🌿', '🍃', '🥔', '🥕', '🧅', '🍅', '🫘', '🫛',
  '☕', '🍫', '🍇', '🍊', '🍋', '🍌', '🍎', '🍍', '🥭', '🥥', '🍈', '🍉',
  '🥛', '🧀', '🥚', '🍯', '🧴', '🪵', '🧵', '🌻', '🎋', '🫚', '🧄',
  '📦',
];

function SeletorIcone({ valor, onEscolher }: { valor: string; onEscolher: (icone: string) => void }) {
  return (
    <div>
      <label className="text-xs font-bold text-theme-secondary block mb-1">Ícone</label>
      <div className="flex flex-wrap gap-1.5 p-2 border border-theme rounded-xl bg-theme-secondary max-h-32 overflow-y-auto">
        {ICONES_DISPONIVEIS.map(icone => (
          <button
            key={icone}
            type="button"
            onClick={() => onEscolher(icone)}
            className={`text-lg w-9 h-9 rounded-lg flex items-center justify-center ${valor === icone ? 'bg-[var(--primary)]/20 ring-2 ring-[var(--primary)]' : 'bg-theme-card'}`}
          >
            {icone}
          </button>
        ))}
      </div>
    </div>
  );
}

const UNIDADES_COMUNS = ['R$/@', 'R$/kg', 'R$/cabeça', 'R$/sc 60kg', 'R$/sc 50kg', 'R$/ton', 'R$/litro'];

function useFirestoreCollection<T extends { id: string }>(path: string): [T[], boolean] {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, path), (snap) => {
      setItems(snap.docs.map(d => ({ id: d.id, ...d.data() } as T)));
      setLoading(false);
    }, () => setLoading(false));
    return () => unsub();
  }, [path]);

  return [items, loading];
}

// ---------------------------------------------------------------------
// Aba LOCALIZAÇÃO (País > Estado > Cidade/Praça/Região)
// ---------------------------------------------------------------------
const ESTADOS_BR = [
  'Acre', 'Alagoas', 'Amapá', 'Amazonas', 'Bahia', 'Ceará', 'Distrito Federal', 'Espírito Santo',
  'Goiás', 'Maranhão', 'Mato Grosso', 'Mato Grosso do Sul', 'Minas Gerais', 'Pará', 'Paraíba',
  'Paraná', 'Pernambuco', 'Piauí', 'Rio de Janeiro', 'Rio Grande do Norte', 'Rio Grande do Sul',
  'Rondônia', 'Roraima', 'Santa Catarina', 'São Paulo', 'Sergipe', 'Tocantins',
];

function AbaLocalizacao({ localizacoes }: { localizacoes: LocalizacaoManual[] }) {
  const [editando, setEditando] = useState<LocalizacaoManual | null>(null);
  const [form, setForm] = useState({ pais: 'Brasil', estado: 'Bahia', local: '', tipoLocal: 'cidade' as LocalizacaoManual['tipoLocal'] });
  const [mostrarForm, setMostrarForm] = useState(false);

  async function salvar() {
    if (!form.local.trim()) return;
    // Pelo servidor: grava o item e a auditoria juntos (ver admin-catalogo).
    try {
      await adminCatalogo.salvarLocalizacao(editando?.id, form);
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível salvar a localização.'));
      return;
    }
    setForm({ pais: 'Brasil', estado: 'Bahia', local: '', tipoLocal: 'cidade' });
    setEditando(null);
    setMostrarForm(false);
  }

  async function excluir(id: string) {
    if (!confirm('Excluir esta localização? Preços já cadastrados pra ela vão ficar órfãos, e ela sai das praças autorizadas das Fontes Verificadas (fica registrado na auditoria).')) return;
    try {
      const r = await adminCatalogo.excluirLocalizacao(id);
      if (r.empresasAfetadas > 0) alert(`Localização excluída. Ela foi retirada das praças autorizadas de ${r.empresasAfetadas} empresa(s) fonte.`);
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível excluir a localização.'));
    }
  }

  function abrirEdicao(l: LocalizacaoManual) {
    setEditando(l);
    setForm({ pais: l.pais, estado: l.estado, local: l.local, tipoLocal: l.tipoLocal });
    setMostrarForm(true);
  }

  const TIPO_LABEL = { cidade: 'Cidade', praca: 'Praça', regiao: 'Região' };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-theme-primary">País / Estado / Cidade, Praça ou Região</h3>
        <button onClick={() => { setEditando(null); setForm({ pais: 'Brasil', estado: 'Bahia', local: '', tipoLocal: 'cidade' }); setMostrarForm(true); }} className="btn-primary text-xs px-3 py-2">
          <Plus size={14} /> Nova Localização
        </button>
      </div>

      {mostrarForm && (
        <div className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3 text-theme-primary">
          <div className="flex items-center justify-between">
            <p className="font-bold text-theme-primary">{editando ? 'Editar localização' : 'Nova localização'}</p>
            <button onClick={() => setMostrarForm(false)}><X size={16} /></button>
          </div>
          <input value={form.pais} onChange={e => setForm({ ...form, pais: e.target.value })} placeholder="País" className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
          <select value={form.estado} onChange={e => setForm({ ...form, estado: e.target.value })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
            {ESTADOS_BR.map(e => <option key={e} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{e}</option>)}
          </select>
          <div className="flex gap-2">
            <select value={form.tipoLocal} onChange={e => setForm({ ...form, tipoLocal: e.target.value as any })} className="px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
              <option value="cidade" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Cidade</option>
              <option value="praca" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Praça</option>
              <option value="regiao" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Região</option>
            </select>
            <input value={form.local} onChange={e => setForm({ ...form, local: e.target.value })} placeholder="Nome (ex: Feira de Santana, BA Oeste...)" className="flex-1 px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
          </div>
          <button onClick={salvar} className="btn-primary w-full"><Save size={14} /> Salvar</button>
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-2xl overflow-hidden text-theme-primary">
        {localizacoes.length === 0 && <p className="p-4 text-sm text-theme-secondary">Nenhuma localização cadastrada ainda.</p>}
        {localizacoes.map(l => (
          <div key={l.id} className="flex items-center justify-between p-3 border-b border-theme last:border-0 bg-theme-card text-theme-primary">
            <div>
              <p className="font-semibold text-theme-primary">{l.local} <span className="text-[10px] font-bold text-theme-primary/70 bg-[var(--primary)]/10 px-1.5 py-0.5 rounded-full ml-1">{TIPO_LABEL[l.tipoLocal]}</span></p>
              <p className="text-xs text-theme-secondary">{l.estado} — {l.pais}</p>
            </div>
            <div className="flex gap-1">
              <button onClick={() => abrirEdicao(l)} className="p-2 hover:bg-theme-secondary text-theme-secondary rounded-xl"><Edit3 size={14} /></button>
              <button onClick={() => excluir(l.id)} className="p-2 hover:bg-red-50 dark:bg-red-950/30 text-red-500 rounded-xl"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
// ---------------------------------------------------------------------
function AbaProdutos({ produtos }: { produtos: ProdutoManual[] }) {
  const [editando, setEditando] = useState<ProdutoManual | null>(null);
  const [form, setForm] = useState({ nome: '', categoria: 'Pecuária', icone: '📦' });
  const [mostrarForm, setMostrarForm] = useState(false);

  async function salvar() {
    if (!form.nome.trim()) return;
    try {
      await adminCatalogo.salvarProduto(editando?.id, { nome: form.nome.trim(), categoria: form.categoria, icone: form.icone });
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível salvar o produto.'));
      return;
    }
    setForm({ nome: '', categoria: 'Pecuária', icone: '📦' });
    setEditando(null);
    setMostrarForm(false);
  }

  async function excluir(id: string) {
    if (!confirm('Excluir este produto? Preços já cadastrados pra ele vão ficar órfãos, e ele sai dos produtos autorizados das Fontes Verificadas (fica registrado na auditoria).')) return;
    try {
      const r = await adminCatalogo.excluirProduto(id);
      if (r.empresasAfetadas > 0) alert(`Produto excluído. Ele foi retirado dos produtos autorizados de ${r.empresasAfetadas} empresa(s) fonte.`);
    } catch (err) {
      alert(mensagemDeErro(err, 'Não foi possível excluir o produto.'));
    }
  }

  function abrirEdicao(p: ProdutoManual) {
    setEditando(p);
    setForm({ nome: p.nome, categoria: p.categoria, icone: p.icone || '📦' });
    setMostrarForm(true);
  }

  async function popularPadrao() {
    for (const p of PRODUTOS_PADRAO) {
      const id = `prod_${p.nome.toLowerCase().replace(/\s+/g, '_')}`;
      try {
        await adminCatalogo.salvarProduto(id, p);
      } catch (err) {
        alert(mensagemDeErro(err, `Não foi possível cadastrar "${p.nome}".`));
        return;
      }
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="text-lg font-bold text-theme-primary">Produtos</h3>
        <div className="flex gap-2">
          {produtos.length === 0 && (
            <button onClick={popularPadrao} className="btn-outline text-xs px-3 py-2">
              Criar Boi/Vaca/Novilho/Novilha/Bezerro/Bezerra
            </button>
          )}
          <button onClick={() => { setEditando(null); setForm({ nome: '', categoria: 'Pecuária', icone: '📦' }); setMostrarForm(true); }} className="btn-primary text-xs px-3 py-2">
            <Plus size={14} /> Novo Produto
          </button>
        </div>
      </div>

      {mostrarForm && (
        <div className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3 text-theme-primary">
          <div className="flex items-center justify-between">
            <p className="font-bold text-theme-primary">{editando ? 'Editar produto' : 'Novo produto'}</p>
            <button onClick={() => setMostrarForm(false)}><X size={16} /></button>
          </div>
          <input
            value={form.nome}
            onChange={e => setForm({ ...form, nome: e.target.value })}
            placeholder="Nome do produto (ex: Garrote)"
            className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none"
          />
          <select
            value={form.categoria}
            onChange={e => setForm({ ...form, categoria: e.target.value })}
            className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary"
          >
            <option style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Pecuária</option>
            <option style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Grãos</option>
            <option style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Agricultura</option>
            <option style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Outro</option>
          </select>
          <SeletorIcone valor={form.icone} onEscolher={icone => setForm({ ...form, icone })} />
          <button onClick={salvar} className="btn-primary w-full"><Save size={14} /> Salvar</button>
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-2xl overflow-hidden text-theme-primary">
        {produtos.length === 0 && <p className="p-4 text-sm text-theme-secondary">Nenhum produto cadastrado ainda.</p>}
        {produtos.map(p => (
          <div key={p.id} className="flex items-center justify-between p-3 border-b border-theme last:border-0 bg-theme-card text-theme-primary">
            <div className="flex items-center gap-2">
              <span className="text-xl">{p.icone || '📦'}</span>
              <div>
                <p className="font-semibold text-theme-primary">{p.nome}</p>
                <p className="text-xs text-theme-secondary">{p.categoria}</p>
              </div>
            </div>
            <div className="flex gap-1">
              <button onClick={() => abrirEdicao(p)} className="p-2 hover:bg-theme-secondary text-theme-secondary rounded-xl"><Edit3 size={14} /></button>
              <button onClick={() => excluir(p.id)} className="p-2 hover:bg-red-50 dark:bg-red-950/30 text-red-500 rounded-xl"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Aba PREÇOS — a principal: produto + localização + preço + prazo + tipo
// ---------------------------------------------------------------------
function AbaPrecos({ precos, produtos, localizacoes }: { precos: PrecoManual[]; produtos: ProdutoManual[]; localizacoes: LocalizacaoManual[] }) {
  const [editando, setEditando] = useState<PrecoManual | null>(null);
  const [mostrarForm, setMostrarForm] = useState(false);
  const vazio = {
    produtoId: produtos[0]?.id || '', localizacaoId: localizacoes[0]?.id || '',
    preco: 0, unidade: 'R$/@', prazoDias: 0, tipoNegocio: 'nao_informado' as PrecoManual['tipoNegocio'],
    dataCotacao: hojeLocalISO(), observacao: '',
  };
  const [form, setForm] = useState(vazio);
  const agora = useAgoraPublicacao(precos.map(fimPublicacaoManual));

  async function salvar() {
    if (!form.produtoId || !form.localizacaoId || form.preco <= 0) {
      alert('Preencha produto, localização e um preço maior que zero.');
      return;
    }
    const agora = new Date().toISOString();
    const id = editando?.id || `preco_${Date.now()}`;
    await setDoc(doc(db, 'cotacoesManuais_precos', id), {
      ...form,
      criadoEm: editando?.criadoEm || agora,
      atualizadoEm: agora,
      // Salvar publica de novo: 7 dias no ar a partir de hoje — ou da data
      // da cotação, se ela for anterior (shared/validadePublicacao.ts).
      publicadoEm: agora,
    });
    setForm(vazio);
    setEditando(null);
    setMostrarForm(false);
  }

  async function excluir(id: string) {
    if (!confirm('Excluir este preço?')) return;
    await deleteDoc(doc(db, 'cotacoesManuais_precos', id));
  }

  function abrirEdicao(p: PrecoManual) {
    setEditando(p);
    setForm({ produtoId: p.produtoId, localizacaoId: p.localizacaoId, preco: p.preco, unidade: p.unidade, prazoDias: p.prazoDias, tipoNegocio: p.tipoNegocio, dataCotacao: p.dataCotacao, observacao: p.observacao || '' });
    setMostrarForm(true);
  }

  const nomeProduto = (id: string) => produtos.find(p => p.id === id)?.nome || '(produto excluído)';
  const nomeLocal = (id: string) => { const l = localizacoes.find(l => l.id === id); return l ? `${l.local} — ${l.estado}` : '(local excluído)'; };

  const semCadastroBase = produtos.length === 0 || localizacoes.length === 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-theme-primary">Preços Cadastrados Manualmente</h3>
        <button
          onClick={() => { if (semCadastroBase) { alert('Cadastre pelo menos um Produto e uma Localização antes de lançar um preço.'); return; } setEditando(null); setForm(vazio); setMostrarForm(true); }}
          className="btn-primary text-xs px-3 py-2"
        >
          <Plus size={14} /> Novo Preço
        </button>
      </div>
      <p className="text-[11px] text-theme-secondary">Cada preço fica {DIAS_PUBLICACAO} dias no ar (contando a data da cotação) e sai sozinho às 23:59 de Brasília do {DIAS_PUBLICACAO}º dia. Para manter no ar, edite, ponha a data de hoje e salve.</p>

      {semCadastroBase && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-3">
          <p className="text-sm text-amber-800 dark:text-amber-300">Cadastre primeiro pelo menos um <strong>Produto</strong> e uma <strong>Localização</strong> nas outras abas antes de lançar preços.</p>
        </div>
      )}

      {mostrarForm && (
        <div className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3 text-theme-primary">
          <div className="flex items-center justify-between">
            <p className="font-bold text-theme-primary">{editando ? 'Editar preço' : 'Novo preço'}</p>
            <button onClick={() => setMostrarForm(false)}><X size={16} /></button>
          </div>

          <div>
            <label className="text-xs font-bold text-theme-secondary block mb-1">Produto</label>
            <select value={form.produtoId} onChange={e => setForm({ ...form, produtoId: e.target.value })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
              {produtos.map(p => <option key={p.id} value={p.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{p.nome}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-theme-secondary block mb-1">Localização</label>
            <select value={form.localizacaoId} onChange={e => setForm({ ...form, localizacaoId: e.target.value })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
              {localizacoes.map(l => <option key={l.id} value={l.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{l.local} — {l.estado}</option>)}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Preço (R$)</label>
              <input type="number" step="0.01" value={form.preco || ''} onChange={e => setForm({ ...form, preco: Number(e.target.value) })} placeholder="0,00" className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
            </div>
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Unidade</label>
              <select value={form.unidade} onChange={e => setForm({ ...form, unidade: e.target.value })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
                {UNIDADES_COMUNS.map(u => <option key={u} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{u}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Prazo (dias)</label>
              <input type="number" value={form.prazoDias} onChange={e => setForm({ ...form, prazoDias: Number(e.target.value) })} placeholder="0 = à vista" className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
            </div>
            <div>
              <label className="text-xs font-bold text-theme-secondary block mb-1">Tipo de negócio</label>
              <select value={form.tipoNegocio} onChange={e => setForm({ ...form, tipoNegocio: e.target.value as any })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary">
                <option value="nao_informado" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Não informa</option>
                <option value="SIF" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>SIF</option>
                <option value="FOB" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>FOB</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-theme-secondary block mb-1">Data da cotação</label>
            <input type="date" value={form.dataCotacao} onChange={e => setForm({ ...form, dataCotacao: e.target.value })} className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
            {(() => {
              const fim = fimPublicacaoManual({ publicadoEm: new Date(agora).toISOString(), dataCotacao: form.dataCotacao });
              return fim && (
                <p className={`text-[11px] mt-1 ${estaPublicado(fim, agora) ? 'text-theme-secondary' : 'text-amber-700 dark:text-amber-400 font-semibold'}`}>
                  {estaPublicado(fim, agora)
                    ? `Ao salvar, fica no ar até ${textoFimPublicacao(fim)} (${DIAS_PUBLICACAO} dias contando a data da cotação).`
                    : `Com esta data o preço já nasce fora do ar (mais de ${DIAS_PUBLICACAO} dias). Use a data de hoje para publicar.`}
                </p>
              );
            })()}
          </div>

          <div>
            <label className="text-xs font-bold text-theme-secondary block mb-1">Observação (opcional)</label>
            <input value={form.observacao} onChange={e => setForm({ ...form, observacao: e.target.value })} placeholder="Ex: negociado direto com produtor X" className="w-full px-4 py-2 border border-theme rounded-xl bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
          </div>

          <button onClick={salvar} className="btn-primary w-full"><Save size={14} /> Salvar</button>
        </div>
      )}

      <div className="bg-theme-card border border-theme rounded-2xl overflow-hidden overflow-x-auto text-theme-primary">
        {precos.length === 0 && <p className="p-4 text-sm text-theme-secondary">Nenhum preço lançado ainda.</p>}
        {precos.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-theme-secondary">
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Produto</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Local</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Preço</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Prazo</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Tipo</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">Data</th>
                <th className="text-left p-3 text-xs font-bold text-theme-primary">No ar</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {precos.sort((a, b) => b.dataCotacao.localeCompare(a.dataCotacao)).map(p => (
                <tr key={p.id} className="border-b border-theme last:border-0 bg-theme-card text-theme-primary">
                  <td className="p-3 font-semibold text-theme-primary">{nomeProduto(p.produtoId)}</td>
                  <td className="p-3 text-theme-secondary">{nomeLocal(p.localizacaoId)}</td>
                  <td className="p-3 font-bold text-theme-primary">R$ {p.preco.toFixed(2)} <span className="text-[10px] font-normal text-theme-secondary">{p.unidade}</span></td>
                  <td className="p-3 text-theme-secondary">{p.prazoDias === 0 ? 'À vista' : `${p.prazoDias}d`}</td>
                  <td className="p-3 text-theme-secondary">{p.tipoNegocio === 'nao_informado' ? '—' : p.tipoNegocio}</td>
                  <td className="p-3 text-theme-secondary">{new Date(p.dataCotacao + 'T00:00:00').toLocaleDateString('pt-BR')}</td>
                  <td className="p-3 text-xs">
                    {(() => {
                      const fim = fimPublicacaoManual(p);
                      return estaPublicado(fim, agora)
                        ? <span className="text-green-700 dark:text-green-400 font-semibold">até {textoFimPublicacao(fim!)}</span>
                        : <span className="text-amber-700 dark:text-amber-400 font-semibold" title="Edite, ponha a data de hoje e salve para publicar de novo">Fora do ar</span>;
                    })()}
                  </td>
                  <td className="p-3">
                    <div className="flex gap-1">
                      <button onClick={() => abrirEdicao(p)} className="p-2 hover:bg-theme-secondary text-theme-secondary rounded-xl"><Edit3 size={14} /></button>
                      <button onClick={() => excluir(p.id)} className="p-2 hover:bg-red-50 dark:bg-red-950/30 text-red-500 rounded-xl"><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// Componente principal — abas internas
// ---------------------------------------------------------------------
export default function CotacoesManuais() {
  const [aba, setAba] = useState<'produtos' | 'localizacao' | 'precos'>('precos');
  const [produtos] = useFirestoreCollection<ProdutoManual>('cotacoesManuais_produtos');
  const [localizacoes] = useFirestoreCollection<LocalizacaoManual>('cotacoesManuais_localizacoes');
  const [precos] = useFirestoreCollection<PrecoManual>('cotacoesManuais_precos');

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-theme-primary">Cotações Manuais</h2>
        <p className="text-sm text-theme-secondary">
          Cadastre preços à mão pra suprir a falta de fonte automática num local/produto específico. Esses preços aparecem em Cotações identificados como "Cadastro manual", nunca misturados com dado de fonte automática sem identificação.
        </p>
      </div>

      <div className="flex gap-2 border-b border-theme bg-theme-card text-theme-primary overflow-x-auto scrollbar-hide [&>*]:shrink-0">
        {[
          { id: 'precos' as const, label: `Preços (${precos.length})` },
          { id: 'produtos' as const, label: `Produtos (${produtos.length})` },
          { id: 'localizacao' as const, label: `Localização (${localizacoes.length})` },
        ].map(t => (
          <button
            key={t.id}
            onClick={() => setAba(t.id)}
            className={`px-4 py-2 text-sm font-bold border-b-2 transition-colors ${aba === t.id ? 'border-[var(--primary)] text-theme-primary' : 'border-transparent text-theme-secondary'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {aba === 'precos' && <AbaPrecos precos={precos} produtos={produtos} localizacoes={localizacoes} />}
      {aba === 'produtos' && <AbaProdutos produtos={produtos} />}
      {aba === 'localizacao' && <AbaLocalizacao localizacoes={localizacoes} />}
    </div>
  );
}
