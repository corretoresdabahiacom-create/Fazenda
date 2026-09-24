/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Vínculo do usuário logado com uma empresa-fonte de cotação
// (usuariosFonte/{uid}). null = não é fonte (ou a leitura falhou);
// undefined = carregando. Só leitura: quem grava é o servidor.

import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import type { UsuarioFonte } from '../../shared/fontesCotacao';

export function useUsuarioFonte(uid: string | null | undefined): UsuarioFonte | null | undefined {
  const [usuario, setUsuario] = useState<UsuarioFonte | null | undefined>(undefined);
  useEffect(() => {
    if (!uid) { setUsuario(null); return; }
    setUsuario(undefined);
    const unsub = onSnapshot(
      doc(db, 'usuariosFonte', uid),
      snap => setUsuario(snap.exists() ? ({ ...(snap.data() as UsuarioFonte), uid: snap.id }) : null),
      () => setUsuario(null),
    );
    return unsub;
  }, [uid]);
  return usuario;
}
