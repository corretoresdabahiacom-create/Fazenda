/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Aviso à fonte no ÚLTIMO DIA ÚTIL do prazo de publicação (7 dias,
// shared/validadePublicacao.ts). Quem recebe: quem publicou o preço por
// último (publicadoPorUid; cotações antigas: quem criou). Enviado por
// scripts/aviso-prazo-cotacao.ts (GitHub Actions, todo dia de manhã).

import { fimPublicacaoFonte, noUltimoDiaUtil, textoFimPublicacao } from './validadePublicacao';

export interface CotacaoParaAviso {
  id: string;
  produtoNome?: string; praca?: string; estado?: string;
  ativa?: boolean; excluidoEm?: string | null;
  publicadoEm?: string | null; atualizadoEm?: string | null;
  publicadoPorUid?: string | null; criadoPorUid?: string | null;
}

export interface AvisoPrazo {
  idAviso: string;      // fixo por cotação e prazo: rodar de novo não duplica
  cotacaoId: string;
  uid: string;
  fim: number;
  titulo: string;
  mensagem: string;
}

/** Cotações que estão no último dia útil do prazo agora, com o texto do aviso. */
export function avisosDePrazo(cotacoes: CotacaoParaAviso[], agora: number): AvisoPrazo[] {
  const saida: AvisoPrazo[] = [];
  for (const c of cotacoes) {
    if (c.ativa !== true || c.excluidoEm) continue;
    const fim = fimPublicacaoFonte(c);
    if (fim === null || !noUltimoDiaUtil(fim, agora)) continue;
    const uid = c.publicadoPorUid || c.criadoPorUid;
    if (!uid) continue;
    const onde = [c.praca, c.estado].filter(Boolean).join(' — ');
    saida.push({
      idAviso: `prazo_cotacao_${c.id}_${fim}`,
      cotacaoId: c.id,
      uid,
      fim,
      titulo: 'Seu preço vai sair do ar',
      mensagem: `Hoje é o último dia útil do prazo de 7 dias: ${c.produtoNome || 'sua cotação'}${onde ? ` (${onde})` : ''} sai do ar ${textoFimPublicacao(fim)}. `
        + 'Se o preço continua valendo, abra "Minhas cotações (fonte)" e toque em "Confirmar preço"; se mudou, altere. Se não fizer nada, ele some da tela pública no fim do prazo.',
    });
  }
  return saida;
}

