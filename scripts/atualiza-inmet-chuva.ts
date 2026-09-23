/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Gera a chuva diária OBSERVADA por estação do INMET a partir dos
// arquivos anuais oficiais (https://portal.inmet.gov.br/dadoshistoricos),
// para o gráfico Clima x Preço.
//
// Uso: npx tsx scripts/atualiza-inmet-chuva.ts <pasta> <ano> [<ano>...]
//   <pasta>/<ano>/ contém os CSVs extraídos do <ano>.zip (em qualquer
//   subpasta). O workflow .github/workflows/inmet-chuva.yml baixa e
//   extrai; este script só lê.
//
// Saída (publicada pelo Cloudflare Pages como arquivo estático):
//   public/dados/inmet-chuva/<ano>/<codigo>.json  → ChuvaAnualEstacao
//   public/dados/inmet-chuva/estacoes.json        → índice das estações
//
// Por que fora do Cloudflare: cada ano tem centenas de CSVs horários
// (dezenas de MB compactados). Não cabe nos 10 ms de CPU do plano
// gratuito — mesmo motivo da planilha da Epagri.

import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lerCsvEstacaoInmet, chuvaDiariaDoAno, offsetDaUf, type EstacaoInmetArquivo, type ChuvaAnualEstacao } from '../shared/inmetHistorico';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SAIDA = join(RAIZ, 'public', 'dados', 'inmet-chuva');
const FONTE = 'INMET — Dados Históricos de estações automáticas (https://portal.inmet.gov.br/dadoshistoricos)';
// Menos estações que isso num ano = arquivo com formato diferente ou
// download incompleto. Melhor falhar (job vermelho) do que publicar um
// índice quase vazio por cima do bom.
const MINIMO_ESTACOES = 50;

interface EstacaoIndice extends EstacaoInmetArquivo { anos: number[] }
interface Indice {
  fonte: string;
  anos: Record<string, { ultimoDiaComDado: string | null; estacoes: number }>;
  estacoes: EstacaoIndice[];
}

async function listarCsvs(pasta: string): Promise<string[]> {
  const saida: string[] = [];
  for (const item of await readdir(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, item.name);
    if (item.isDirectory()) saida.push(...await listarCsvs(caminho));
    else if (/\.csv$/i.test(item.name)) saida.push(caminho);
  }
  return saida;
}

async function main() {
  const [pasta, ...anosTexto] = process.argv.slice(2);
  const anos = anosTexto.map(Number).filter(a => a >= 2000 && a <= 2100).sort((a, b) => b - a); // do mais novo ao mais velho
  if (!pasta || anos.length === 0) throw new Error('Uso: atualiza-inmet-chuva.ts <pasta> <ano> [<ano>...]');

  let indice: Indice = { fonte: FONTE, anos: {}, estacoes: [] };
  try { indice = JSON.parse(await readFile(join(SAIDA, 'estacoes.json'), 'utf8')); } catch { /* primeiro uso */ }
  const porCodigo = new Map(indice.estacoes.map(e => [e.codigo, e]));

  // O último dia local de dezembro termina às 03:00 UTC (04:00/05:00 no
  // oeste) de 1º de janeiro — que está no arquivo do ano SEGUINTE.
  // Processando do ano mais novo para o mais velho, guardamos essas
  // primeiras horas para completar o 31/12 do ano anterior.
  let inicioDoAnoSeguinte = new Map<string, Map<number, number>>();

  for (const ano of anos) {
    const csvs = await listarCsvs(join(pasta, String(ano)));
    const resultados: { estacao: EstacaoInmetArquivo; dados: ChuvaAnualEstacao }[] = [];
    const guardarParaAnoAnterior = new Map<string, Map<number, number>>();
    let ultimoDia: string | null = null;
    const limiteInicio = Date.UTC(ano, 0, 1, 6);

    for (const arquivo of csvs) {
      const lido = lerCsvEstacaoInmet((await readFile(arquivo)).toString('latin1'));
      if (!lido) { console.warn(`Ignorado (formato inesperado): ${arquivo}`); continue; }
      const { estacao, leituras } = lido;

      const primeiras = new Map<number, number>();
      for (const [t, mm] of leituras) if (t < limiteInicio) primeiras.set(t, mm);
      guardarParaAnoAnterior.set(estacao.codigo, primeiras);
      for (const [t, mm] of inicioDoAnoSeguinte.get(estacao.codigo) || []) leituras.set(t, mm);

      const chuva = chuvaDiariaDoAno(leituras, ano, offsetDaUf(estacao.uf));
      const ultimoIdx = chuva.reduce<number>((u, v, i) => (v != null ? i : u), -1);
      if (ultimoIdx < 0) continue; // estação sem nenhum dia completo no ano
      const diaFinal = new Date(Date.UTC(ano, 0, 1) + ultimoIdx * 86400000).toISOString().slice(0, 10);
      if (!ultimoDia || diaFinal > ultimoDia) ultimoDia = diaFinal;
      resultados.push({ estacao, dados: { codigo: estacao.codigo, ano, inicio: `${ano}-01-01`, chuva } });
    }

    if (resultados.length < MINIMO_ESTACOES) {
      throw new Error(`${ano}: só ${resultados.length} estações lidas de ${csvs.length} arquivos — formato mudou ou download incompleto. Nada foi gravado para este ano.`);
    }

    const pastaAno = join(SAIDA, String(ano));
    await rm(pastaAno, { recursive: true, force: true });
    await mkdir(pastaAno, { recursive: true });
    for (const e of porCodigo.values()) e.anos = e.anos.filter(a => a !== ano);
    for (const { estacao, dados } of resultados) {
      await writeFile(join(pastaAno, `${estacao.codigo}.json`), JSON.stringify(dados));
      const atual = porCodigo.get(estacao.codigo);
      // Nome/coordenadas do ano mais novo processado prevalecem.
      porCodigo.set(estacao.codigo, { ...estacao, ...(atual && ano < Math.max(...atual.anos, 0) ? { nome: atual.nome, uf: atual.uf, lat: atual.lat, lon: atual.lon } : {}), anos: [...(atual?.anos || []), ano] });
    }
    indice.anos[String(ano)] = { ultimoDiaComDado: ultimoDia, estacoes: resultados.length };
    console.log(`${ano}: ${resultados.length} estações gravadas (de ${csvs.length} arquivos); último dia com dado: ${ultimoDia}.`);
    inicioDoAnoSeguinte = guardarParaAnoAnterior;
  }

  indice.estacoes = [...porCodigo.values()]
    .filter(e => e.anos.length > 0)
    .map(e => ({ ...e, anos: [...new Set(e.anos)].sort() }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo));
  indice.fonte = FONTE;
  // Sem data de geração no índice: ela mudaria a cada execução e faria
  // um commit por semana mesmo sem dado novo do INMET.
  delete (indice as any).geradoEm;
  await mkdir(SAIDA, { recursive: true });
  await writeFile(join(SAIDA, 'estacoes.json'), JSON.stringify(indice));
  console.log(`Índice: ${indice.estacoes.length} estações.`);
}

main().catch(e => { console.error(e?.message || e); process.exit(1); });
