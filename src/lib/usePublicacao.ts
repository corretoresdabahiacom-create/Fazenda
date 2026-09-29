/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Relógio das telas que mostram preços com prazo de publicação
// (shared/validadePublicacao.ts). Re-renderiza EXATAMENTE quando o
// próximo preço vence — com a tela aberta, o preço some às 23:59:59 sem
// precisar recarregar — e também ao voltar para o app (o celular pode ter
// suspendido o timer).

import { useEffect, useState } from 'react';
import { proximoVencimento } from '../../shared/validadePublicacao';

export function useAgoraPublicacao(fins: (number | null)[]): number {
  const [agora, setAgora] = useState(() => Date.now());
  const prox = proximoVencimento(fins, agora);

  useEffect(() => {
    const atualizar = () => setAgora(Date.now());
    const timer = prox !== null ? setTimeout(atualizar, Math.max(0, prox - Date.now()) + 50) : undefined;
    const aoVoltar = () => { if (document.visibilityState === 'visible') atualizar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', atualizar);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', atualizar);
    };
  }, [prox]);

  return agora;
}
