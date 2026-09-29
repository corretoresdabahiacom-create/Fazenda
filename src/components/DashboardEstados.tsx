/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Seção "Cotações por Estado": uma grade compacta com os 26 estados +
// Distrito Federal (mesma grade das moedas de câmbio logo acima na tela)
// e, abaixo dela, um painel de largura total com os produtos que têm dado
// REAL disponível no estado escolhido — clicar num produto expande o
// detalhe por praça/região/cidade.
//
// A seção inteira abre e fecha, e vem recolhida por padrão: antes os 27
// estados vinham empilhados em largura total e a tela de Cotações era uma
// rolagem sem fim antes mesmo de mostrar o produto selecionado.
//
// SOBRE AS "BANDEIRAS": o Unicode não tem emoji de bandeira estadual
// brasileira (só bandeiras de país) — usamos um selo colorido com a
// sigla do estado como substituto honesto, documentado aqui pra não
// passar a impressão de que existe uma bandeira de verdade sendo usada.

import { hojeISO } from '../lib/datas';
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Edit3, Plus, X, Save, Trash2 } from 'lucide-react';
import { collection, onSnapshot, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useFirebase } from '../contexts/FirebaseContext';
import { isAdminEmail } from '../../shared/adminEmails';
import { fimPublicacaoManual, estaPublicado, textoFimPublicacao, DIAS_PUBLICACAO } from '../../shared/validadePublicacao';
import { useAgoraPublicacao } from '../lib/usePublicacao';
import '../styles/bandeirasEstados.css';
import { formatarDataBR } from '../lib/dataCotacao';
import { avisoDeDatas } from '../lib/avisoDatas';
import { precoComUnidade } from '../lib/formatoPreco';

const ESTADOS_UF: { nome: string; uf: string; cor: string }[] = [
  { nome: 'Acre', uf: 'AC', cor: '#1a936f' },
  { nome: 'Alagoas', uf: 'AL', cor: '#0f8b8d' },
  { nome: 'Amapá', uf: 'AP', cor: '#114b5f' },
  { nome: 'Amazonas', uf: 'AM', cor: '#088714' },
  { nome: 'Bahia', uf: 'BA', cor: '#c1121f' },
  { nome: 'Ceará', uf: 'CE', cor: '#e09f3e' },
  { nome: 'Distrito Federal', uf: 'DF', cor: '#3a5a40' },
  { nome: 'Espírito Santo', uf: 'ES', cor: '#0077b6' },
  { nome: 'Goiás', uf: 'GO', cor: '#588157' },
  { nome: 'Maranhão', uf: 'MA', cor: '#003049' },
  { nome: 'Mato Grosso', uf: 'MT', cor: '#606c38' },
  { nome: 'Mato Grosso do Sul', uf: 'MS', cor: '#283618' },
  { nome: 'Minas Gerais', uf: 'MG', cor: '#6a994e' },
  { nome: 'Pará', uf: 'PA', cor: '#1b4332' },
  { nome: 'Paraíba', uf: 'PB', cor: '#d62828' },
  { nome: 'Paraná', uf: 'PR', cor: '#0d3b66' },
  { nome: 'Pernambuco', uf: 'PE', cor: '#9d0208' },
  { nome: 'Piauí', uf: 'PI', cor: '#5f0f40' },
  { nome: 'Rio de Janeiro', uf: 'RJ', cor: '#1d3557' },
  { nome: 'Rio Grande do Norte', uf: 'RN', cor: '#2a9d8f' },
  { nome: 'Rio Grande do Sul', uf: 'RS', cor: '#3d5a80' },
  { nome: 'Rondônia', uf: 'RO', cor: '#606c38' },
  { nome: 'Roraima', uf: 'RR', cor: '#2b9348' },
  { nome: 'Santa Catarina', uf: 'SC', cor: '#023e8a' },
  { nome: 'São Paulo', uf: 'SP', cor: '#8d0801' },
  { nome: 'Sergipe', uf: 'SE', cor: '#087f5b' },
  { nome: 'Tocantins', uf: 'TO', cor: '#7f4f24' },
];

// Bandeira real do estado, em CSS puro (ver src/styles/bandeirasEstados.css
// pra saber quais são fiéis à fonte MIT original e quais são
// aproximação simplificada). Tamanho de ícone via escala do desenho
// original de 300x200.
const TAMANHO_ICONE = 28;
const ESCALA = TAMANHO_ICONE / 300;

// BUG REAL CORRIGIDO: o formulário do Admin gerava o identificador do
// produto a partir do nome digitado (ex: "Boi Gordo" -> "prod_boi_gordo"),
// mas o sistema usa identificadores canônicos ("boi_gordo"). Como os
// dois nunca batiam, o preço salvo ficava "órfão": aparecia na lista de
// edição do Admin, mas NUNCA entrava na tabela do produto que o usuário
// vê. Este mapa liga o nome digitado ao identificador que o resto do
// app já usa, para o preço manual cair na mesma tabela dos automáticos.
const NOME_PARA_ID_CANONICO: Record<string, string> = {
  'boi gordo': 'boi_gordo', 'boi': 'boi_gordo',
  'vaca': 'vaca', 'vaca gorda': 'vaca',
  'novilho': 'novilho', 'garrote': 'novilho',
  'novilha': 'novilha',
  'bezerro': 'bezerro', 'bezerra': 'bezerra',
  'soja': 'soja', 'milho': 'milho', 'sorgo': 'sorgo',
  'algodao': 'algodao', 'algodão': 'algodao',
  'cafe': 'cafe', 'café': 'cafe',
  'arroz': 'arroz', 'feijao': 'feijao', 'feijão': 'feijao',
  'trigo': 'trigo', 'acucar': 'acucar', 'açúcar': 'acucar',
  'suino': 'suinos', 'suíno': 'suinos', 'suinos': 'suinos', 'suínos': 'suinos',
  'frango': 'frango', 'leite': 'leite', 'ovos': 'ovos', 'laranja': 'laranja',
};

function idCanonicoDoProduto(nome: string): string {
  const limpo = nome.trim().toLowerCase();
  const canonico = NOME_PARA_ID_CANONICO[limpo];
  if (canonico) return canonico;
  // Produto fora da lista conhecida (o Admin pode cadastrar qualquer
  // coisa): cria um id próprio, sem colidir com os canônicos.
  return `prod_${limpo.replace(/[^a-z0-9]+/g, '_')}`;
}

const ICONES_DISPONIVEIS = [
  '🐂', '🐄', '🐮', '🐷', '🐑', '🐐', '🐔', '🌱', '🌾', '🌽', '🌿',
  '☕', '🍇', '🍊', '🥛', '🧀', '🥚', '🍯', '📦',
];

// Formulário de administração, embutido direto no card do estado — só
// aparece pra quem é Admin. Cria/edita/exclui produto + preço +
// localização (praça/cidade) do estado deste card, tudo de uma vez,
// nas mesmas coleções que o Painel Admin usa (mesmo dado, dois
// lugares de acesso).
interface FormularioAdminEstado {
  precoId: string | null; // null = novo lançamento
  produtoNome: string;
  icone: string;
  praca: string;
  preco: string;
  unidade: string;
  prazoDias: number;
  tipoNegocio: 'SIF' | 'FOB' | 'nao_informado';
  // Dia em que o preço foi pesquisado (AAAA-MM-DD). Antes não havia campo
  // e gravava o dia em que se clicou em Salvar — um preço pesquisado na
  // semana passada entrava na tabela como se fosse de hoje.
  dataCotacao: string;
}

function vazio(): FormularioAdminEstado {
  return { precoId: null, produtoNome: '', icone: '📦', praca: '', preco: '', unidade: 'R$/@', prazoDias: 0, tipoNegocio: 'nao_informado', dataCotacao: hojeISO() };
}

function PainelAdminDoEstado({ estadoNome, itensManuais, abrirComProduto, onFechar }: {
  estadoNome: string;
  itensManuais: { precoId: string; produtoId: string; produtoNome: string; icone: string; localizacaoId: string; praca: string; preco: number; unidade: string; prazoDias: number; tipoNegocio: string; dataCotacao?: string | null; fimPublicacao: number | null; noAr: boolean }[];
  abrirComProduto?: any;
  onFechar: () => void;
}) {
  const [form, setForm] = useState<FormularioAdminEstado>(vazio());
  const [mostrarForm, setMostrarForm] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Se veio um produto específico pra editar/preencher (clicou no
  // lápis do produto na lista, não no botão geral "Admin"), já abre o
  // formulário certo, pré-preenchido.
  useEffect(() => {
    if (!abrirComProduto) return;
    if (abrirComProduto.precoId) {
      // Editando um lançamento manual já existente
      setForm({
        precoId: abrirComProduto.precoId, produtoNome: abrirComProduto.produtoNome, icone: abrirComProduto.icone,
        praca: abrirComProduto.praca, preco: String(abrirComProduto.preco), unidade: abrirComProduto.unidade,
        prazoDias: abrirComProduto.prazoDias, tipoNegocio: abrirComProduto.tipoNegocio,
        dataCotacao: abrirComProduto.dataCotacao || '',
      });
    } else if (abrirComProduto.produtoNomeSugerido) {
      // Produto automático sem cadastro manual ainda — só sugere o nome
      setForm({ ...vazio(), produtoNome: abrirComProduto.produtoNomeSugerido });
    }
    setMostrarForm(true);
  }, [abrirComProduto]);

  async function salvar() {
    if (!form.produtoNome.trim() || !form.praca.trim() || !form.preco || !form.dataCotacao) {
      alert('Preencha produto, praça/cidade, preço e data da cotação.');
      return;
    }
    if (form.dataCotacao > hojeISO()) {
      alert('A data da cotação não pode ser no futuro.');
      return;
    }
    setSalvando(true);
    try {
      const produtoId = idCanonicoDoProduto(form.produtoNome);
      await setDoc(doc(db, 'cotacoesManuais_produtos', produtoId), {
        nome: form.produtoNome.trim(),
        categoria: 'Pecuária',
        icone: form.icone,
      }, { merge: true });

      const localizacaoId = `loc_${estadoNome.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${form.praca.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      await setDoc(doc(db, 'cotacoesManuais_localizacoes', localizacaoId), {
        pais: 'Brasil', estado: estadoNome, local: form.praca.trim(), tipoLocal: 'cidade',
      }, { merge: true });

      const precoId = form.precoId || `preco_${Date.now()}`;
      const agora = new Date().toISOString();
      const dadosPreco: any = {
        produtoId, localizacaoId,
        preco: Number(form.preco), unidade: form.unidade, prazoDias: form.prazoDias, tipoNegocio: form.tipoNegocio,
        dataCotacao: form.dataCotacao, atualizadoEm: agora,
        // Salvar publica de novo: 7 dias no ar (shared/validadePublicacao.ts).
        publicadoEm: agora,
      };
      // Bug real corrigido: "criadoEm: undefined" (ao editar) faz o
      // Firestore rejeitar o setDoc inteiro — ele nunca aceita
      // "undefined" como valor de campo. Em vez de mandar o campo com
      // undefined, só inclui "criadoEm" quando for realmente um
      // lançamento novo.
      if (!form.precoId) dadosPreco.criadoEm = agora;
      await setDoc(doc(db, 'cotacoesManuais_precos', precoId), dadosPreco, { merge: true });

      setForm(vazio());
      setMostrarForm(false);
    } catch (erro: any) {
      console.error('Falha ao salvar cotação manual do estado:', erro);
      // Mostra a mensagem real do Firestore (ex: permissão negada) em
      // vez de um "tente de novo" genérico que não ajuda a diagnosticar.
      alert('Não foi possível salvar: ' + (erro?.message || String(erro)));
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(precoId: string) {
    if (!confirm('Excluir esse preço?')) return;
    await deleteDoc(doc(db, 'cotacoesManuais_precos', precoId));
  }

  function abrirEdicao(item: typeof itensManuais[number]) {
    setForm({
      precoId: item.precoId, produtoNome: item.produtoNome, icone: item.icone, praca: item.praca,
      preco: String(item.preco), unidade: item.unidade, prazoDias: item.prazoDias,
      tipoNegocio: item.tipoNegocio as FormularioAdminEstado['tipoNegocio'],
      // Lançamento antigo sem data: fica vazio e o admin precisa informar.
      dataCotacao: item.dataCotacao || '',
    });
    setMostrarForm(true);
  }

  return (
    <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold text-amber-800 dark:text-amber-300">🔧 Edição (só Admin) — {estadoNome}</p>
        <button onClick={onFechar} className="text-amber-700 dark:text-amber-400"><X size={14} /></button>
      </div>


      {itensManuais.length > 0 && (
        <div className="space-y-1">
          {itensManuais.map(item => (
            <div key={item.precoId} className="flex items-center justify-between bg-theme-card rounded-lg p-2 text-xs">
              {/* Mesma correção da tabela: formato brasileiro e sem repetir
                  a moeda que já vem na unidade. */}
              {(() => {
                const { preco, unidade } = precoComUnidade(item.preco, item.unidade, 'BRL');
                return <span>{item.icone} {item.produtoNome} — {item.praca}: <strong>{preco}</strong> {unidade} ({item.prazoDias === 0 ? 'à vista' : `${item.prazoDias}d`}{item.tipoNegocio !== 'nao_informado' ? `, ${item.tipoNegocio}` : ''}) · {formatarDataBR(item.dataCotacao) || 'sem data'}
                  {' · '}{item.noAr && item.fimPublicacao
                    ? <span className="text-green-700 dark:text-green-400">no ar até {textoFimPublicacao(item.fimPublicacao)}</span>
                    : <span className="text-amber-700 dark:text-amber-400 font-semibold">fora do ar — edite com a data de hoje para publicar</span>}</span>;
              })()}
              <div className="flex gap-1 shrink-0 ml-2">
                <button onClick={() => abrirEdicao(item)} className="p-1 hover:bg-theme-secondary rounded"><Edit3 size={12} /></button>
                <button onClick={() => excluir(item.precoId)} className="p-1 hover:bg-red-100 dark:hover:bg-red-950/40 text-red-500 rounded"><Trash2 size={12} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {!mostrarForm ? (
        <button onClick={() => { setForm(vazio()); setMostrarForm(true); }} className="btn-primary text-xs px-3 py-1.5 w-full">
          <Plus size={12} /> Adicionar produto/preço nesse estado
        </button>
      ) : (
        <div className="bg-theme-card rounded-xl p-3 space-y-2">
          <input value={form.produtoNome} onChange={e => setForm({ ...form, produtoNome: e.target.value })} placeholder="Nome do produto (ex: Boi Gordo)" className="w-full px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
          <div className="flex flex-wrap gap-1">
            {ICONES_DISPONIVEIS.map(ic => (
              <button key={ic} type="button" onClick={() => setForm({ ...form, icone: ic })} className={`w-7 h-7 rounded flex items-center justify-center text-sm ${form.icone === ic ? 'bg-[var(--primary)]/20 ring-1 ring-[var(--primary)]' : 'bg-theme-secondary'}`}>{ic}</button>
            ))}
          </div>
          <input value={form.praca} onChange={e => setForm({ ...form, praca: e.target.value })} placeholder={`Praça/Cidade em ${estadoNome} (ex: Feira de Santana)`} className="w-full px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
          <div className="grid grid-cols-2 gap-2">
            <input type="number" step="0.01" value={form.preco} onChange={e => setForm({ ...form, preco: e.target.value })} placeholder="Preço (R$)" className="px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
            <select value={form.unidade} onChange={e => setForm({ ...form, unidade: e.target.value })} className="px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary">
              {['R$/@', 'R$/kg', 'R$/cabeça', 'R$/sc 60kg', 'R$/sc 50kg', 'R$/ton', 'R$/litro'].map(u => (
                <option key={u} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{u}</option>
              ))}
            </select>
          </div>
          <label className="block text-[10px] font-semibold text-theme-secondary">
            Data da cotação (dia em que o preço foi pesquisado)
            <input
              type="date"
              value={form.dataCotacao}
              max={hojeISO()}
              onChange={e => setForm({ ...form, dataCotacao: e.target.value })}
              className="mt-0.5 w-full px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary"
            />
          </label>
          {(() => {
            const fim = fimPublicacaoManual({ publicadoEm: new Date().toISOString(), dataCotacao: form.dataCotacao });
            if (!fim) return null;
            const noAr = estaPublicado(fim, Date.now());
            return (
              <p className={`text-[10px] ${noAr ? 'text-theme-secondary' : 'text-amber-700 dark:text-amber-400 font-semibold'}`}>
                {noAr
                  ? `Ao salvar, fica no ar até ${textoFimPublicacao(fim)} (${DIAS_PUBLICACAO} dias contando a data da cotação).`
                  : `Com esta data o preço já nasce fora do ar (mais de ${DIAS_PUBLICACAO} dias). Use a data de hoje para publicar.`}
              </p>
            );
          })()}
          <div className="grid grid-cols-2 gap-2">
            <input type="number" value={form.prazoDias} onChange={e => setForm({ ...form, prazoDias: Number(e.target.value) })} placeholder="Prazo (dias, 0=à vista)" className="px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary placeholder:text-theme-secondary" />
            <select value={form.tipoNegocio} onChange={e => setForm({ ...form, tipoNegocio: e.target.value as any })} className="px-3 py-1.5 text-xs border border-theme rounded-lg bg-theme-card text-theme-primary">
              <option value="nao_informado" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Não informa</option>
              <option value="SIF" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>SIF</option>
              <option value="FOB" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>FOB</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setMostrarForm(false)} className="flex-1 py-1.5 text-xs rounded-lg border border-theme text-theme-secondary">Cancelar</button>
            <button onClick={salvar} disabled={salvando} className="btn-primary flex-1 text-xs py-1.5"><Save size={12} /> {salvando ? 'Salvando...' : 'Salvar'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SeloEstado({ uf }: { uf: string; cor?: string }) {
  return (
    <span
      className="flag-icon-container shrink-0"
      style={{ width: TAMANHO_ICONE, height: TAMANHO_ICONE * (200 / 300) }}
    >
      <span
        className={`flag-icon-inner flag flag-${uf.toLowerCase()}`}
        style={{ transform: `scale(${ESCALA})` }}
      />
    </span>
  );
}

interface ProdutoEncontrado { id: string; label: string; icone: string }

// Detalhe de um produto — busca o preço real por praça/região/cidade
// daquele estado, usando o mesmo endpoint unificado já testado em
// Cotações.
function DetalheProduto({ produtoId, produtoLabel, estado, itensManuaisDoProduto }: {
  produtoId: string; produtoLabel: string; estado: string;
  itensManuaisDoProduto?: { praca: string; preco: number; unidade: string; dataCotacao?: string | null; criadoEm?: string | null; atualizadoEm?: string | null }[];
}) {
  const [quotes, setQuotes] = useState<any[]>([]);
  const [quotesNacionais, setQuotesNacionais] = useState<any[]>([]);
  // ITEM 8 da auditoria externa: esta tabela é exatamente onde fontes
  // diferentes aparecem lado a lado — e era onde menos dava pra saber
  // que elas podiam ser de dias diferentes (o Cepea publica 18/09
  // enquanto o IMEA já está em 21/09).
  //
  // O resumo NÃO vem mais pronto de /api/quotes: ele é calculado aqui,
  // por avisoDeDatas(), sobre as linhas que estão na tela. A API só
  // enxerga as fontes automáticas, e a tabela também mostra os preços
  // lançados à mão pelo admin — o aviso da API subestimava a defasagem
  // e apontava a fonte errada como a mais antiga.
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/quotes?product=${produtoId}&state=${encodeURIComponent(estado)}`)
      .then(res => res.json())
      .then(json => {
        // RISCO DE ATRIBUIÇÃO CORRIGIDO: antes usávamos "json.quotes",
        // que junta o preço REGIONAL do estado com referências
        // NACIONAIS (Cepea/Esalq, futuro B3) e INTERNACIONAIS (Boi no
        // Mundo). Na tabela da Bahia apareciam linhas como
        // "11/09/2026 — Cepea/Esalq" e "China — Scot" na coluna
        // "Praça/Cidade/Região", como se fossem preços baianos. Agora
        // separamos: o que é do estado fica em cima, e o que é
        // referência nacional/internacional vem depois, rotulado.
        setQuotes(json.quotesRegionais || []);
        setQuotesNacionais(json.quotesNacionais || []);
      })
      .catch(() => { setQuotes([]); setQuotesNacionais([]); })
      .finally(() => setLoading(false));
  }, [produtoId, estado]);

  // Preços lançados pelo Admin entram na MESMA tabela do produto,
  // sempre no topo, identificados como "Adicionado manualmente" ou
  // "Editado" — junto com
  // os preços automáticos, não separado em outro lugar.
  const linhasManuais = (itensManuaisDoProduto || []).map(item => {
    // Distingue lançamento novo de edição: "criadoEm" só é gravado na
    // criação; se "atualizadoEm" for posterior, o preço foi editado
    // depois. Assim a fonte diz exatamente o que aconteceu.
    const foiEditado = !!item.criadoEm && !!item.atualizadoEm && item.atualizadoEm > item.criadoEm;
    return {
      marketPlace: item.praca, price: item.preco, unit: item.unidade,
      currency: 'BRL',
      date: item.dataCotacao || null,
      source: foiEditado ? 'Editado' : 'Adicionado manualmente',
      __manual: true,
    };
  });
  // Nacionais/internacionais entram DEPOIS das regionais e com o
  // escopo explícito na coluna de local, pra ninguém ler um indicador
  // nacional como se fosse o preço da praça daquele estado.
  const linhasNacionais = quotesNacionais.map(q => ({
    ...q,
    __escopoAmplo: true,
  }));
  const todasLinhas = [...linhasManuais, ...quotes, ...linhasNacionais];
  const avisoDatas = avisoDeDatas(todasLinhas);

  if (loading) return <p className="text-xs text-theme-secondary p-3">Buscando preço real...</p>;
  if (todasLinhas.length === 0) {
    return (
      <div className="p-3 space-y-1">
        <p className="text-xs text-theme-secondary italic">
          Nenhuma fonte publica preço de {produtoLabel} em {estado}.
        </p>
        <p className="text-[10px] text-theme-secondary">
          O produto aparece na lista porque alguma fonte o cobre em outros estados — mas
          nenhuma delas pesquisa preço aqui. Preferimos dizer isso a mostrar o preço de
          outro estado como se fosse daqui.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* O aviso é recalculado sobre as linhas QUE ESTÃO NA TELA, não
          sobre o resumo que vem de /api/quotes.
          A API só conhece as fontes automáticas; a tabela também mostra
          os preços lançados à mão pelo admin. Em 22/09/2026, com
          Alagoinhas cadastrada em 14/09 e a B3 em 22/09, a tela dizia
          "4 dias de diferença" (B3 contra Datagro) quando o intervalo
          exibido era de 8 dias — e apontava a fonte errada como a mais
          antiga. Aviso que subestima a defasagem é pior que aviso
          nenhum: dá por conferido justo o que pedia atenção. */}
      {avisoDatas && (
        <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-2">
          <strong>Atenção à data:</strong> {avisoDatas}
        </p>
      )}
      {/* overflow-x-auto, não overflow-hidden: a tabela tem quatro
          colunas e "Praça/Cidade/Região" é uma palavra só, que não
          quebra. Num celular de 390px o conteúdo passa da largura, e com
          overflow-hidden ele era CORTADO sem barra de rolagem — a coluna
          Fonte simplesmente sumia pela borda. */}
      <div className="bg-theme-secondary rounded-xl overflow-x-auto">
      <table className="w-full text-xs min-w-[460px]">
        <thead>
          <tr className="border-b border-theme">
            <th className="text-left p-2 font-bold text-theme-secondary">Praça/Cidade/Região</th>
            <th className="text-left p-2 font-bold text-theme-secondary">Preço</th>
            {/* Item 5: sem esta coluna, preços de dias diferentes
                apareciam empilhados como se fossem todos de hoje. */}
            <th className="text-left p-2 font-bold text-theme-secondary">Data</th>
            <th className="text-left p-2 font-bold text-theme-secondary">Fonte</th>
          </tr>
        </thead>
        <tbody>
          {todasLinhas.map((q, i) => (
            <tr key={i} className={`border-b border-theme last:border-0 ${(q as any).__manual ? 'bg-[var(--primary)]/5' : ''}`}>
              <td className="p-2 text-theme-primary font-semibold">
                {(q as any).__escopoAmplo ? (
                  <span className="text-theme-secondary font-normal italic">
                    {/* Sete vencimentos do futuro B3 apareciam como
                        "Referência nacional", com preços diferentes e
                        nada dizendo que são contratos futuros e não
                        preço de hoje. */}
                    {q.priceType === 'futuro'
                      ? 'Futuro B3'
                      : `Referência ${q.sourceKind === 'internacional' ? 'internacional' : 'nacional'}`}
                    {/* referenceLabel = mês do contrato futuro
                        ("Setembro/2026"). Antes vinha em marketPlace
                        (item 6); sem exibi-lo aqui, os vencimentos
                        viravam várias linhas idênticas com preços
                        diferentes e nada pra distinguir. */}
                    {q.marketPlace || q.municipality || (q as any).referenceLabel
                      ? ` (${q.marketPlace || q.municipality || (q as any).referenceLabel})`
                      : ''}
                  </span>
                ) : (q.marketPlace || q.municipality || q.region || estado)}
              </td>
              {/* O "R$" era fixo no código e o número saía com ponto
                  decimal: as cotações em dólar do comparativo
                  internacional apareciam como "R$ 67.93 US$/@", como se
                  o boi tivesse desabado pra R$ 68 a arroba. */}
              {(() => {
                const { preco, unidade } = precoComUnidade(q.price, q.unit, (q as any).currency);
                return (
                  <td className="p-2 text-theme-primary font-bold whitespace-nowrap">
                    {preco ?? <span className="font-normal text-theme-secondary italic">sem preço</span>}
                    {preco && unidade ? <span className="font-normal text-theme-secondary"> {unidade}</span> : null}
                  </td>
                );
              })()}
              <td className="p-2 text-theme-secondary whitespace-nowrap">
                {formatarDataBR((q as any).date) || <span className="italic">não informada</span>}
              </td>
              <td className="p-2 text-theme-secondary">{q.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}

// Painel do estado escolhido, de largura total, logo abaixo da grade de
// azulejos. Só existe um por vez — a busca da lista de produtos acontece
// na montagem, então nunca são 27 buscas de uma vez.
interface PainelEstadoProps {
  estado: { nome: string; uf: string; cor: string };
  // Fechar o painel. Ele só existe enquanto um estado está escolhido,
  // então não há prop "aberto": renderizou, está aberto.
  onFechar: () => void;
  // As três coleções de cotação manual chegam prontas da seção. Elas são
  // GLOBAIS (não têm recorte por estado), então assinar uma vez lá em
  // cima vale para os 27 — antes cada card reassinava as três coleções
  // inteiras toda vez que era aberto, e trocar de estado três vezes
  // custava nove releituras completas.
  locaisBrutos: any[];
  produtosBrutos: any[];
  precosBrutos: any[];
}

function PainelEstado({ estado, onFechar, locaisBrutos, produtosBrutos, precosBrutos }: PainelEstadoProps) {
  // BUG REAL CORRIGIDO: antes usava "userRole === 'admin'", mas TODO
  // usuário recebe role 'admin' no próprio cadastro (é o dono da
  // própria fazenda) — então o botão de Admin aparecia pra todo mundo,
  // e quem clicasse levava "Missing or insufficient permissions",
  // porque as regras do Firestore usam outro critério. Agora usa
  // exatamente o MESMO critério das regras: o e-mail de administrador
  // do sistema. Se essa lista mudar, tem que mudar nos dois lugares
  // (aqui e em firestore.rules → isBootstrapAdminEmail).
  const { user } = useFirebase();
  const isAdmin = isAdminEmail(user?.email, user?.emailVerified);
  const [produtos, setProdutos] = useState<ProdutoEncontrado[] | null>(null);
  const [loading, setLoading] = useState(false);
  // Falha de rede é diferente de "não tem produto". Sem separar as duas,
  // um 500 ou um celular sem sinal virava a mensagem "Isso é limitação
  // das fontes, não do aplicativo" — uma afirmação falsa, justamente na
  // tela em que a credibilidade da fonte é o assunto.
  const [falhou, setFalhou] = useState(false);
  // Quais fontes o servidor consultou para o estado e quais não
  // responderam. Fonte fora do ar ≠ fonte que não cobre o estado.
  const [fontesConsultadas, setFontesConsultadas] = useState<string[] | null>(null);
  const [fontesComFalha, setFontesComFalha] = useState<string[]>([]);
  const [fontesSemDadoAtual, setFontesSemDadoAtual] = useState<string[]>([]);
  const [produtoAberto, setProdutoAberto] = useState<string | null>(null);
  const [precosManuaisEstado, setPrecosManuaisEstado] = useState<ProdutoEncontrado[]>([]);
  const [itensManuaisDetalhados, setItensManuaisDetalhados] = useState<any[]>([]);
  const [mostrarAdmin, setMostrarAdmin] = useState(false);
  const [produtoParaEditar, setProdutoParaEditar] = useState<any>(null);
  // Preço manual fica 7 dias no ar; o relógio re-renderiza no vencimento.
  const agora = useAgoraPublicacao(precosBrutos.map(fimPublicacaoManual));

  // Combina as três fontes sempre que qualquer uma mudar.
  useEffect(() => {
    const locaisDoEstado = new Map<string, any>(
      locaisBrutos.filter(l => l.estado === estado.nome).map(l => [l.id as string, l])
    );
    const produtosPorId = new Map<string, any>(produtosBrutos.map(p => [p.id as string, p]));

    const encontrados = new Map<string, ProdutoEncontrado>();
    const detalhados: any[] = [];

    for (const p of precosBrutos) {
      const local = locaisDoEstado.get(p.localizacaoId);
      if (!local) continue;
      const produto = produtosPorId.get(p.produtoId);
      if (!produto) continue;
      const fimPublicacao = fimPublicacaoManual(p);
      const noAr = estaPublicado(fimPublicacao, agora);

      // Normaliza o identificador na leitura, a partir do nome do
      // produto — faz os preços salvos com o id antigo
      // ("prod_boi_gordo") continuarem aparecendo.
      const idNormalizado = idCanonicoDoProduto(produto.nome);
      // Fora do ar (passou o 7º dia): some da lista pública; o admin
      // continua vendo no painel de edição, marcado "fora do ar".
      if (noAr) encontrados.set(idNormalizado, { id: `manual_${idNormalizado}`, label: produto.nome, icone: produto.icone || '📦' });
      detalhados.push({
        precoId: p.id, produtoId: idNormalizado, produtoNome: produto.nome, icone: produto.icone || '📦',
        localizacaoId: p.localizacaoId, praca: local.local, preco: p.preco, unidade: p.unidade,
        prazoDias: p.prazoDias, tipoNegocio: p.tipoNegocio,
        criadoEm: p.criadoEm || null, atualizadoEm: p.atualizadoEm || null,
        // Sem isso a linha do preço manual aparecia com "não informada"
        // na coluna Data, mesmo tendo a data que o admin digitou.
        dataCotacao: p.dataCotacao || null,
        fimPublicacao, noAr,
      });
    }

    setPrecosManuaisEstado(Array.from(encontrados.values()));
    setItensManuaisDetalhados(detalhados);
  }, [locaisBrutos, produtosBrutos, precosBrutos, estado.nome, agora]);

  // Busca os produtos do estado escolhido. Só um painel existe por vez,
  // então nunca são 27 buscas de uma vez.
  //
  // `falhou` entra na guarda pra não repetir a busca em laço depois de um
  // erro — quem decide tentar de novo é o usuário, pelo botão.
  useEffect(() => {
    if (produtos !== null || falhou) return;
    let cancelado = false;
    setLoading(true);
    fetch(`/api/products-by-state?estado=${encodeURIComponent(estado.nome)}`)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(json => {
        if (cancelado) return;
        // Resposta 200 sem a lista é resposta quebrada, não estado sem
        // produto: tratar como vazio mentiria sobre a cobertura da fonte.
        if (!Array.isArray(json?.produtos)) throw new Error('resposta sem lista de produtos');
        setFontesConsultadas(Array.isArray(json.fontesConsultadas) ? json.fontesConsultadas : null);
        setFontesComFalha(Array.isArray(json.fontesComFalha) ? json.fontesComFalha : []);
        setFontesSemDadoAtual(Array.isArray(json.fontesSemDadoAtual) ? json.fontesSemDadoAtual : []);
        setProdutos(json.produtos);
      })
      .catch(() => { if (!cancelado) setFalhou(true); })
      .finally(() => { if (!cancelado) setLoading(false); });
    // A resposta pode chegar depois de o usuário fechar o painel; sem o
    // cancelamento o setState cairia num componente já desmontado.
    return () => { cancelado = true; };
  }, [produtos, falhou, estado.nome]);

  function tentarDeNovo() {
    setFalhou(false);
    setFontesConsultadas(null);
    setFontesComFalha([]);
    setFontesSemDadoAtual([]);
    setProdutos(null);
  }

  // Um produto pode ter fonte automática E lançamento manual do Admin
  // ao mesmo tempo — nesse caso aparece só UMA vez na lista (a versão
  // automática, se existir), já que o detalhe (DetalheProduto) já junta
  // as duas fontes na mesma tabela de qualquer forma.
  const idsAutomaticos = new Set((produtos || []).map(p => p.id));
  const manuaisSemDuplicar = precosManuaisEstado.filter(p => !idsAutomaticos.has(p.id.replace('manual_', '')));
  const todosProdutos = [...(produtos || []), ...manuaisSemDuplicar];

  return (
    // Painel de largura total, logo abaixo da grade de azulejos — nunca
    // dentro dela.
    //
    // A primeira versão punha o estado aberto na própria grade com
    // col-span-full. Não funciona: col-span-full é grid-column: 1 / -1,
    // uma posição de coluna DEFINIDA, e pelo algoritmo de posicionamento
    // automático o item é empurrado pra linha seguinte. Quem clicasse no
    // último estado de uma linha via o azulejo sumir debaixo do cursor,
    // um buraco ficar na linha e o conteúdo aparecer mais abaixo. Como a
    // tabela de preços também forçava a largura mínima das colunas da
    // grade, no celular os azulejos da direita eram cortados pela borda.
    <div className="rounded-xl border border-theme bg-theme-card shadow-theme overflow-hidden">
      <div className="w-full flex items-center gap-3 p-3.5">
        <SeloEstado uf={estado.uf} cor={estado.cor} />
        <span className="font-bold text-theme-primary flex-1 min-w-0 truncate">{estado.nome}</span>
        {isAdmin && (
          <button
            onClick={() => setMostrarAdmin(!mostrarAdmin)}
            className={`text-[10px] font-bold flex items-center gap-1 px-2 py-1 rounded-lg border ${mostrarAdmin ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'text-[var(--primary)] border-[var(--primary)]/30'}`}
          >
            <Edit3 size={11} /> Admin
          </button>
        )}
        <button
          onClick={onFechar}
          aria-label={`Fechar ${estado.nome}`}
          className="p-1 rounded-lg text-theme-secondary hover:bg-theme-secondary shrink-0"
        >
          <X size={16} />
        </button>
      </div>

      <div className="px-3.5 pb-3.5 space-y-1.5">
          {isAdmin && mostrarAdmin && (
            <PainelAdminDoEstado
              estadoNome={estado.nome}
              itensManuais={itensManuaisDetalhados}
              abrirComProduto={produtoParaEditar}
              onFechar={() => { setMostrarAdmin(false); setProdutoParaEditar(null); }}
            />
          )}
          {loading && <p className="text-xs text-theme-secondary py-2">Verificando produtos disponíveis...</p>}
          {!loading && falhou && (
            <div className="py-2 space-y-1.5">
              <p className="text-xs text-theme-secondary italic">
                Não consegui consultar os produtos de {estado.nome} agora.
              </p>
              {/* Não dizer "limitação das fontes" aqui: a consulta nem
                  chegou a acontecer. Afirmar que a fonte não publica,
                  quando o que houve foi falha de rede, é exatamente o
                  tipo de informação errada que esta tela não pode dar. */}
              <p className="text-[10px] text-theme-secondary">
                Isso é falha de conexão com o servidor, não ausência de dado — não dá pra saber
                daqui o que a fonte publica pra este estado.
              </p>
              <button onClick={tentarDeNovo} className="text-[11px] font-bold text-[var(--primary)] underline">
                Tentar de novo
              </button>
            </div>
          )}
          {/* Fonte que não respondeu: com lista vazia não dá pra dizer
              "sem produto"; com lista cheia, ela pode estar incompleta. */}
          {!loading && !falhou && fontesComFalha.length > 0 && (
            <div className="py-2 space-y-1.5">
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {todosProdutos.length === 0
                  ? `Fonte indisponível agora: ${fontesComFalha.join(', ')}. Não dá pra saber se há cotação pra ${estado.nome} até ela voltar a responder.`
                  : `Fonte indisponível agora: ${fontesComFalha.join(', ')}. A lista abaixo pode estar incompleta.`}
              </p>
              <button onClick={tentarDeNovo} className="text-[11px] font-bold text-[var(--primary)] underline">
                Tentar de novo
              </button>
            </div>
          )}
          {!loading && !falhou && fontesSemDadoAtual.length > 0 && (
            <p className="text-[11px] text-theme-secondary py-1">
              Sem dado recente agora em: {fontesSemDadoAtual.join(', ')} (a fonte respondeu, mas ainda não publicou um boletim atual).
            </p>
          )}
          {!loading && !falhou && fontesComFalha.length === 0 && todosProdutos.length === 0 && (
            <div className="py-2 space-y-1.5">
              <p className="text-xs text-theme-secondary italic">
                Nenhuma das fontes consultadas publica cotação pra {estado.nome} no momento.
              </p>
              {/* Só o que é verdade: as fontes que o servidor realmente
                  consultou pra este estado (vem da resposta), sem números
                  fixos de cobertura nem fonte que não é consultada. */}
              <p className="text-[10px] text-theme-secondary">
                {fontesConsultadas && fontesConsultadas.length > 0
                  ? `Fontes consultadas pra este estado: ${fontesConsultadas.join(', ')}. `
                  : ''}
                Quando alguma delas passar a publicar pra cá, aparece aqui automaticamente.
              </p>
              {isAdmin && (
                <p className="text-[10px] text-[var(--primary)] font-semibold">
                  Como administrador, você pode cadastrar um preço pesquisado localmente pelo botão "Admin" acima.
                </p>
              )}
            </div>
          )}
          {!loading && !falhou && todosProdutos.map(p => {
            const itemManualDoProduto = itensManuaisDetalhados.find(item => `manual_${item.produtoId}` === p.id);
            return (
            <div key={p.id} className="border border-theme rounded-xl overflow-hidden">
              <div className="w-full flex items-center gap-2 p-2.5 bg-theme-secondary">
                <button onClick={() => setProdutoAberto(produtoAberto === p.id ? null : p.id)} className="flex items-center gap-2 flex-1 text-left">
                  <span className="text-lg">{p.icone}</span>
                  <span className="text-sm font-semibold text-theme-primary flex-1">{p.label}</span>
                </button>
                {isAdmin && (
                  <button
                    onClick={() => { setProdutoParaEditar(itemManualDoProduto ? { ...itemManualDoProduto } : { produtoNomeSugerido: p.label }); setMostrarAdmin(true); }}
                    className="p-1.5 rounded-lg text-[var(--primary)] hover:bg-[var(--primary)]/10"
                    title={itemManualDoProduto ? 'Editar esse preço' : `Adicionar preço manual pra ${p.label}`}
                  >
                    <Edit3 size={13} />
                  </button>
                )}
                <button onClick={() => setProdutoAberto(produtoAberto === p.id ? null : p.id)}>
                  {produtoAberto === p.id ? <ChevronDown size={14} className="text-theme-secondary" /> : <ChevronRight size={14} className="text-theme-secondary" />}
                </button>
              </div>
              {produtoAberto === p.id && (
                <DetalheProduto
                  produtoId={p.id.replace('manual_', '')}
                  produtoLabel={p.label}
                  estado={estado.nome}
                  itensManuaisDoProduto={itensManuaisDetalhados.filter(item => item.noAr && item.produtoId === p.id.replace('manual_', ''))}
                />
              )}
            </div>
            );
          })}
        </div>
    </div>
  );
}

// Guarda se a seção fica aberta entre visitas. Fica em localStorage e não
// no Firestore de propósito: é preferência de tela, por aparelho, e não
// vale uma gravação no banco (nem funcionaria em conta somente leitura).
// Prefixo "gestao_fazenda_" pra seguir a convenção das outras chaves do
// app (gestao_fazenda_properties_migrated_*, etc.).
const CHAVE_SECAO_ABERTA = 'gestao_fazenda_cotacoes_estados_aberto';

function lerPreferencia(): boolean {
  try {
    return localStorage.getItem(CHAVE_SECAO_ABERTA) === 'true';
  } catch {
    return false; // navegação privada / armazenamento bloqueado
  }
}

export default function DashboardEstados() {
  // Recolhida por padrão. Antes os 27 estados vinham empilhados um
  // embaixo do outro, em largura total: a tela de Cotações virava uma
  // rolagem sem fim antes mesmo de mostrar o produto selecionado.
  const [aberto, setAberto] = useState(lerPreferencia);
  // Um estado por vez. Fechar a seção inteira também fecha o que estava
  // aberto — reabrir volta na grade limpa, que é o ponto de enxugar.
  const [ufAberta, setUfAberta] = useState<string | null>(null);

  // As três coleções de cotação manual são GLOBAIS — não têm recorte por
  // estado. Antes cada card assinava as três por conta própria ao ser
  // aberto, então trocar de estado três vezes custava nove releituras de
  // coleção inteira. Aqui a assinatura é uma só, enquanto a seção estiver
  // aberta, e serve os 27.
  //
  // BUG REAL CORRIGIDO ANTES E PRESERVADO AQUI: são três listeners
  // PARALELOS (não aninhados), cada um com seu cancelamento. Com getDocs
  // no lugar deles, cadastrar uma PRAÇA NOVA fazia o preço ser descartado
  // em silêncio por não achar a localização na lista já carregada — o
  // sintoma de "salvei mas não aparece na tabela".
  const [locaisBrutos, setLocaisBrutos] = useState<any[]>([]);
  const [produtosBrutos, setProdutosBrutos] = useState<any[]>([]);
  const [precosBrutos, setPrecosBrutos] = useState<any[]>([]);

  useEffect(() => {
    if (!aberto) return;
    const cancelamentos = [
      onSnapshot(collection(db, 'cotacoesManuais_localizacoes'),
        s => setLocaisBrutos(s.docs.map(d => ({ id: d.id, ...d.data() as any }))),
        e => console.error('Falha ao escutar localizações:', e)),
      onSnapshot(collection(db, 'cotacoesManuais_produtos'),
        s => setProdutosBrutos(s.docs.map(d => ({ id: d.id, ...d.data() as any }))),
        e => console.error('Falha ao escutar produtos:', e)),
      onSnapshot(collection(db, 'cotacoesManuais_precos'),
        s => setPrecosBrutos(s.docs.map(d => ({ id: d.id, ...d.data() as any }))),
        e => console.error('Falha ao escutar preços:', e)),
    ];
    return () => cancelamentos.forEach(cancelar => cancelar());
  }, [aberto]);

  function alternar() {
    // Fora de um updater de setState de propósito: o React pode executar
    // o updater duas vezes em modo estrito, e disparar outro setState
    // (ou gravar no localStorage) lá dentro é efeito colateral em lugar
    // errado.
    const novo = !aberto;
    setAberto(novo);
    if (!novo) setUfAberta(null);
    try {
      localStorage.setItem(CHAVE_SECAO_ABERTA, String(novo));
    } catch {
      /* sem armazenamento: a escolha só não sobrevive ao recarregar */
    }
  }

  const estadoAberto = ESTADOS_UF.find(e => e.uf === ufAberta) || null;

  return (
    <div className="bg-theme-card rounded-2xl border border-theme shadow-theme overflow-hidden">
      {/* O <h2> vai POR FORA do <button>: título dentro de botão é HTML
          inválido, e o papel "button" poda os filhos da árvore de
          acessibilidade — quem navega por títulos no leitor de tela
          deixava de encontrar "Cotações por Estado". */}
      <h2>
        <button
          onClick={alternar}
          aria-expanded={aberto}
          aria-controls="secao-cotacoes-estados"
          className="w-full flex items-center gap-2 p-3.5 text-left"
        >
          {aberto
            ? <ChevronDown size={16} className="text-theme-secondary shrink-0" />
            : <ChevronRight size={16} className="text-theme-secondary shrink-0" />}
          <span className="text-sm font-bold text-theme-primary flex-1">🗺️ Cotações por Estado</span>
          <span className="text-[10px] font-bold text-theme-secondary uppercase shrink-0">
            {aberto ? 'Recolher' : `${ESTADOS_UF.length} estados`}
          </span>
        </button>
      </h2>

      {/* Recolhido, nada disto é montado: nem a grade, nem o painel, nem
          os listeners do Firestore. Não é esconder com CSS. */}
      {aberto && (
        <div id="secao-cotacoes-estados" className="px-3.5 pb-3.5 space-y-2">
          <p className="text-[10px] text-theme-secondary">
            Clique num estado pra ver os produtos com dado real disponível. Clique num produto pra ver o preço por praça, região ou cidade. Quando nenhuma fonte publica cotação pro estado, a tela diz isso e mostra quais fontes foram consultadas; se uma fonte não responder, avisa que ela está indisponível — nunca inventamos um número. Administradores veem um botão "Admin" pra cadastrar preço direto em qualquer estado.
          </p>

          {/* Mesma grade das moedas logo acima em Cotações: 2 colunas no
              celular, 3 no tablet, e 4 no desktop porque são 27 itens
              curtos. A grade só ESCOLHE o estado; o conteúdo abre no
              painel de largura total logo abaixo dela. */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {ESTADOS_UF.map(estado => {
              const selecionado = ufAberta === estado.uf;
              return (
                <button
                  key={estado.uf}
                  onClick={() => setUfAberta(atual => (atual === estado.uf ? null : estado.uf))}
                  aria-pressed={selecionado}
                  title={estado.nome}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border text-left ${
                    selecionado
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                      : 'border-theme bg-theme-secondary'
                  }`}
                >
                  <SeloEstado uf={estado.uf} cor={estado.cor} />
                  {/* min-w-0 + truncate: sem isso "Mato Grosso do Sul"
                      estoura a coluna e desalinha a grade inteira. */}
                  <span className="text-xs font-bold text-theme-primary flex-1 min-w-0 truncate">{estado.nome}</span>
                </button>
              );
            })}
          </div>

          {/* Painel abaixo da grade, sempre no mesmo lugar. A key faz o
              painel remontar ao trocar de estado — sem ela o React
              reaproveita a instância e o formulário do Admin reabriria
              preenchido com o preço do estado anterior. */}
          {estadoAberto && (
            <div key={estadoAberto.uf}>
              <PainelEstado
                estado={estadoAberto}
                onFechar={() => setUfAberta(null)}
                locaisBrutos={locaisBrutos}
                produtosBrutos={produtosBrutos}
                precosBrutos={precosBrutos}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
