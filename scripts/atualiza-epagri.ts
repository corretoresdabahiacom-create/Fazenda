/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Baixa a planilha da Epagri/Cepa e grava os preços do dia mais recente
// em public/dados/epagri-sc.json.
//
// POR QUE ISTO EXISTE, e não roda dentro do app:
// a planilha é o histórico DIÁRIO de 2020 em diante, 4,89 MB compactados
// (medido em 22/09/2026), e a fonte não publica nenhum arquivo só com os
// dias recentes. Descompactar e varrer esse XML não cabe no orçamento do
// Cloudflare Workers — 10 ms de CPU por requisição no plano gratuito,
// tanto para requisição HTTP quanto para tarefa agendada. Em produção o
// endpoint devolvia HTTP 503 "error code: 1102", que é a plataforma
// matando o processo.
//
// Aqui roda num executor do GitHub Actions, que não tem esse limite. O
// resultado é um JSON pequeno que entra no repositório, o Cloudflare
// Pages publica sozinho no deploy, e /api/epagri-sc só lê o arquivo
// pronto — isso sim cabe em 10 ms.
//
// O leitor de planilha reaproveitado aqui (_xlsxLite + parseWorkbook) é
// exatamente o mesmo que os testes do projeto cobrem. Nada é duplicado.

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseWorkbook, maisRecente, XLSX_URL, BROWSER_UA,
} from '../functions/api/_epagriPlanilha';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DESTINO = resolve(RAIZ, 'public/dados/epagri-sc.json');

// Produtos que o app mostra para Santa Catarina.
const PRODUTOS = [
  { chave: 'boiGordo', padrao: /boi\s*gordo/i },
  { chave: 'vacaGorda', padrao: /vaca\s*gorda/i },
] as const;


async function main(): Promise<void> {
  const diagnostico: string[] = [];

  console.log(`Baixando ${XLSX_URL}`);
  const res = await fetch(XLSX_URL, { headers: { 'User-Agent': BROWSER_UA } });
  if (!res.ok) throw new Error(`A fonte respondeu HTTP ${res.status}.`);

  const buffer = await res.arrayBuffer();
  console.log(`Arquivo: ${(buffer.byteLength / 1048576).toFixed(2)} MB`);

  const { rows, sheetNames, headers } = parseWorkbook(buffer, diagnostico);
  diagnostico.forEach(l => console.log('  ' + l));

  if (rows.length === 0) {
    // Falhar alto é proposital: o job fica vermelho no GitHub e o JSON
    // anterior continua no ar, com a data antiga aparecendo na tela. É
    // melhor que gravar um arquivo vazio, que apagaria o preço de SC sem
    // ninguém perceber.
    throw new Error(
      'Nenhum preço extraído da planilha — a estrutura mudou. ' +
      `Abas: ${sheetNames.join(', ')}. Cabeçalho lido: ${headers.join(' | ')}`,
    );
  }

  const saida: Record<string, unknown> = {
    sourceUrl: XLSX_URL,
    geradoEm: new Date().toISOString(),
    totalLinhasEncontradas: rows.length,
    abas: sheetNames,
    cabecalho: headers,
  };

  for (const { chave, padrao } of PRODUTOS) {
    const encontrado = maisRecente(rows.filter(r => padrao.test(r.produto)));
    // A planilha não tem coluna de unidade. Só grava a unidade quando o
    // próprio nome do produto a informa; senão fica null e a tela diz isso.
    saida[chave] = encontrado
      ? { ...encontrado, unidade: /arroba|@/i.test(encontrado.produto) ? '@' : /\bkg\b|quilo/i.test(encontrado.produto) ? 'kg' : null }
      : null;
    console.log(`${chave}: ${encontrado ? `${encontrado.preco} em ${encontrado.data} (${encontrado.praca ?? 'sem praça'})` : 'não encontrado'}`);
  }

  if (!PRODUTOS.some(p => saida[p.chave])) {
    throw new Error('A planilha foi lida, mas não trouxe nem Boi Gordo nem Vaca Gorda.');
  }

  await mkdir(dirname(DESTINO), { recursive: true });
  // Com quebra de linha no fim e chaves estáveis, pra o diff do commit
  // diário mostrar só o que mudou de verdade.
  await writeFile(DESTINO, JSON.stringify(saida, null, 2) + '\n', 'utf8');
  console.log(`Gravado em ${DESTINO}`);
}

main().catch((erro: unknown) => {
  console.error('FALHOU:', erro instanceof Error ? erro.message : String(erro));
  process.exit(1);
});
