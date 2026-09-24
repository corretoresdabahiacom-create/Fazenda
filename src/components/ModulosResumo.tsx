/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal } from '../lib/datas';
import { Wallet, Sprout, Beef, Tractor, FileText } from 'lucide-react';
import { AccountPayable, AccountReceivable, Talhao, IndividualAnimal, Machine, FarmDocument, AccountStatus } from '../types';
import { differenceInCalendarDays } from 'date-fns';

interface Props {
  accountsPayable: AccountPayable[];
  accountsReceivable: AccountReceivable[];
  talhoes: Talhao[];
  individualAnimals: IndividualAnimal[];
  machines: Machine[];
  documents: FarmDocument[];
  onNavigate?: (view: string) => void;
}

// Painel adicional e independente: só lê dados já carregados pelo contexto
// e resume os módulos novos (Financeiro, Agricultura, Pecuária
// Profissional, Máquinas, Documentos) — não altera nada do painel
// original, só é inserido logo abaixo dele.
export default function ModulosResumo({
  accountsPayable, accountsReceivable, talhoes, individualAnimals, machines, documents, onNavigate,
}: Props) {
  const totalPagar = accountsPayable
    .filter(a => a.status !== AccountStatus.PAGO)
    .reduce((s, a) => s + (a.value ?? 0), 0);
  const totalReceber = accountsReceivable
    .filter(a => a.status !== AccountStatus.PAGO)
    .reduce((s, a) => s + (a.value ?? 0), 0);

  const talhoesAtivos = talhoes.filter(t => t.status === 'Ativo').length;
  const animaisIndividuais = individualAnimals.filter(a => a.status === 'active').length;
  const totalMaquinas = machines.length;

  // Vencido e "vencendo" são coisas diferentes: antes um documento
  // vencido há meses entrava na conta de "vencendo em até 30 dias".
  const today = new Date();
  const diasParaVencer = documents
    .filter(d => !!d.expirationDate)
    .map(d => differenceInCalendarDays(dataLocal(d.expirationDate!), today))
    .filter(n => !isNaN(n));
  const docsVencidos = diasParaVencer.filter(n => n < 0).length;
  const docsVencendo = diasParaVencer.filter(n => n >= 0 && n <= 30).length;
  const saldo = totalReceber - totalPagar;

  const cards = [
    {
      icon: Wallet, label: 'Financeiro', color: 'text-emerald-600 bg-emerald-50',
      value: saldo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), sub: 'saldo projetado (a receber − a pagar)',
      view: 'financeiro-completo',
    },
    {
      icon: Sprout, label: 'Agricultura', color: 'text-lime-600 bg-lime-50',
      value: String(talhoesAtivos), sub: 'talhões ativos', view: 'agricultura',
    },
    {
      icon: Beef, label: 'Pecuária Profissional', color: 'text-orange-600 bg-orange-50',
      value: String(animaisIndividuais), sub: 'animais cadastrados individualmente', view: 'pecuaria-pro',
    },
    {
      icon: Tractor, label: 'Máquinas', color: 'text-blue-600 bg-blue-50',
      value: String(totalMaquinas), sub: 'máquinas cadastradas', view: 'maquinas',
    },
    {
      icon: FileText, label: 'Documentos', color: 'text-amber-600 bg-amber-50',
      value: String(docsVencendo),
      sub: docsVencidos > 0
        ? `vencendo em até 30 dias · ${docsVencidos} já vencido(s)`
        : 'vencendo em até 30 dias',
      view: 'documentos',
    },
  ];

  return (
    <div className="mt-6">
      <h2 className="text-sm font-bold text-theme-secondary uppercase tracking-wide mb-3">Outros módulos</h2>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {cards.map((c) => (
          <button
            key={c.label}
            onClick={() => onNavigate?.(c.view)}
            className="bg-theme-card rounded-2xl border border-theme p-4 text-left hover:border-theme transition-colors"
          >
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${c.color}`}>
              <c.icon size={16} />
            </div>
            <p className="text-lg font-bold text-theme-primary">{c.value}</p>
            <p className="text-[11px] text-theme-secondary">{c.sub}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
