/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Janela das telas de Fontes Verificadas: role="dialog" com título ligado
// (aria-labelledby), fecha no Esc e no X, e guarda/devolve o foco.

import type { ReactNode } from 'react';
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export default function ModalFonte({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
  const idTitulo = useId();
  const caixa = useRef<HTMLDivElement>(null);
  const fechar = useRef(onClose);
  fechar.current = onClose;

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    // Foco dentro da janela (o campo com autoFocus, se houver, já tem).
    if (caixa.current && !caixa.current.contains(document.activeElement)) caixa.current.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('keydown', tecla); antes?.focus?.(); };
  }, []);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby={idTitulo}>
      <div ref={caixa} tabIndex={-1} className="bg-theme-card border border-theme rounded-t-2xl sm:rounded-2xl w-full sm:max-w-md p-4 space-y-3 max-h-[90vh] overflow-y-auto outline-none">
        <div className="flex items-center justify-between gap-2">
          <h3 id={idTitulo} className="font-bold text-theme-primary text-sm">{titulo}</h3>
          <button type="button" onClick={onClose} className="p-1 text-theme-secondary" aria-label="Fechar"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
