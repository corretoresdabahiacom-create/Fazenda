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

export function useCatalogoCotacoes(): { produtos: ProdutoManual[]; localizacoes: LocalizacaoManual[]; erro: string | null; carregado: boolean } {
  const [produtos, setProdutos] = useState<ProdutoManual[]>([]);
  const [localizacoes, setLocalizacoes] = useState<LocalizacaoManual[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  // true só depois de as DUAS listas virem do servidor (não do cache local):
  // antes disso, "não está no catálogo" pode ser só "ainda não carregou".
  const [prodDoServidor, setProdDoServidor] = useState(false);
  const [locDoServidor, setLocDoServidor] = useState(false);
  useEffect(() => {
    const falha = () => setErro('Não foi possível carregar a lista de produtos e praças.');
    const u1 = onSnapshot(collection(db, 'cotacoesManuais_produtos'), { includeMetadataChanges: true }, s => {
      setProdutos(s.docs.map(d => ({ ...(d.data() as ProdutoManual), id: d.id })).sort((a, b) => (a.nome || '').localeCompare(b.nome || '')));
      if (!s.metadata.fromCache) setProdDoServidor(true);
    }, falha);
    const u2 = onSnapshot(collection(db, 'cotacoesManuais_localizacoes'), { includeMetadataChanges: true }, s => {
      setLocalizacoes(s.docs.map(d => ({ ...(d.data() as LocalizacaoManual), id: d.id }))
        .sort((a, b) => `${a.estado} ${a.local}`.localeCompare(`${b.estado} ${b.local}`)));
      if (!s.metadata.fromCache) setLocDoServidor(true);
    }, falha);
    return () => { u1(); u2(); };
  }, []);
  return { produtos, localizacoes, erro, carregado: prodDoServidor && locDoServidor };
}
