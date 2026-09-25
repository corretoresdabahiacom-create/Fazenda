/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Histórico de uma cotação de fonte verificada (cotacoesFonte/{id}/versoes):
// lista do que mudou (antes → depois, quem e quando) e/ou gráfico com
// DUAS linhas separadas — à vista e a prazo — nunca misturadas.

import { useEffect, useState } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { db } from '../lib/firebase';
import type { VersaoCotacao } from '../../shared/fontesCotacao';
import {
  serieHistorico, dataHoraBR, rotuloCampo, valorCampoTexto, ROTULO_OPERACAO, brl, type VersaoPublica,
} from '../lib/cotacoesFonteFiltros';
import { historicoPublico } from '../lib/fontesApi';

export function useVersoesCotacao(cotacaoId: string | null, recarregar = 0) {
  const [versoes, setVersoes] = useState<VersaoCotacao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!cotacaoId) { setVersoes(null); return; }
    let vivo = true;
    setVersoes(null); setErro(null);
    getDocs(query(collection(db, 'cotacoesFonte', cotacaoId, 'versoes'), orderBy('versao', 'asc')))
      .then(s => { if (vivo) setVersoes(s.docs.map(d => d.data() as VersaoCotacao)); })
      .catch(() => { if (vivo) setErro('Não foi possível carregar o histórico.'); });
    return () => { vivo = false; };
  }, [cotacaoId, recarregar]);
  return { versoes, erro };
}

/** Histórico para o público (tela de Cotações): só preços e datas, pelo servidor. */
export function useHistoricoPublico(cotacaoId: string | null, recarregar = 0) {
  const [versoes, setVersoes] = useState<VersaoPublica[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!cotacaoId) { setVersoes(null); return; }
    let vivo = true;
    setVersoes(null); setErro(null);
    historicoPublico(cotacaoId)
      .then(r => { if (vivo) setVersoes(r.versoes); })
      .catch(() => { if (vivo) setErro('Não foi possível carregar o histórico.'); });
    return () => { vivo = false; };
  }, [cotacaoId, recarregar]);
  return { versoes, erro };
}

export function GraficoHistoricoFonte({ versoes, unidade }: { versoes: VersaoPublica[]; unidade: string }) {
  const serie = serieHistorico(versoes);
  if (serie.length < 2) {
    return <p className="text-xs text-theme-secondary">Ainda não há alterações de preço suficientes para montar o gráfico.</p>;
  }
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={serie} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color, #e5e7eb)" />
          {/* Cor do tema: o cinza padrão do Recharts some no fundo escuro. */}
          <XAxis dataKey="rotulo" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
          <YAxis tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} width={60} tickFormatter={(v: number) => v.toLocaleString('pt-BR')} domain={['auto', 'auto']} />
          <Tooltip formatter={(v: unknown, nome: unknown) => [typeof v === 'number' ? `${brl(v)} ${unidade}` : '—', String(nome)]} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Line type="monotone" dataKey="vista" name="À vista" stroke="#2d6a4f" strokeWidth={2} dot connectNulls={false} />
          <Line type="monotone" dataKey="prazo" name="A prazo" stroke="#d97706" strokeWidth={2} strokeDasharray="5 3" dot connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ListaVersoesFonte({ versoes, uidAtual }: { versoes: VersaoCotacao[]; uidAtual?: string }) {
  if (!versoes.length) return <p className="text-xs text-theme-secondary">Sem histórico registrado.</p>;
  return (
    <ol className="space-y-2">
      {[...versoes].sort((a, b) => b.versao - a.versao).map(v => (
        <li key={v.versao} className="rounded-xl border border-theme p-2.5 text-xs text-theme-primary">
          <p className="font-bold">
            v{v.versao} · {ROTULO_OPERACAO[v.operacao] || v.operacao} · {dataHoraBR(v.em)}
          </p>
          <p className="text-theme-secondary">
            Por: {v.porUid && v.porUid === uidAtual ? 'você' : `usuário ${String(v.porUid || '').slice(0, 6) || '?'}`}
            {v.adminOverride ? ' (administrador)' : ''}
          </p>
          {v.motivo && <p className="text-theme-secondary">Motivo: {v.motivo}</p>}
          {v.operacao === 'CRIACAO' && (
            <p className="text-theme-secondary">
              {v.precoVista !== null ? `À vista ${brl(v.precoVista)}` : ''}
              {v.precoVista !== null && v.precoPrazo !== null ? ' · ' : ''}
              {v.precoPrazo !== null ? `A prazo ${brl(v.precoPrazo)}${v.prazoDias ? ` (${v.prazoDias} dias)` : ''}` : ''}
            </p>
          )}
          {v.alteracoes?.length > 0 && (
            <ul className="mt-1 space-y-0.5">
              {v.alteracoes.map((a, i) => (
                <li key={i}>
                  <span className="text-theme-secondary">{rotuloCampo(a.campo)}:</span>{' '}
                  <span className="line-through opacity-70">{valorCampoTexto(a.campo, a.antes)}</span> → <strong>{valorCampoTexto(a.campo, a.depois)}</strong>
                </li>
              ))}
            </ul>
          )}
          {v.alertaAnomalia && <p className="mt-1 text-amber-700 dark:text-amber-400">Aviso na publicação: {v.alertaAnomalia}</p>}
        </li>
      ))}
    </ol>
  );
}
