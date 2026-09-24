/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal } from '../lib/datas';
import React, { useState, useRef } from 'react';
import { 
  Plus, Search, Edit3, Trash2, Package, Archive, X, ArrowLeft, 
  Store, Phone, User, History, CheckCircle, Clock, ShieldAlert, FileText, ShoppingCart
} from 'lucide-react';
import StockAlerts from './StockAlerts';
import { InventoryItem } from '../types';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import AdCarousel from './AdCarousel';

interface Props {
  inventory: InventoryItem[];
  onAdd: (item: InventoryItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export default function Inventory({ inventory, onAdd, onDelete }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);

  // Expanded search/view logs state for selected item
  const [selectedItemForHistory, setSelectedItemForHistory] = useState<InventoryItem | null>(null);
  // Trava contra clique duplo + erro visível: o formulário só fecha se salvou.
  const travaSalvar = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);

  const [formData, setFormData] = useState<Partial<InventoryItem>>({
    category: 'Supply',
    name: '',
    quantity: 0,
    unit: 'un',
    unitPrice: 0,
    totalPrice: 0,
    storeName: '',
    contactPhone: '',
    responsiblePerson: '',
  });

  const filteredInventory = inventory.filter(i => 
    i.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    i.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (i.storeName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (i.responsiblePerson || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (travaSalvar.current) return;
    const qty = formData.quantity ?? 0;
    const unitPrice = formData.unitPrice || 0;

    // Build or append to history
    let history = editingItem?.history || [];
    const changeDate = new Date().toISOString();
    
    if (editingItem) {
      if (editingItem.quantity !== qty) {
        history = [
          ...history,
          {
            date: changeDate,
            changeType: 'adjustment',
            quantity: qty - editingItem.quantity,
          }
        ];
      } else {
        history = [
          ...history,
          {
            date: changeDate,
            changeType: 'edit',
            quantity: 0,
          }
        ];
      }
    } else {
      history = [
        {
          date: changeDate,
          changeType: 'add',
          quantity: qty,
        }
      ];
    }

    const numeroOuNada = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
    const newItem: InventoryItem = {
      // Mantém campos que o formulário não mostra (ex.: propriedade).
      ...(editingItem || {}),
      id: editingItem?.id || Date.now().toString(),
      name: formData.name || '',
      category: formData.category || 'Supply',
      quantity: qty,
      unit: formData.unit || 'un',
      unitPrice: unitPrice,
      totalPrice: qty * unitPrice,
      lastUpdated: changeDate,
      storeName: formData.storeName || undefined,
      contactPhone: formData.contactPhone || undefined,
      responsiblePerson: formData.responsiblePerson || undefined,
      // Sem estes campos os alertas de estoque baixo/crítico e de validade
      // (topo da tela e Consultor Rural) nunca disparavam.
      minStock: numeroOuNada(formData.minStock),
      criticalStock: numeroOuNada(formData.criticalStock),
      expirationDate: formData.expirationDate || undefined,
      history
    };

    travaSalvar.current = true;
    setSalvando(true);
    setErroSalvar(null);
    try {
      await onAdd(newItem);
    } catch (err) {
      const txt = err instanceof Error ? err.message : String(err ?? '');
      setErroSalvar(/somente para consulta/i.test(txt) ? txt : /permission|insufficient/i.test(txt)
        ? 'Não foi possível salvar: o servidor recusou a gravação (sem permissão).'
        : /offline|unavailable|network|failed to fetch|deadline/i.test(txt)
          ? 'Não foi possível salvar: sem conexão com o servidor. Confira a internet e tente de novo.'
          : 'Não foi possível salvar o item. Tente de novo.');
      return;
    } finally {
      travaSalvar.current = false;
      setSalvando(false);
    }
    // O histórico aberto passa a mostrar a versão salva.
    if (selectedItemForHistory?.id === newItem.id) setSelectedItemForHistory(newItem);
    setIsFormOpen(false);
    setEditingItem(null);
    setFormData({ 
      category: 'Supply', 
      name: '', 
      quantity: 0, 
      unit: 'un', 
      unitPrice: 0, 
      totalPrice: 0,
      storeName: '',
      contactPhone: '',
      responsiblePerson: '',
    });
  };

  const handleEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setFormData(item);
    setErroSalvar(null);
    setIsFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (confirm('Tem certeza que deseja excluir esta ficha de estoque?')) {
      await onDelete(id);
    }
  };

  return (
    <div className="space-y-6 legacy-light">
      <AdCarousel slot="estoque" />
      <StockAlerts items={inventory} />
      {/* Top Filter and Search bar */}
      <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={18} />
          <input 
            type="text" 
            placeholder="Pesquisar estoque por item, fornecedor..." 
            className="w-full pl-10 pr-4 py-2 bg-theme-card border border-theme rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 font-medium text-sm text-theme-primary placeholder:text-theme-secondary"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <button 
          onClick={() => {
            setEditingItem(null);
            setFormData({
              category: 'Supply',
              name: '',
              quantity: 0,
              unit: 'un',
              unitPrice: 0,
              totalPrice: 0,
              storeName: '',
              contactPhone: '',
              responsiblePerson: '',
            });
            setErroSalvar(null);
            setIsFormOpen(true);
          }}
          className="btn-primary w-full md:w-auto flex items-center justify-center gap-2 text-sm"
        >
          <Plus size={20} />
          Adicionar Item de Estoque
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredInventory.map((item) => (
            <motion.div 
              key={item.id}
              layout
              className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm flex flex-col justify-between hover:border-[var(--primary)]/40 transition-all group relative overflow-hidden text-theme-primary"
            >
              <div>
                <div className="flex items-start justify-between">
                  <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase border ${
                    item.category === 'Supply' 
                      ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 text-blue-700 dark:text-blue-300' 
                      : 'bg-orange-50 dark:bg-orange-950/30 border-orange-100 dark:border-orange-800 text-orange-700 dark:text-orange-300'
                  }`}>
                    {item.category === 'Supply' ? '📦 Suprimento' : '⚙️ Equipamento'}
                  </span>
                  
                  <div className="flex items-center gap-1 group-hover:opacity-100 opacity-80 transition-opacity">
                    <button 
                      onClick={() => setSelectedItemForHistory(item)}
                      className="p-1.5 hover:bg-neutral-100 text-theme-secondary rounded-lg"
                      title="Histórico de alterações"
                    >
                      <History size={16} />
                    </button>
                    <button 
                      onClick={() => handleEdit(item)} 
                      className="p-1.5 hover:bg-neutral-100 text-theme-secondary rounded-lg"
                      title="Editar"
                    >
                      <Edit3 size={16} />
                    </button>
                    <button 
                      onClick={() => handleDelete(item.id)} 
                      className="p-1.5 hover:bg-red-50 dark:bg-red-950/30 text-red-500 rounded-lg"
                      title="Excluir"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <div className="mt-4">
                  <h3 className="text-base font-black text-theme-primary">{item.name}</h3>
                  
                  <div className="mt-2.5 flex items-baseline gap-1.5">
                    <span className="text-3xl font-black text-theme-primary">{item.quantity}</span>
                    <span className="text-xs font-bold text-theme-secondary uppercase">{item.unit}</span>
                  </div>

                  {item.unitPrice && item.unitPrice > 0 ? (
                    <p className="text-[10px] text-theme-secondary font-bold mt-1 uppercase">Valor Unitário: <span className="text-theme-primary">R$ {item.unitPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span> (Total: R$ {item.totalPrice?.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})</p>
                  ) : null}

                  {/* Store and contact detail section */}
                  {(item.storeName || item.contactPhone || item.responsiblePerson) && (
                    <div className="mt-4 pt-3.5 border-t border-theme space-y-2 text-xs font-medium text-theme-secondary bg-theme-card text-theme-primary">
                      {item.storeName && (
                        <div className="flex items-center gap-1.5">
                          <Store size={14} className="text-theme-secondary" />
                          <span>Adquirido em: <span className="font-bold text-theme-primary">{item.storeName}</span></span>
                        </div>
                      )}
                      {item.contactPhone && (
                        <div className="flex items-center gap-1.5">
                          <Phone size={14} className="text-theme-secondary" />
                          <span>Telefone loja: <span className="font-bold text-theme-primary">{item.contactPhone}</span></span>
                        </div>
                      )}
                      {item.responsiblePerson && (
                        <div className="flex items-center gap-1.5">
                          <User size={14} className="text-theme-secondary" />
                          <span>Responsável: <span className="font-bold text-theme-primary">{item.responsiblePerson}</span></span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-theme flex justify-between items-center text-[10px] text-theme-secondary font-bold uppercase bg-theme-card text-theme-primary">
                <span>Última Entrada</span>
                <span>{format(dataLocal(item.lastUpdated), 'dd/MM/yyyy HH:mm')}</span>
              </div>
            </motion.div>
          ))}

          {filteredInventory.length === 0 && (
            <div className="col-span-full py-16 text-center text-theme-secondary italic bg-theme-card rounded-3xl border border-theme text-theme-primary">
              Nenhum item em estoque correspondente aos filtros.
            </div>
          )}
        </div>

        {/* Right side change history analyzer — só em tela larga; no celular abre por cima (abaixo). */}
        <div className="hidden xl:block xl:col-span-1">
          {selectedItemForHistory ? (
            <HistoricoItem item={selectedItemForHistory} onClose={() => setSelectedItemForHistory(null)} />
          ) : (
            <div className="bg-theme-card border border-dashed border-theme rounded-3xl p-6.5 text-center text-theme-secondary italic text-xs text-theme-primary">
              💡 Clique no ícone de relógio (<History size={13} className="inline mx-0.5" />) em qualquer item do estoque para inspecionar seu histórico e rastreabilidade de compras ou suprimentos.
            </div>
          )}
        </div>
      </div>

      {/* Celular/tablet: antes o histórico aparecia só no fim da lista e o
          botão do relógio parecia não fazer nada. */}
      {selectedItemForHistory && (
        <div className="xl:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40" onClick={() => setSelectedItemForHistory(null)}>
          <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <HistoricoItem item={selectedItemForHistory} onClose={() => setSelectedItemForHistory(null)} />
          </div>
        </div>
      )}

      {/* Item Setup Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-theme-card w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="p-6 border-b border-theme flex items-center justify-between bg-theme-card text-theme-primary">
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => setIsFormOpen(false)}
                  className="p-2 -ml-2 text-theme-secondary hover:text-theme-primary hover:bg-theme-secondary rounded-full transition-colors"
                  title="Voltar"
                >
                  <ArrowLeft size={18} />
                </button>
                <h3 className="text-base font-black flex items-center gap-2">
                  <Package size={18} className="text-theme-primary" />
                  {editingItem ? 'Editar Item de Estoque' : 'Novo Lançamento de Estoque'}
                </h3>
              </div>
              <button 
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 hover:bg-theme-secondary rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto max-h-[80vh]">
              <div>
                <label className="text-xs font-bold uppercase text-theme-secondary mb-1.5 block">Categoria do Item</label>
                <div className="flex gap-2">
                  <button 
                    type="button"
                    onClick={() => setFormData({...formData, category: 'Supply'})}
                    className={`flex-1 py-2.5 rounded-xl text-xs font-bold uppercase transition-all ${
                      formData.category === 'Supply' ? 'btn-primary' : 'btn-outline'
                    }`}
                  >
                    Suprimento (Sal, Ração, etc)
                  </button>
                  <button 
                    type="button"
                    onClick={() => setFormData({...formData, category: 'Equipment'})}
                    className={`flex-1 py-2.5 rounded-xl text-xs font-bold uppercase transition-all ${
                      formData.category === 'Equipment' ? 'btn-primary' : 'btn-outline'
                    }`}
                  >
                    Equipamento (Cerca, Trator, etc)
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Nome do Item</label>
                <input 
                  required
                  type="text" 
                  className="w-full px-4 py-2 bg-theme-card border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold text-theme-primary placeholder:text-theme-secondary"
                  value={formData.name || ''}
                  onChange={(e) => setFormData({...formData, name: e.target.value})}
                  placeholder="Ex: Sal Proteinado, Vacina Aftosa, Arame Farpado..."
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Quantidade</label>
                  {/* Aceita 0 (item zerado); antes o 0 virava campo vazio e o "obrigatório" travava o salvar. */}
                  <input 
                    required
                    type="number" 
                    min={0}
                    step="any"
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-black bg-theme-card text-theme-primary"
                    value={formData.quantity ?? ''}
                    onChange={(e) => {
                      const qty = e.target.value === '' ? undefined : Number(e.target.value);
                      setFormData({
                        ...formData, 
                        quantity: qty,
                        totalPrice: (qty ?? 0) * (formData.unitPrice || 0)
                      });
                    }}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Unidade de Medida</label>
                  <input 
                    required
                    type="text" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-medium bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.unit || ''}
                    onChange={(e) => setFormData({...formData, unit: e.target.value})}
                    placeholder="Ex: sacos, kg, litros, rolos..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Preço Unitário (R$)</label>
                  <input 
                    type="number" 
                    step="0.01"
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold text-theme-primary bg-theme-card placeholder:text-theme-secondary"
                    value={formData.unitPrice || ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setFormData({
                        ...formData, 
                        unitPrice: val,
                        totalPrice: (formData.quantity || 0) * val
                      });
                    }}
                    placeholder="0,00"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Estimado Total</label>
                  <div className="w-full px-4 py-2.5 bg-theme-card border border-theme rounded-xl font-black text-theme-primary">
                    R$ {((formData.quantity || 0) * (formData.unitPrice || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Estoque mínimo</label>
                  <input
                    type="number" min={0} step="any"
                    className="w-full px-3 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.minStock ?? ''}
                    onChange={(e) => setFormData({ ...formData, minStock: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="Opcional"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Estoque crítico</label>
                  <input
                    type="number" min={0} step="any"
                    className="w-full px-3 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.criticalStock ?? ''}
                    onChange={(e) => setFormData({ ...formData, criticalStock: e.target.value === '' ? undefined : Number(e.target.value) })}
                    placeholder="Opcional"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Validade</label>
                  <input
                    type="date"
                    className="w-full px-3 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card text-theme-primary"
                    value={formData.expirationDate || ''}
                    onChange={(e) => setFormData({ ...formData, expirationDate: e.target.value || undefined })}
                  />
                </div>
                <p className="col-span-3 text-[10px] text-theme-secondary">Com estoque mínimo/crítico ou validade preenchidos, o aviso aparece no topo do Estoque (validade: 30 dias antes).</p>
              </div>

              {/* Advanced Tracking Custom fields */}
              <div className="pt-2 border-t border-theme space-y-3 bg-theme-card text-theme-primary">
                <h4 className="text-xs font-black text-theme-secondary uppercase flex items-center gap-1">
                  <ShoppingCart size={13} className="text-theme-primary" /> Dados do Fornecedor & Rastreabilidade
                </h4>

                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Nome Comercial da Loja</label>
                    <div className="relative">
                      <Store className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={16} />
                      <input 
                        type="text" 
                        className="w-full pl-10 pr-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-medium bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                        value={formData.storeName || ''}
                        onChange={(e) => setFormData({...formData, storeName: e.target.value})}
                        placeholder="Ex: Agropecuária Alvorada..."
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Contato de Telefone</label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={16} />
                      <input 
                        type="tel" 
                        className="w-full pl-10 pr-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-medium bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                        value={formData.contactPhone || ''}
                        onChange={(e) => setFormData({...formData, contactPhone: e.target.value})}
                        placeholder="Ex: (34) 99999-9999"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Responsável Compra</label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={16} />
                      <input 
                        type="text" 
                        className="w-full pl-10 pr-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-medium bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                        value={formData.responsiblePerson || ''}
                        onChange={(e) => setFormData({...formData, responsiblePerson: e.target.value})}
                        placeholder="Ex: Sr. Francisco Vaqueiro..."
                      />
                    </div>
                  </div>
                </div>
              </div>

              {erroSalvar && (
                <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-2">{erroSalvar}</p>
              )}
              <div className="pt-4 flex gap-3">
                <button 
                  type="button" 
                  onClick={() => setIsFormOpen(false)}
                  className="btn-outline flex-1"
                >
                  Cancelar
                </button>
                <button 
                  type="submit"
                  disabled={salvando}
                  className="btn-primary flex-1 disabled:opacity-60"
                >
                  {salvando ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}

function HistoricoItem({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  return (
    <div className="bg-theme-card border border-theme rounded-3xl p-6 shadow-sm space-y-4 text-theme-primary">
      <div className="flex justify-between items-start">
        <div>
          <h4 className="text-xs font-black text-theme-secondary uppercase">Linha do Tempo</h4>
          <h3 className="text-base font-black text-theme-primary pr-4">{item.name}</h3>
        </div>
        <button 
          onClick={onClose}
          className="p-1 hover:bg-theme-secondary rounded-full transition-colors"
          title="Fechar"
        >
          <X size={16} />
        </button>
      </div>

      <div className="space-y-4 pt-2 border-t border-theme overflow-y-auto max-h-[420px] pr-1 bg-theme-card text-theme-primary">
        {item.history && item.history.length > 0 ? (
          item.history.map((log, idx) => (
            <div key={idx} className="flex gap-3 text-xs">
              <div className="flex flex-col items-center">
                <div className="w-5 h-5 rounded-full bg-[var(--primary)]/10 border border-[var(--primary)]/20 flex items-center justify-center text-theme-primary font-bold">
                  {idx + 1}
                </div>
                {idx !== item.history!.length - 1 && (
                  <div className="w-0.5 h-full bg-neutral-200 mt-1"></div>
                )}
              </div>
              <div className="flex-1 pb-4">
                <div className="font-bold text-theme-primary">
                  {log.changeType === 'add' ? '🆕 Registro Inicial' : log.changeType === 'edit' ? '✏️ Dados Modificados' : '📊 Ajuste de Quantidade'}
                </div>
                <p className="text-theme-secondary font-medium">{format(dataLocal(log.date), 'dd/MM/yyyy HH:mm')}</p>
                {log.quantity !== 0 && (
                  <p className="font-bold text-theme-primary mt-1">
                    Ajuste: {log.quantity > 0 ? '+' : ''}{log.quantity} {item.unit}
                  </p>
                )}
              </div>
            </div>
          ))
        ) : (
          <div className="text-xs text-theme-secondary italic text-center py-6">
            Mapeando histórico acumulável a partir deste momento.
          </div>
        )}
      </div>
    </div>
  );
}
