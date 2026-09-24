/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal, hojeISO } from '../lib/datas';
import React, { useState, useRef } from 'react';
import { 
  Plus, CheckCircle2, Circle, Clock, Trash2, Calendar, AlertCircle, X, 
  ArrowLeft, UserCheck, MapPin, Tag, ShieldCheck, Flag, Edit3
} from 'lucide-react';
import { FarmTask } from '../types';
import { format, isPast, isToday } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import { useFirebase } from '../contexts/FirebaseContext';

// Prioridade é gravada em inglês ("High"...) — na tela, sempre em português.
const PRIORIDADE_PT: Record<FarmTask['priority'], string> = { High: 'Alta', Medium: 'Média', Low: 'Baixa' };

interface Props {
  tasks: FarmTask[];
  onSave: (task: FarmTask) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export default function Tasks({ tasks, onSave, onDelete }: Props) {
  const { employees } = useFirebase();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<FarmTask | null>(null);
  // Trava contra clique duplo + erro visível: o formulário só fecha se salvou.
  const travaSalvar = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erroSalvar, setErroSalvar] = useState<string | null>(null);

  const [formData, setFormData] = useState<Partial<FarmTask>>({
    title: '',
    description: '',
    dueDate: hojeISO(),
    priority: 'Medium',
    completed: false,
    assignedTo: '',
    executionLocation: ''
  });

  const toggleTask = async (id: string) => {
    const task = tasks.find(t => t.id === id);
    if (task) {
      await onSave({ ...task, completed: !task.completed });
    }
  };

  const handleDeleteTask = async (id: string) => {
    if (confirm('Deseja realmente excluir esta tarefa?')) {
      await onDelete(id);
    }
  };

  const handleEditTask = (task: FarmTask) => {
    setEditingTask(task);
    setFormData(task);
    setErroSalvar(null);
    setIsFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (travaSalvar.current) return;
    const newTask: FarmTask = {
      ...(editingTask || {}), // mantém campos que o formulário não mostra (ex.: propriedade)
      id: editingTask?.id || Date.now().toString(),
      title: formData.title || '',
      description: formData.description || '',
      dueDate: formData.dueDate || hojeISO(),
      priority: formData.priority || 'Medium',
      completed: formData.completed || false,
      assignedTo: formData.assignedTo || undefined,
      executionLocation: formData.executionLocation || undefined
    };

    travaSalvar.current = true;
    setSalvando(true);
    setErroSalvar(null);
    try {
      await onSave(newTask);
    } catch (err) {
      const txt = err instanceof Error ? err.message : String(err ?? '');
      setErroSalvar(/somente para consulta/i.test(txt) ? txt : /permission|insufficient/i.test(txt)
        ? 'Não foi possível salvar: o servidor recusou a gravação (sem permissão).'
        : /offline|unavailable|network|failed to fetch|deadline/i.test(txt)
          ? 'Não foi possível salvar: sem conexão com o servidor. Confira a internet e tente de novo.'
          : 'Não foi possível salvar a tarefa. Tente de novo.');
      return;
    } finally {
      travaSalvar.current = false;
      setSalvando(false);
    }
    setIsFormOpen(false);
    setEditingTask(null);
    setFormData({ 
      title: '', 
      description: '', 
      dueDate: hojeISO(), 
      priority: 'Medium',
      completed: false,
      assignedTo: '',
      executionLocation: ''
    });
  };

  const sortedTasks = [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return dataLocal(a.dueDate).getTime() - dataLocal(b.dueDate).getTime();
  });

  return (
    <div className="max-w-3xl mx-auto space-y-6 legacy-light">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-theme-primary">Painel de Tarefas Fazenda</h2>
          <p className="text-sm text-theme-secondary">Acompanhe o que precisa ser feito pelo pessoal.</p>
        </div>
        <button 
          onClick={() => {
            setEditingTask(null);
            setFormData({
              title: '',
              description: '',
              dueDate: hojeISO(),
              priority: 'Medium',
              completed: false,
              assignedTo: '',
              executionLocation: ''
            });
            setErroSalvar(null);
            setIsFormOpen(true);
          }}
          className="btn-primary flex items-center gap-2 text-sm"
        >
          <Plus size={18} />
          Criar Nova Tarefa
        </button>
      </div>

      <div className="space-y-4">
        {sortedTasks.map((task) => {
          const taskDate = new Date(task.dueDate + 'T12:00:00');
          const isOverdue = !task.completed && isPast(taskDate) && !isToday(taskDate);
          
          return (
            <motion.div 
              key={task.id}
              layout
              className={`bg-theme-card p-5 rounded-3xl border transition-all flex items-start gap-4 hover:border-[var(--primary)]/30 group relative ${
                task.completed ? 'opacity-55 border-transparent shadow-none bg-neutral-50/50 dark:bg-white/5' : 'border-theme shadow-sm'
              }`}
            >
              <button 
                onClick={() => toggleTask(task.id)}
                className={`mt-1.5 transition-colors ${task.completed ? 'text-theme-primary' : 'text-theme-secondary hover:text-theme-primary'}`}
              >
                {task.completed ? <CheckCircle2 size={24} className="stroke-2" /> : <Circle size={24} className="stroke-2" />}
              </button>

              <div className="flex-1 min-w-0">
                {/* Em tela estreita (360px) o selo e os botões descem para a linha de baixo. */}
                <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 mb-1.5">
                  <h3 className={`font-black text-base min-w-0 flex-1 basis-40 break-words ${task.completed ? 'line-through text-theme-secondary' : 'text-theme-primary'}`}>
                    {task.title}
                  </h3>
                  <div className="flex items-center gap-1.5 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                    <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase ${
                      task.priority === 'High' ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300 border border-red-100 dark:border-red-800' : 
                      task.priority === 'Medium' ? 'bg-orange-50 dark:bg-orange-950/30 text-orange-600 dark:text-orange-300 border border-orange-100 dark:border-orange-800' : 
                      'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 border border-blue-100 dark:border-blue-800'
                    }`}>
                      Prioridade: {PRIORIDADE_PT[task.priority] ?? task.priority}
                    </span>
                    <button onClick={() => handleEditTask(task)} className="p-1 hover:bg-theme-secondary rounded-lg text-theme-secondary" title="Editar">
                      <Edit3 size={15} />
                    </button>
                    <button onClick={() => handleDeleteTask(task.id)} className="p-1 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-500 rounded-lg" title="Excluir">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                
                <p className={`text-sm mb-3.5 leading-relaxed font-medium ${task.completed ? 'text-theme-secondary font-normal line-through' : 'text-theme-secondary'}`}>
                  {task.description}
                </p>

                {/* Highly finished assignee, location, deadline details block */}
                <div className="flex flex-wrap gap-4 items-center text-xs font-bold uppercase text-theme-secondary tracking-wider pt-2.5 border-t border-theme bg-theme-card text-theme-primary">
                  <div className={`flex items-center gap-1.5 ${isOverdue ? 'text-red-500' : 'text-theme-primary'}`}>
                    <Calendar size={14} />
                    Prazo: {format(taskDate, "dd 'de' MMMM", { locale: ptBR })}
                  </div>

                  {task.assignedTo && (
                    <div className="flex items-center gap-1.5 text-theme-primary bg-neutral-100/70 dark:bg-white/10 px-2.5 py-0.5 rounded-full border border-neutral-200 dark:border-white/15 max-w-full break-words">
                      <UserCheck size={13} className="text-theme-primary" />
                      Designado: <span className="font-extrabold">{task.assignedTo}</span>
                    </div>
                  )}

                  {task.executionLocation && (
                    <div className="flex items-center gap-1.5 text-theme-primary bg-neutral-100/70 dark:bg-white/10 px-2.5 py-0.5 rounded-full border border-neutral-200 dark:border-white/15 max-w-full break-words">
                      <MapPin size={13} className="text-theme-primary" />
                      Local: <span className="font-extrabold">{task.executionLocation}</span>
                    </div>
                  )}

                  {isOverdue && (
                    <div className="flex items-center gap-1.5 text-red-500">
                      <AlertCircle size={14} />
                      Atrasada
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}

        {tasks.length === 0 && (
          <div className="text-center py-20 bg-theme-card border-2 border-dashed border-theme rounded-3xl text-theme-primary">
            <Clock size={48} className="mx-auto mb-4 text-theme-secondary" />
            <p className="text-theme-secondary font-bold">Nenhuma tarefa agendada. Tudo em dia por aqui!</p>
          </div>
        )}
      </div>

      {/* Task form modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-theme-card w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="p-6 border-b border-theme bg-theme-card flex items-center justify-between text-theme-primary">
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => { setIsFormOpen(false); setEditingTask(null); }}
                  className="p-2 -ml-2 text-theme-secondary hover:text-theme-primary hover:bg-theme-secondary rounded-full transition-colors md:hidden"
                  title="Voltar"
                >
                  <ArrowLeft size={18} />
                </button>
                <h3 className="text-base font-black text-theme-primary flex items-center gap-2">
                  <Flag size={18} />
                  {editingTask ? 'Editar Detalhes da Tarefa' : 'Criar Nova Tarefa'}
                </h3>
              </div>
              <button 
                onClick={() => { setIsFormOpen(false); setEditingTask(null); }}
                className="p-1.5 hover:bg-theme-secondary rounded-full transition-colors"
                type="button"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Título da Atividade</label>
                <input 
                  required
                  type="text" 
                  className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                  value={formData.title || ''}
                  onChange={(e) => setFormData({...formData, title: e.target.value})}
                  placeholder="Ex: Vacinar gado do Pasto 03..."
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Descrição do Trabalho</label>
                <textarea 
                  required
                  className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none text-sm min-h-[70px] bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                  value={formData.description || ''}
                  onChange={(e) => setFormData({...formData, description: e.target.value})}
                  placeholder="Instruções claras..."
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Prazo Final (Limite)</label>
                  <input 
                    required
                    type="date" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none text-sm font-bold text-theme-primary bg-theme-card"
                    value={formData.dueDate}
                    onChange={(e) => setFormData({...formData, dueDate: e.target.value})}
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Prioridade</label>
                  <select 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card font-medium text-theme-primary"
                    value={formData.priority}
                    onChange={(e) => setFormData({...formData, priority: e.target.value as any})}
                  >
                    <option value="Low" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Baixa</option>
                    <option value="Medium" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Média</option>
                    <option value="High" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Alta</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-2 border-t border-theme bg-theme-card text-theme-primary">
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Designar Colaborador</label>
                  {employees && employees.length > 0 ? (
                    <select 
                      className="w-full px-3 py-1.5 border border-theme rounded-xl text-xs bg-theme-card font-semibold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                      value={formData.assignedTo || ''}
                      onChange={(e) => setFormData({...formData, assignedTo: e.target.value})}
                    >
                      <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Selecione...</option>
                      {employees.map(emp => (
                        <option key={emp.id} value={emp.name} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{emp.name} ({emp.role})</option>
                      ))}
                    </select>
                  ) : (
                    <input 
                      type="text" 
                      className="w-full px-3 py-1.5 border border-theme rounded-xl text-xs focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                      value={formData.assignedTo || ''}
                      onChange={(e) => setFormData({...formData, assignedTo: e.target.value})}
                      placeholder="Nome do executor..."
                    />
                  )}
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Local para Execução</label>
                  <input 
                    type="text" 
                    className="w-full px-3 py-1.5 border border-theme rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.executionLocation || ''}
                    onChange={(e) => setFormData({...formData, executionLocation: e.target.value})}
                    placeholder="Ex: Pasto 02, Curral, Sede..."
                  />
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
                  {salvando ? 'Salvando...' : 'Salvar Tarefa'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}