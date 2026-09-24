/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Catálogos de produtos e praças (mantidos pelo admin em Cotações
// Manuais), reaproveitados pelas Fontes Verificadas. Só leitura.

import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import type { ProdutoManual, LocalizacaoManual } from '../components/CotacoesManuais';

export function useCatalogoCotacoes(): { produtos: ProdutoManual[]; localizacoes: LocalizacaoManual[]; erro: string | null } {
  const [produtos, setProdutos] = useState<ProdutoManual[]>([]);
  const [localizacoes, setLocalizacoes] = useState<LocalizacaoManual[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const falha = () => setErro('Não foi possível carregar a lista de produtos e praças.');
    const u1 = onSnapshot(collection(db, 'cotacoesManuais_produtos'), s => {
      setProdutos(s.docs.map(d => ({ ...(d.data() as ProdutoManual), id: d.id })).sort((a, b) => (a.nome || '').localeCompare(b.nome || '')));
    }, falha);
    const u2 = onSnapshot(collection(db, 'cotacoesManuais_localizacoes'), s => {
      setLocalizacoes(s.docs.map(d => ({ ...(d.data() as LocalizacaoManual), id: d.id }))
        .sort((a, b) => `${a.estado} ${a.local}`.localeCompare(`${b.estado} ${b.local}`)));
    }, falha);
    return () => { u1(); u2(); };
  }, []);
  return { produtos, localizacoes, erro };
}
