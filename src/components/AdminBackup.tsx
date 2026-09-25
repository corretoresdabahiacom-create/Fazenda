/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Painel Admin → "Backup": baixa uma cópia COMPLETA do banco (Firestore)
// num arquivo .json e apaga contadores vencidos. O plano gratuito do
// Firebase não tem backup automático; esta é a cópia de segurança.
// Restaurar: scripts/restaurar-backup.mjs (no computador, com a chave da
// conta de serviço).

import { useState } from 'react';
import { Download, Eraser } from 'lucide-react';
import { authFetch } from '../lib/authFetch';
import { mensagemDeErro } from '../lib/mensagemErro';
import { hojeISO } from '../lib/datas';

interface DocBruto { name: string; fields?: Record<string, unknown>; createTime?: string; updateTime?: string }

// Coleções cujos documentos têm subcoleções (usuários → dados da fazenda,
// cotação de fonte → versões, preço pessoal → pontos/itens).
const COM_SUBCOLECOES = new Set(['users', 'cotacoesFonte', 'precoPessoal']);
// Documentos-pai que podem não existir, mas ter subcoleções.
const PAIS_SEM_DOCUMENTO: Record<string, string[]> = { precoPessoal: ['pontos'] };
const LIMITE_POR_COLECAO: Record<string, number> = { documentFiles: 10 };

async function chamar(corpo: Record<string, unknown>): Promise<any> {
  const res = await authFetch('/api/admin-backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j && j.error) || `Erro ${res.status} no servidor.`);
  return j;
}

export default function AdminBackup() {
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const baixarBackup = async () => {
    if (ocupado) return;
    setOcupado(true); setErro(null); setOk(null);
    const documentos: DocBruto[] = [];
    try {
      const { base, colecoes } = await chamar({ acao: 'colecoes' });

      const lerColecao = async (pai: string | null, colecao: string, caminho: string): Promise<DocBruto[]> => {
        const lidos: DocBruto[] = [];
        let depois: string | undefined;
        for (;;) {
          setProgresso(`Lendo ${caminho} — ${documentos.length + lidos.length} documentos até agora`);
          const linhas = await chamar({ acao: 'pagina', pai: pai || undefined, colecao, depois, limite: LIMITE_POR_COLECAO[colecao] ?? 300 }) as { document?: DocBruto }[];
          const pagina = (Array.isArray(linhas) ? linhas : []).filter(l => l.document).map(l => l.document!);
          lidos.push(...pagina);
          if (pagina.length < (LIMITE_POR_COLECAO[colecao] ?? 300)) break;
          depois = pagina[pagina.length - 1].name;
        }
        return lidos;
      };

      const percorrer = async (pai: string | null, colecao: string, caminho: string, idsExtras: string[] = []) => {
        const docs = await lerColecao(pai, colecao, caminho);
        documentos.push(...docs);
        if (!COM_SUBCOLECOES.has(colecao)) return;
        const prefixo = `${pai || base}/${colecao}/`;
        const ids = new Set([...docs.map(d => d.name.slice(prefixo.length)), ...idsExtras, ...(PAIS_SEM_DOCUMENTO[colecao] || [])]);
        for (const id of ids) {
          const docNome = `${prefixo}${id}`;
          const { colecoes: subs } = await chamar({ acao: 'subcolecoes', documento: docNome });
          for (const sub of subs as string[]) await percorrer(docNome, sub, `${caminho}/${id.slice(0, 6)}…/${sub}`);
        }
      };

      // Usuário pode ter dados (users/{uid}/animals...) sem o documento
      // users/{uid}: os uids também vêm do diretório e das assinaturas.
      const raiz = (colecoes as string[]).filter(c => c !== 'users');
      for (const c of raiz) await percorrer(null, c, c);
      const uidsConhecidos = documentos
        .filter(d => /\/(userDirectory|subscriptions)\/[^/]+$/.test(d.name))
        .map(d => d.name.split('/').pop()!);
      if ((colecoes as string[]).includes('users') || uidsConhecidos.length) await percorrer(null, 'users', 'users', uidsConhecidos);

      const arquivo = { formato: 'agro-gestao-backup-v1', criadoEm: new Date().toISOString(), base, total: documentos.length, documentos };
      const blob = new Blob([JSON.stringify(arquivo)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `backup-agro-gestao-${hojeISO()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setOk(`Backup baixado: ${documentos.length} documentos (${(blob.size / 1_048_576).toFixed(1)} MB). Guarde o arquivo em lugar seguro — ele tem os dados de todos os clientes.`);
    } catch (err) {
      setErro(`${mensagemDeErro(err, 'Não foi possível concluir o backup.')} (${documentos.length} documentos lidos antes do erro; nenhum arquivo foi baixado.)`);
    } finally {
      setProgresso(null); setOcupado(false);
    }
  };

  const limparContadores = async () => {
    if (ocupado) return;
    setOcupado(true); setErro(null); setOk(null);
    let total = 0;
    try {
      for (let i = 0; i < 20; i++) {
        const r = await chamar({ acao: 'limparContadores' });
        total += Number(r.apagados) || 0;
        if (!r.restam) break;
      }
      setOk(total ? `${total} contador(es) vencido(s) apagado(s).` : 'Nenhum contador vencido para apagar.');
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não foi possível limpar os contadores.'));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="space-y-4 max-w-2xl">
      <section className="bg-theme-card border border-theme rounded-2xl p-4 space-y-2">
        <h2 className="font-bold text-theme-primary text-sm flex items-center gap-2"><Download size={16} /> Backup completo do banco</h2>
        <p className="text-xs text-theme-secondary">
          O plano gratuito do Firebase não faz backup automático. Este botão lê todas as coleções (inclusive os dados de cada fazenda) e baixa um arquivo .json neste aparelho.
          Faça pelo computador, de preferência uma vez por semana. Para restaurar, use <code>scripts/restaurar-backup.mjs</code>.
        </p>
        <button onClick={baixarBackup} disabled={ocupado} className="bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-bold text-sm disabled:opacity-50">
          {ocupado && progresso ? 'Gerando backup...' : 'Baixar backup completo'}
        </button>
        {progresso && <p role="status" className="text-xs text-theme-secondary">{progresso}</p>}
      </section>

      <section className="bg-theme-card border border-theme rounded-2xl p-4 space-y-2">
        <h2 className="font-bold text-theme-primary text-sm flex items-center gap-2"><Eraser size={16} /> Contadores antigos</h2>
        <p className="text-xs text-theme-secondary">Apaga os contadores de tentativas do convite já vencidos e os de uso da IA com mais de 3 dias. Não mexe em dados de clientes.</p>
        <button onClick={limparContadores} disabled={ocupado} className="border border-theme text-theme-primary bg-theme-card px-4 py-2 rounded-xl font-semibold text-sm disabled:opacity-50">Limpar contadores vencidos</button>
      </section>

      {ok && <p role="status" className="text-sm rounded-xl p-3 border bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300">{ok}</p>}
      {erro && <p role="alert" className="text-sm rounded-xl p-3 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300">{erro}</p>}
    </div>
  );
}
