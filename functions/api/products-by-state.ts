// Descobre quais produtos têm cotação REAL disponível pra um estado
// específico — usado pra montar a lista de produtos dentro de cada
// dashboard de estado em Cotações, sem nunca inventar um produto que
// não tenha dado de verdade por trás.
//
// Verifica, na ordem: Scot por praça (boi gordo/vaca), Datagro via Giro
// do Boi (boi gordo), IEA-SP (só SP), Incaper (só ES), Epagri (só SC),
// AIBA (só Bahia, grãos). As cotações manuais (Admin) são lidas no
// frontend.
//
// A resposta diz quais fontes foram consultadas e quais FALHARAM. Antes
// uma fonte fora do ar virava "lista vazia" e ficava 30 min em cache: a
// tela afirmava "nenhuma fonte publica cotação" quando a verdade era
// "a fonte não respondeu". Resposta com falha não vai para o cache.

import { firestoreGetDoc, GoogleServiceAccountEnv } from './_googleAuth';

interface Env extends GoogleServiceAccountEnv {}

const PRODUTO_ICONE: Record<string, { label: string; icone: string }> = {
  boi_gordo: { label: 'Boi Gordo', icone: '🐂' },
  vaca: { label: 'Vaca', icone: '🐄' },
  novilho: { label: 'Novilho/Garrote', icone: '🐂' },
  novilha: { label: 'Novilha', icone: '🐂' },
  bezerro: { label: 'Bezerro', icone: '🐮' },
  bezerra: { label: 'Bezerra', icone: '🐮' },
  soja: { label: 'Soja', icone: '🌱' },
  milho: { label: 'Milho', icone: '🌽' },
  sorgo: { label: 'Sorgo', icone: '🌾' },
  algodao: { label: 'Algodão', icone: '🌿' },
  cafe: { label: 'Café', icone: '☕' },
  arroz: { label: 'Arroz', icone: '🌾' },
  feijao: { label: 'Feijão', icone: '🫘' },
};

// "falhou" = não respondeu (rede, erro 4xx/5xx); "semDado" = respondeu,
// mas sem dado atual (ex.: boletim da Datagro velho demais). São coisas
// diferentes para o usuário e para o cache.
async function fetchJson(origin: string, path: string): Promise<{ estado: 'ok' | 'semDado' | 'falhou'; json: any | null }> {
  try {
    const res = await fetch(`${origin}${path}`);
    const json: any = await res.json().catch(() => null);
    // Só conta como "sem dado atual" quando a própria fonte diz isso
    // (semDadoAtual: true, ex.: boletim da Datagro velho demais). Qualquer
    // outro erro — inclusive 404 de tabela não encontrada — é falha.
    if (json?.semDadoAtual === true) return { estado: 'semDado', json: null };
    if (!res.ok || !json || json.error) return { estado: 'falhou', json: null };
    return { estado: 'ok', json };
  } catch {
    return { estado: 'falhou', json: null };
  }
}

// Consulta uma fonte e anota o resultado. null = sem dado para usar.
function registrador() {
  const consultadas: string[] = [];
  const comFalha: string[] = [];
  const semDadoAtual: string[] = [];
  async function consultar(nome: string, origin: string, path: string): Promise<any | null> {
    consultadas.push(nome);
    const r = await fetchJson(origin, path);
    if (r.estado === 'falhou') comFalha.push(nome);
    else if (r.estado === 'semDado') semDadoAtual.push(nome);
    return r.json;
  }
  return { consultadas, comFalha, semDadoAtual, consultar };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const url = new URL(context.request.url);
    const origin = url.origin;
    const estado = url.searchParams.get('estado') || '';
    if (!estado) {
      return new Response(JSON.stringify({ error: 'Informe o parâmetro "estado".' }), {
        status: 400, headers: { 'Content-Type': 'application/json' },
      });
    }

    const produtosEncontrados = new Set<string>();
    const fontes = registrador();

    // Cotações manuais (Admin) são verificadas separadamente no
    // frontend (via Firestore direto, mesmo padrão do Painel Admin) —
    // não duplicamos aqui pra não precisar de um endpoint extra só pra
    // listar coleção, que ainda não existe nesse projeto.
    // 2. Scot por praça — Boi Gordo e Vaca.
    const scotData = await fontes.consultar('Scot Consultoria', origin, '/api/scot-pracas');
    if (scotData?.pracas?.some((p: any) => p.estado === estado)) {
      produtosEncontrados.add('boi_gordo');
      const pracasDoEstado = scotData.pracas.filter((p: any) => p.estado === estado);
      if (pracasDoEstado.some((p: any) => p.vacaGorda)) produtosEncontrados.add('vaca');
    }

    // Datagro via Giro do Boi — Boi Gordo.
    const datagroData = await fontes.consultar('Datagro (Giro do Boi)', origin, '/api/datagro-girodoboi');
    if (datagroData?.precos?.[estado]) produtosEncontrados.add('boi_gordo');

    // 4. IEA-SP — só São Paulo, vários produtos.
    if (estado === 'São Paulo') {
      const ieaData = await fontes.consultar('IEA-SP', origin, '/api/iea-sp');
      for (const row of (ieaData?.recebidosPelosProdutores || [])) {
        const nome = String(row.produto || '').toLowerCase();
        if (/boi gordo(?!\s*\(china\))/.test(nome)) produtosEncontrados.add('boi_gordo');
        else if (/vaca gorda/.test(nome)) produtosEncontrados.add('vaca');
        else if (/garrote|novilho/.test(nome)) produtosEncontrados.add('novilho');
        else if (/novilha/.test(nome)) produtosEncontrados.add('novilha');
        else if (/^milho$/.test(nome)) produtosEncontrados.add('milho');
        else if (/^soja$/.test(nome)) produtosEncontrados.add('soja');
      }
    }

    // 5. Incaper — só Espírito Santo.
    if (estado === 'Espírito Santo') {
      const incaperData = await fontes.consultar('Incaper', origin, '/api/incaper-es');
      for (const row of (incaperData?.precos || [])) {
        const nome = String(row.produto || '').toLowerCase();
        if (/boi gordo/.test(nome)) produtosEncontrados.add('boi_gordo');
        else if (/vaca gorda/.test(nome)) produtosEncontrados.add('vaca');
      }
    }

    // 6. Epagri — só Santa Catarina.
    if (estado === 'Santa Catarina') {
      const epagriData = await fontes.consultar('Epagri/Cepa', origin, '/api/epagri-sc');
      if (epagriData?.boiGordo) produtosEncontrados.add('boi_gordo');
      if (epagriData?.vacaGorda) produtosEncontrados.add('vaca');
    }

    // 7. AIBA — só Bahia, grãos.
    if (estado === 'Bahia') {
      const aibaData = await fontes.consultar('AIBA', origin, '/api/aiba-ba');
      for (const row of (aibaData?.rows || [])) {
        const nome = String(row.produto || '').toLowerCase();
        if (/soja/.test(nome)) produtosEncontrados.add('soja');
        else if (/^milho$/.test(nome)) produtosEncontrados.add('milho');
        else if (/sorgo/.test(nome)) produtosEncontrados.add('sorgo');
        else if (/algod[ãa]o/.test(nome)) produtosEncontrados.add('algodao');
        else if (/caf[ée]/.test(nome)) produtosEncontrados.add('cafe');
        else if (/feij[ãa]o/.test(nome)) produtosEncontrados.add('feijao');
        else if (/arroz/.test(nome)) produtosEncontrados.add('arroz');
      }
    }

    const produtos = Array.from(produtosEncontrados).map(id => {
      const info = PRODUTO_ICONE[id] || { label: id, icone: '📦' };
      return { id, label: info.label, icone: info.icone };
    });

    const fontesComFalha = fontes.comFalha;
    return new Response(JSON.stringify({
      estado, produtos, total: produtos.length,
      fontesConsultadas: fontes.consultadas,
      fontesComFalha,
      fontesSemDadoAtual: fontes.semDadoAtual,
    }), {
      headers: {
        'Content-Type': 'application/json',
        // Com fonte que não respondeu, a lista pode estar incompleta: não
        // guarda. Fonte que respondeu "sem dado atual" não impede o cache.
        'Cache-Control': fontesComFalha.length > 0 ? 'no-store' : 'public, max-age=1800',
      },
    });
  } catch (error: any) {
    console.error('products-by-state error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao verificar produtos: ' + (error.message || String(error)) }), {
      status: 500, headers: { 'Content-Type': 'application/json' },
    });
  }
};
