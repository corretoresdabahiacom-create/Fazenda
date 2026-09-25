/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// O usuário logado é AUDITOR ativo das Fontes Verificadas? (auditoresFonte/{uid},
// gravado só pelo servidor quando o admin habilita). Só leitura.

import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';

export function useAuditorFonte(uid: string | null | undefined): boolean {
  const [ativo, setAtivo] = useState(false);
  useEffect(() => {
    if (!uid) { setAtivo(false); return; }
    return onSnapshot(
      doc(db, 'auditoresFonte', uid),
      snap => setAtivo(snap.exists() && snap.data()?.ativo === true),
      () => setAtivo(false),
    );
  }, [uid]);
  return ativo;
}
