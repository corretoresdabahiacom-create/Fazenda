/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { collection, onSnapshot, doc, updateDoc, arrayUnion, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { AdminNotification, UserDirectoryEntry } from '../types';
import { Megaphone, X } from 'lucide-react';
import { semAcento } from '../lib/estadoMatch';

// ---------------------------------------------------------------------------
// Público de um aviso "filtrado" — a MESMA regra vale no Painel Admin (para
// contar quem recebe o push) e aqui (para decidir se o aviso aparece).
//
// O campo `region` do índice de usuários nunca é gravado: só `city` (texto
// livre de Configurações > "Cidade / Região", ex.: "Uberaba - MG", "Goiânia, GO" ou
// "Uberaba, Minas Gerais" quando vem da localização do aparelho) e
// `birthday`. Por isso o filtro por UF alcançava 0 usuário. Agora a UF é
// tirada do próprio texto da cidade, quando ele traz a sigla ou o nome do
// estado depois de vírgula, barra ou traço. Quem escreveu só "Uberaba" não
// tem UF conhecida e não entra num filtro por UF.
// ---------------------------------------------------------------------------

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR',
  'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const UF_POR_NOME: Record<string, string> = {
  'acre': 'AC', 'alagoas': 'AL', 'amapa': 'AP', 'amazonas': 'AM', 'bahia': 'BA', 'ceara': 'CE',
  'distrito federal': 'DF', 'espirito santo': 'ES', 'goias': 'GO', 'maranhao': 'MA', 'mato grosso': 'MT',
  'mato grosso do sul': 'MS', 'minas gerais': 'MG', 'para': 'PA', 'paraiba': 'PB', 'parana': 'PR',
  'pernambuco': 'PE', 'piaui': 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN',
  'rio grande do sul': 'RS', 'rondonia': 'RO', 'roraima': 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP',
  'sergipe': 'SE', 'tocantins': 'TO',
};

const normalizar = (t: string) => semAcento(t).replace(/\s+/g, ' ').trim();

/** Sigla da UF a partir de "MG", "mg" ou "Minas Gerais"; null se não reconhecer. */
export function ufDeTexto(texto?: string | null): string | null {
  const t = normalizar(String(texto ?? '')).replace(/^(estado d[eo]s?|uf)\s+/, '');
  if (!t) return null;
  if (t.length === 2 && UFS.includes(t.toUpperCase())) return t.toUpperCase();
  return UF_POR_NOME[t] ?? null;
}

/**
 * Separa "Cidade - UF" / "Cidade, UF" / "Cidade/UF" / "Cidade, Nome do Estado".
 * Só separa quando o pedaço final é mesmo uma UF — "Ji-Paraná" não vira
 * cidade "Ji" no estado "Paraná". Sem UF reconhecível, a cidade é o texto
 * inteiro e a UF fica null (não é adivinhada).
 */
export function localDoCadastro(texto?: string | null): { cidade: string; uf: string | null } {
  const bruto = String(texto ?? '').trim().replace(/\s*[,\/–-]\s*brasil\s*$/i, '').trim();
  const tentativas = [
    /^(.+)[,\/](.+)$/,        // "Uberaba, MG", "Uberaba/MG", "Uberaba, Minas Gerais"
    /^(.+)\s[-–]\s(.+)$/,     // "Uberaba - MG"
    /^(.+)-([A-Za-z]{2})$/,   // "Uberaba-MG" (só com sigla)
  ];
  for (const re of tentativas) {
    const m = bruto.match(re);
    if (!m) continue;
    const uf = ufDeTexto(m[2]);
    if (uf) return { cidade: normalizar(m[1].replace(/[\s,\/–-]+$/, '')), uf };
  }
  return { cidade: normalizar(bruto), uf: null };
}

/** UF do usuário: o campo `region` se um dia for gravado; senão, a tirada da cidade. */
export function ufDoUsuario(entry?: Pick<UserDirectoryEntry, 'city' | 'region'> | null): string | null {
  return ufDeTexto(entry?.region) ?? localDoCadastro(entry?.city).uf;
}

/** true se o usuário se encaixa em TODOS os critérios preenchidos do filtro. */
export function correspondeAoFiltro(
  entry: Pick<UserDirectoryEntry, 'city' | 'region' | 'birthday'> | null | undefined,
  filtro: AdminNotification['filter'] | undefined,
): boolean {
  if (!filtro) return false;
  if (filtro.city) {
    // Compara só o nome da cidade, sem acento/maiúscula: "Uberaba" casa com
    // "Uberaba - MG". Se o admin também escreveu a UF junto, ela vale.
    const alvo = localDoCadastro(filtro.city);
    const meu = localDoCadastro(entry?.city);
    if (!meu.cidade || meu.cidade !== alvo.cidade) return false;
    if (alvo.uf && ufDoUsuario(entry) !== alvo.uf) return false;
  }
  if (filtro.region) {
    const ufAlvo = ufDeTexto(filtro.region);
    if (!ufAlvo || ufDoUsuario(entry) !== ufAlvo) return false;
  }
  if (filtro.birthdayMonth) {
    // birthday é "MM-DD" (sem o ano).
    const mes = Number(String(entry?.birthday ?? '').split('-')[0]);
    if (mes !== Number(filtro.birthdayMonth)) return false;
  }
  return true;
}

// Mostra os avisos enviados pelo admin (individual, geral ou filtrado) que
// realmente se aplicam a este usuário e que ele ainda não marcou como
// lidos. Some sozinho quando o usuário fecha.
export default function AdminNotificationsBanner({ uid }: { uid: string }) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [myEntry, setMyEntry] = useState<UserDirectoryEntry | null>(null);

  // TRÊS consultas filtradas, e não a coleção inteira.
  //
  // Defeito real encontrado em 23/09/2026: a tela lia a coleção inteira,
  // mas a regra do Firestore só deixa o usuário ler os avisos gerais e os
  // endereçados a ELE. As regras não filtram resultados — uma consulta que
  // PODERIA trazer aviso individual de outra pessoa é recusada por
  // inteiro. Resultado: para qualquer usuário que não fosse admin, a
  // consulta falhava e nenhum aviso do Painel Admin aparecia, nunca.
  // Cada consulta abaixo só pode trazer documentos que a regra permite.
  useEffect(() => {
    if (!uid) return;
    const partes: Record<string, AdminNotification[]> = { all: [], filtered: [], minhas: [] };
    const publicar = () => {
      const porId = new Map<string, AdminNotification>();
      for (const lista of Object.values(partes)) for (const n of lista) porId.set(n.id, n);
      setNotifications([...porId.values()]);
    };
    const ouvir = (chave: string, q: ReturnType<typeof query>) =>
      onSnapshot(q, (snap) => {
        partes[chave] = snap.docs.map(d => ({ ...(d.data() as AdminNotification), id: d.id }));
        publicar();
      }, () => { partes[chave] = []; publicar(); });
    const col = collection(db, 'adminNotifications');
    const unsubs = [
      ouvir('all', query(col, where('targetType', '==', 'all'))),
      ouvir('filtered', query(col, where('targetType', '==', 'filtered'))),
      ouvir('minhas', query(col, where('targetUserId', '==', uid))),
    ];
    return () => unsubs.forEach(u => u());
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const unsub2 = onSnapshot(doc(db, 'userDirectory', uid), (snap) => {
      setMyEntry(snap.exists() ? (snap.data() as UserDirectoryEntry) : null);
    }, () => setMyEntry(null));
    return unsub2;
  }, [uid]);

  function appliesToMe(n: AdminNotification): boolean {
    if (n.readBy?.includes(uid)) return false;
    // Só avisos dos últimos 30 dias. Como a consulta antiga nunca
    // funcionou para usuários comuns, ninguém chegou a ver nem fechar os
    // avisos já enviados — sem este corte, TODOS apareceriam de uma vez
    // no primeiro acesso depois da correção, inclusive os velhos.
    const criado = Date.parse(String(n.createdAt || ''));
    if (!isFinite(criado) || Date.now() - criado > 30 * 86_400_000) return false;
    if (n.targetType === 'all') return true;
    if (n.targetType === 'individual') return n.targetUserId === uid;
    if (n.targetType === 'filtered' && n.filter) return correspondeAoFiltro(myEntry, n.filter);
    return false;
  }

  const relevant = notifications.filter(appliesToMe).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  async function dismiss(n: AdminNotification) {
    try {
      await updateDoc(doc(db, 'adminNotifications', n.id), { readBy: arrayUnion(uid) });
    } catch {
      // silencioso — pior caso, o aviso aparece de novo na próxima visita
    }
  }

  if (relevant.length === 0) return null;

  return (
    <div className="space-y-2 mb-4">
      {relevant.map(n => (
        <div key={n.id} className="bg-[var(--primary-soft)] border border-primary/30 rounded-2xl p-4 flex items-start gap-3">
          <Megaphone size={18} className="text-primary shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold text-sm text-theme-primary">{n.title}</p>
            <p className="text-xs text-theme-secondary mt-0.5">{n.message}</p>
          </div>
          <button onClick={() => dismiss(n)} className="text-theme-secondary hover:opacity-70 shrink-0">
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
