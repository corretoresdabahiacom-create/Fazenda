/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Calculator } from 'lucide-react';
import { hojeISO } from '../lib/datas';
import { parseValorBR } from '../lib/formatoPreco';
import {
  inssEmpregado, fgtsMensal, mesesTrabalhadosNoAno, decimoTerceiroProporcional, feriasComTerco, ALIQUOTA_FGTS,
} from '../lib/trabalhista';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Conta de apoio para o produtor conferir a folha: o salário é digitado na
// hora (não fica salvo) e cada número diz de qual regra vem.
export default function CalculadoraEncargos({ admissao }: { admissao?: string }) {
  const [salarioTxt, setSalarioTxt] = useState('');
  const [referencia, setReferencia] = useState(hojeISO());
  const lido = parseValorBR(salarioTxt);
  const salario = Number.isFinite(lido) && lido > 0 ? lido : 0;
  const ano = Number(referencia.slice(0, 4));
  const inss = inssEmpregado(salario, ano);
  const meses = admissao ? mesesTrabalhadosNoAno(admissao, referencia) : null;

  return (
    <div className="space-y-3 pt-4 border-t border-theme">
      <h4 className="text-xs font-bold uppercase text-theme-secondary flex items-center gap-1.5">
        <Calculator size={14} className="text-theme-primary" /> Calculadora de encargos (CLT)
      </h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-[11px] font-semibold text-theme-secondary">
          Salário bruto mensal (R$)
          <input
            inputMode="decimal"
            value={salarioTxt}
            onChange={(e) => setSalarioTxt(e.target.value)}
            placeholder="Ex.: 2.500,00"
            className="w-full mt-1 border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
          />
        </label>
        <label className="text-[11px] font-semibold text-theme-secondary">
          Data de referência
          <input
            type="date"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value || hojeISO())}
            className="w-full mt-1 border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
          />
        </label>
      </div>

      {salario > 0 ? (
        <div className="text-xs space-y-1.5 text-theme-primary">
          <p>
            <b>INSS descontado do empregado:</b>{' '}
            {inss
              ? <>{brl(inss.valor)} <span className="text-theme-secondary">({inss.tabela.fonte}, tabela progressiva de {inss.tabela.ano})</span></>
              : <span className="text-amber-700 dark:text-amber-300">a tabela oficial de {ano} ainda não está cadastrada no aplicativo — não calculado.</span>}
          </p>
          <p>
            <b>FGTS do mês (depósito do empregador):</b> {brl(fgtsMensal(salario))}{' '}
            <span className="text-theme-secondary">({(ALIQUOTA_FGTS * 100).toFixed(0)}% — Lei 8.036/1990, art. 15)</span>
          </p>
          <p>
            <b>13º proporcional no ano:</b>{' '}
            {meses === null
              ? <span className="text-theme-secondary">cadastre a data de admissão para calcular.</span>
              : <>{brl(decimoTerceiroProporcional(salario, meses))} <span className="text-theme-secondary">({meses}/12 — mês com 15 dias ou mais trabalhados conta; Lei 4.090/1962)</span></>}
          </p>
          <p>
            <b>Férias de 30 dias com 1/3:</b> {brl(feriasComTerco(salario))}{' '}
            <span className="text-theme-secondary">(salário + 1/3 — Constituição, art. 7º, XVII)</span>
          </p>
          <p className="text-[10px] text-theme-secondary pt-1">
            Valores brutos, só para conferência. Não inclui IRRF, INSS patronal/RAT/SENAR, horas extras, adicionais, faltas nem médias de variáveis. Confira com seu contador.
          </p>
        </div>
      ) : (
        <p className="text-[11px] text-theme-secondary">
          {salarioTxt.trim() ? 'Valor não reconhecido — use o formato 2.500,00.' : 'Digite o salário para ver INSS, FGTS, 13º proporcional e férias.'}
        </p>
      )}
    </div>
  );
}
