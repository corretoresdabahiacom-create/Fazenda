// Endpoint do gráfico Clima x Preço (tela Cotações).
//
// O que entra no gráfico — e SÓ isso:
//
// CLIMA (chuva diária, mm)
//   1. INMET — estação automática mais próxima (até 150 km) com dado,
//      chuva OBSERVADA. Vem dos arquivos anuais oficiais do INMET
//      (portal.inmet.gov.br/dadoshistoricos, sem token), resumidos por
//      .github/workflows/inmet-chuva.yml em public/dados/inmet-chuva/.
//      O INMET publica esses arquivos com cerca de um mês de atraso.
//      Com INMET_TOKEN configurado, a API de estações completa os dias
//      recentes da MESMA estação. Um dia só é usado com as 24 leituras
//      horárias válidas; dia incompleto não vira total "baixo".
//   2. Open-Meteo — reanálise ERA5 (archive-api) para dias antigos e
//      modelo recente (forecast-api com past_days) para os últimos dias.
//      Vai LADO A LADO com o INMET (não preenche buraco dele): a pessoa
//      vê a medição e a estimativa e compara.
//   3. Dias de hoje em diante são PREVISÃO do Open-Meteo e saem num
//      campo separado (chuvaPrevistaMm), nunca misturados com o
//      observado.
//   O nome "INMET" só aparece na fonte se pelo menos um dia veio dele.
//
// PREÇO — só série oficial, sem preencher buraco:
//   1. CONAB — pesquisa de preços por UF (arquivo público do Portal de
//      Informações da CONAB) do estado escolhido.
//   2. IPEADATA (Ipea, governo federal) — série histórica quando a CONAB
//      não tem o produto/estado. Se a série for de outro estado, o
//      aviso diz qual.
//   Antes o gráfico misturava na mesma linha: o histórico gravado a
//   partir de sites privados, o "preço ao vivo" do primeiro resultado de
//   /api/quotes (qualquer fonte, qualquer estado) e o preço de um
//   contrato futuro B3 repetido nos 16 dias seguintes como se fosse o
//   preço daqueles dias. Nada disso é série oficial; saiu.
//   Ponto semanal fica só na data publicada (a linha liga os pontos);
//   ponto mensal (média do mês) vale para os dias daquele mês.

import { buscarHistoricoIpea } from './_ipeaHistorico';
import { buscarHistoricoConab } from './_conabPrecos';
import { unidadeCanonica } from './_marketQuote';

interface Env { INMET_TOKEN?: string }

interface ChartPoint {
  label: string;               // "Jan/2026" ou "09/09"
  data: string;                // ISO do dia (ou dia 1 do mês, se agregado)
  // As duas fontes vão LADO A LADO, sem uma preencher a outra: a pessoa
  // compara a medição da estação com a estimativa do modelo.
  chuvaInmetMm: number | null;     // medida em estação do INMET (passado)
  chuvaOpenMeteoMm: number | null; // estimativa Open-Meteo, ERA5/modelo (passado)
  chuvaPrevistaMm: number | null;  // previsão Open-Meteo (hoje em diante)
  preco: number | null;
}

const DIA_MS = 86400000;

// "Hoje" no fuso de Brasília. toISOString() usa UTC e, depois das 21h,
// já devolve o dia seguinte.
// Fuso de reserva para somar as horas do INMET quando o Open-Meteo não
// informar o do local. Sem horário de verão desde 2019.
const OFFSET_SEG_POR_ESTADO: Record<string, number> = {
  'Acre': -5 * 3600, 'Amazonas': -4 * 3600, 'Mato Grosso': -4 * 3600, 'Mato Grosso do Sul': -4 * 3600,
  'Rondônia': -4 * 3600, 'Roraima': -4 * 3600,
};

function hojeBrasilia(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}
function somarDias(iso: string, dias: number): string {
  return new Date(new Date(iso + 'T00:00:00Z').getTime() + dias * DIA_MS).toISOString().slice(0, 10);
}
function isoValido(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
}


// Coordenadas das capitais — usadas quando o usuário escolhe só o
// ESTADO, sem cidade específica. Dado geográfico fixo (não muda), o
// que evita depender de uma busca por nome que pode errar feio.
//
// BUG REAL E GRAVE CORRIGIDO: antes buscávamos o nome do estado na API
// de geocodificação e pegávamos o primeiro resultado, sem conferir
// nada. Resultado observado em produção: escolher "Mato Grosso"
// retornava a CIDADE de Mato Grosso, na PARAÍBA (que existe!), e o
// gráfico mostrava a chuva do sertão nordestino como se fosse do
// Centro-Oeste — dado completamente errado, sem nenhum aviso.
const CAPITAIS: Record<string, { lat: number; lon: number; nome: string }> = {
  'Acre': { lat: -9.97, lon: -67.81, nome: 'Rio Branco' },
  'Alagoas': { lat: -9.67, lon: -35.74, nome: 'Maceió' },
  'Amapá': { lat: 0.03, lon: -51.07, nome: 'Macapá' },
  'Amazonas': { lat: -3.12, lon: -60.02, nome: 'Manaus' },
  'Bahia': { lat: -12.97, lon: -38.50, nome: 'Salvador' },
  'Ceará': { lat: -3.72, lon: -38.54, nome: 'Fortaleza' },
  'Distrito Federal': { lat: -15.78, lon: -47.93, nome: 'Brasília' },
  'Espírito Santo': { lat: -20.32, lon: -40.34, nome: 'Vitória' },
  'Goiás': { lat: -16.69, lon: -49.26, nome: 'Goiânia' },
  'Maranhão': { lat: -2.53, lon: -44.30, nome: 'São Luís' },
  'Mato Grosso': { lat: -15.60, lon: -56.10, nome: 'Cuiabá' },
  'Mato Grosso do Sul': { lat: -20.44, lon: -54.65, nome: 'Campo Grande' },
  'Minas Gerais': { lat: -19.92, lon: -43.94, nome: 'Belo Horizonte' },
  'Pará': { lat: -1.46, lon: -48.50, nome: 'Belém' },
  'Paraíba': { lat: -7.12, lon: -34.88, nome: 'João Pessoa' },
  'Paraná': { lat: -25.43, lon: -49.27, nome: 'Curitiba' },
  'Pernambuco': { lat: -8.05, lon: -34.88, nome: 'Recife' },
  'Piauí': { lat: -5.09, lon: -42.80, nome: 'Teresina' },
  'Rio de Janeiro': { lat: -22.91, lon: -43.17, nome: 'Rio de Janeiro' },
  'Rio Grande do Norte': { lat: -5.79, lon: -35.21, nome: 'Natal' },
  'Rio Grande do Sul': { lat: -30.03, lon: -51.23, nome: 'Porto Alegre' },
  'Rondônia': { lat: -8.76, lon: -63.90, nome: 'Porto Velho' },
  'Roraima': { lat: 2.82, lon: -60.67, nome: 'Boa Vista' },
  'Santa Catarina': { lat: -27.59, lon: -48.55, nome: 'Florianópolis' },
  'São Paulo': { lat: -23.55, lon: -46.63, nome: 'São Paulo' },
  'Sergipe': { lat: -10.95, lon: -37.07, nome: 'Aracaju' },
  'Tocantins': { lat: -10.18, lon: -48.33, nome: 'Palmas' },
};

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

async function geocodificar(cidade: string, estado: string): Promise<{ lat: number; lon: number; nomeEncontrado: string } | null> {
  // Caso 1: sem cidade específica — usa a capital do estado direto, sem
  // busca nenhuma. Zero risco de pegar uma cidade homônima em outro
  // estado, que é exatamente o bug que aconteceu.
  if (!cidade && estado && CAPITAIS[estado]) {
    const cap = CAPITAIS[estado];
    return { lat: cap.lat, lon: cap.lon, nomeEncontrado: `${cap.nome}, ${estado} (capital — referência do estado)` };
  }

  // Caso 2: cidade específica — busca por nome, mas AGORA valida que o
  // resultado está mesmo no estado pedido. Pede vários resultados
  // (count=10) justamente pra poder escolher o certo entre homônimos.
  const query = cidade || estado;
  if (!query) return null;
  try {
    const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&country=BR&count=10&language=pt`);
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    const resultados: any[] = data?.results || [];
    if (resultados.length === 0) {
      // Não achou a cidade — cai pra capital do estado, avisando que é
      // aproximação, em vez de devolver um lugar errado em silêncio.
      if (estado && CAPITAIS[estado]) {
        const cap = CAPITAIS[estado];
        return { lat: cap.lat, lon: cap.lon, nomeEncontrado: `${cap.nome}, ${estado} (cidade "${cidade}" não localizada — usando a capital)` };
      }
      return null;
    }

    // Se um estado foi informado, só aceita resultado DENTRO dele.
    if (estado) {
      const estadoNorm = normalizar(estado);
      const noEstadoCerto = resultados.find(r => r.admin1 && normalizar(r.admin1) === estadoNorm);
      if (noEstadoCerto) {
        return { lat: noEstadoCerto.latitude, lon: noEstadoCerto.longitude, nomeEncontrado: `${noEstadoCerto.name}, ${noEstadoCerto.admin1}` };
      }
      // Nenhum resultado no estado pedido — usa a capital em vez de
      // aceitar uma cidade homônima de outro estado.
      if (CAPITAIS[estado]) {
        const cap = CAPITAIS[estado];
        return { lat: cap.lat, lon: cap.lon, nomeEncontrado: `${cap.nome}, ${estado} ("${cidade}" não encontrada nesse estado — usando a capital)` };
      }
      return null;
    }

    const primeiro = resultados[0];
    return { lat: primeiro.latitude, lon: primeiro.longitude, nomeEncontrado: `${primeiro.name}${primeiro.admin1 ? ', ' + primeiro.admin1 : ''}` };
  } catch {
    return null;
  }
}


// Chuva diária do Open-Meteo. O archive-api (ERA5) tem atraso de ~5
// dias; os últimos dias e a previsão vêm do forecast-api (past_days +
// forecast_days). Valor null da API é "sem dado" — nunca vira 0 mm.
async function buscarChuvaOpenMeteo(lat: number, lon: number, dataInicio: string, dataFim: string, hoje: string): Promise<{ porDia: Record<string, number>; utcOffsetSeg: number | null }> {
  const porDia: Record<string, number> = {};
  let utcOffsetSeg: number | null = null;
  const limiteArquivo = somarDias(hoje, -6);

  const guardar = (data: any, filtro?: (d: string) => boolean) => {
    const datas: string[] = data?.daily?.time || [];
    const chuva: (number | null)[] = data?.daily?.precipitation_sum || [];
    if (typeof data?.utc_offset_seconds === 'number') utcOffsetSeg = data.utc_offset_seconds;
    datas.forEach((d, i) => {
      const v = chuva[i];
      if (typeof v === 'number' && isFinite(v) && v >= 0 && (!filtro || filtro(d))) porDia[d] = v;
    });
  };

  if (dataInicio < limiteArquivo) {
    const fimArquivo = dataFim < limiteArquivo ? dataFim : somarDias(limiteArquivo, -1);
    try {
      const res = await fetch(`https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${dataInicio}&end_date=${fimArquivo}&daily=precipitation_sum&timezone=auto`);
      if (res.ok) guardar(await res.json());
    } catch { /* segue sem esse trecho */ }
  }

  if (dataFim >= limiteArquivo) {
    const diasPassados = Math.min(92, Math.max(0, Math.round((new Date(hoje).getTime() - new Date(dataInicio < limiteArquivo ? limiteArquivo : dataInicio).getTime()) / DIA_MS)));
    const diasFuturos = dataFim >= hoje ? Math.min(16, Math.round((new Date(dataFim).getTime() - new Date(hoje).getTime()) / DIA_MS) + 1) : 1;
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&daily=precipitation_sum&timezone=auto&past_days=${diasPassados}&forecast_days=${diasFuturos}`);
      if (res.ok) guardar(await res.json(), d => d >= dataInicio && d <= dataFim && (d >= limiteArquivo || porDia[d] == null));
    } catch { /* segue sem esse trecho */ }
  }
  return { porDia, utcOffsetSeg };
}

// ============================================================
// INMET — Instituto Nacional de Meteorologia. Dados REAIS de estação
// terrestre (não modelo numérico como o Open-Meteo), preferíveis pra
// datas passadas quando uma estação próxima tiver leitura válida.
//
// Descoberto por pesquisa (a API não tem documentação oficial em
// formato OpenAPI): endpoint /estacoes/T lista as estações automáticas
// (código, nome, UF, latitude, longitude); /estacao/{inicio}/{fim}/
// {codigo} devolve leituras HORÁRIAS (campo CHUVA em mm, "9999" ou
// null quando o sensor falhou). A API RECUSA período maior que 6
// meses numa chamada só — por isso quebramos em janelas de 180 dias.
// ============================================================

interface EstacaoInmet { codigo: string; nome: string; lat: number; lon: number }

let cacheEstacoesInmet: EstacaoInmet[] | null = null;

async function listarEstacoesInmet(): Promise<EstacaoInmet[]> {
  if (cacheEstacoesInmet) return cacheEstacoesInmet;
  try {
    const res = await fetch('https://apitempo.inmet.gov.br/estacoes/T');
    if (!res.ok) return [];
    const data = (await res.json()) as any[];
    cacheEstacoesInmet = data
      // Estação em pane ou desativada não tem leitura: escolhê-la como
      // "mais próxima" deixaria o INMET sempre vazio naquele local.
      .filter(e => !/pane|desativ|inativ/i.test(String(e?.CD_SITUACAO || '')))
      .map(e => ({
        codigo: String(e.CD_ESTACAO || '').trim(),
        nome: String(e.DC_NOME || ''),
        lat: Number(e.VL_LATITUDE),
        lon: Number(e.VL_LONGITUDE),
      }))
      .filter(e => e.codigo && !isNaN(e.lat) && !isNaN(e.lon));
    return cacheEstacoesInmet;
  } catch {
    return [];
  }
}

function distanciaKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function estacaoInmetMaisProxima(lat: number, lon: number): Promise<{ codigo: string; nome: string; distanciaKm: number } | null> {
  const estacoes = await listarEstacoesInmet();
  if (estacoes.length === 0) return null;
  let melhor: EstacaoInmet | null = null;
  let menorDist = Infinity;
  for (const e of estacoes) {
    const d = distanciaKm(lat, lon, e.lat, e.lon);
    if (d < menorDist) { menorDist = d; melhor = e; }
  }
  // Estação a mais de 150km não é confiável como representante do
  // clima local — melhor não usar do que usar uma referência distante
  // demais sem avisar.
  if (!melhor || menorDist > 150) return null;
  return { codigo: melhor.codigo, nome: melhor.nome, distanciaKm: Math.round(menorDist) };
}

function partirEmJanelasDe180Dias(inicio: string, fim: string): { inicio: string; fim: string }[] {
  const janelas: { inicio: string; fim: string }[] = [];
  let cursor = new Date(inicio + 'T00:00:00');
  const fimData = new Date(fim + 'T00:00:00');
  while (cursor <= fimData) {
    const fimJanela = new Date(Math.min(cursor.getTime() + 179 * 86400000, fimData.getTime()));
    janelas.push({ inicio: cursor.toISOString().slice(0, 10), fim: fimJanela.toISOString().slice(0, 10) });
    cursor = new Date(fimJanela.getTime() + 86400000);
  }
  return janelas;
}


// Chuva OBSERVADA do INMET, somando as leituras horárias por dia LOCAL.
// DT_MEDICAO/HR_MEDICAO vêm em UTC; sem converter, o "dia" terminaria
// às 21h de Brasília. Só entra dia com as 24 leituras válidas ("9999",
// null ou vazio = sensor sem leitura) — dia incompleto fica para o
// Open-Meteo, em vez de aparecer com chuva a menos.
//
// Só com a variável INMET_TOKEN configurada no Cloudflare (a API de
// estações pede token). Serve para completar os dias recentes que os
// arquivos anuais ainda não trazem.
async function buscarChuvaInmet(env: Env, lat: number, lon: number, dataInicio: string, dataFimPassado: string, utcOffsetSeg: number): Promise<{ porDia: Record<string, number>; estacao: string | null; codigo: string | null }> {
  const token = (env.INMET_TOKEN || '').trim();
  // Sem token a API de estações não responde: nem tenta (economiza
  // requisições). Os arquivos oficiais cobrem o histórico.
  if (!token || dataFimPassado < dataInicio) return { porDia: {}, estacao: null, codigo: null };
  const estacao = await estacaoInmetMaisProxima(lat, lon);
  if (!estacao) return { porDia: {}, estacao: null, codigo: null };

  const soma: Record<string, number> = {};
  const leiturasValidas: Record<string, number> = {};
  // Janela de 1 dia a mais no fim: a última hora local do dia cai no dia
  // seguinte em UTC.
  for (const janela of partirEmJanelasDe180Dias(dataInicio, somarDias(dataFimPassado, 1))) {
    const url = `https://apitempo.inmet.gov.br/token/estacao/${janela.inicio}/${janela.fim}/${estacao.codigo}/${encodeURIComponent(token)}`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const leituras = (await res.json().catch(() => null)) as any[];
      if (!Array.isArray(leituras)) continue;
      for (const l of leituras) {
        const dia = String(l?.DT_MEDICAO || '').slice(0, 10);
        const hora = String(l?.HR_MEDICAO || '').padStart(4, '0');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^\d{4}$/.test(hora)) continue;
        const bruto = l?.CHUVA;
        if (bruto == null || bruto === '' || String(bruto) === '9999') continue;
        const mm = Number(bruto);
        if (!isFinite(mm) || mm < 0) continue;
        const instanteUtc = Date.parse(`${dia}T${hora.slice(0, 2)}:${hora.slice(2)}:00Z`);
        if (isNaN(instanteUtc)) continue;
        // CHUVA de HH:00 é o acumulado da hora anterior: 1 ms antes cai
        // no dia certo (a leitura de 00:00 local fecha o dia anterior).
        const diaLocal = new Date(instanteUtc + utcOffsetSeg * 1000 - 1).toISOString().slice(0, 10);
        soma[diaLocal] = (soma[diaLocal] || 0) + mm;
        leiturasValidas[diaLocal] = (leiturasValidas[diaLocal] || 0) + 1;
      }
    } catch { /* essa janela falhou; segue */ }
  }

  const porDia: Record<string, number> = {};
  for (const [dia, n] of Object.entries(leiturasValidas)) {
    if (n >= 24 && dia >= dataInicio && dia <= dataFimPassado) porDia[dia] = soma[dia];
  }
  return { porDia, estacao: `${estacao.nome} (${estacao.codigo}, a ${estacao.distanciaKm} km)`, codigo: estacao.codigo };
}

// Lê um JSON publicado em public/. O _redirects do app devolve o
// index.html com HTTP 200 para caminho inexistente — por isso confere o
// tipo do conteúdo antes de confiar.
async function lerJsonEstatico(origin: string, caminho: string): Promise<any | null> {
  try {
    const res = await fetch(new URL(caminho, origin).toString(), { headers: { Accept: 'application/json' } });
    if (!res.ok || !/json/i.test(res.headers.get('content-type') || '')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

interface ChuvaInmet { porDia: Record<string, number>; estacao: string | null; codigo: string | null; publicadoAte: string | null }

// Chuva observada dos arquivos oficiais do INMET já resumidos no
// repositório. Tenta a estação mais próxima (até 150 km) que tenha dado
// no período; se ela não tiver nenhum dia completo, a segunda mais
// próxima.
async function buscarChuvaInmetArquivos(origin: string, lat: number, lon: number, dataInicio: string, dataFimPassado: string): Promise<ChuvaInmet> {
  const vazio: ChuvaInmet = { porDia: {}, estacao: null, codigo: null, publicadoAte: null };
  if (dataFimPassado < dataInicio) return vazio;
  const indice = await lerJsonEstatico(origin, '/dados/inmet-chuva/estacoes.json');
  if (!indice || !Array.isArray(indice.estacoes)) return vazio;

  const anoIni = Number(dataInicio.slice(0, 4)), anoFim = Number(dataFimPassado.slice(0, 4));
  const candidatas = (indice.estacoes as any[])
    .filter(e => typeof e?.codigo === 'string' && isFinite(e.lat) && isFinite(e.lon) && Array.isArray(e.anos)
      && e.anos.some((a: number) => a >= anoIni && a <= anoFim))
    .map(e => ({ e, km: distanciaKm(lat, lon, e.lat, e.lon) }))
    .filter(c => c.km <= 150)
    .sort((a, b) => a.km - b.km)
    .slice(0, 2);

  for (const { e, km } of candidatas) {
    const porDia: Record<string, number> = {};
    for (let ano = anoIni; ano <= anoFim; ano++) {
      if (!e.anos.includes(ano) || !/^[A-Z]\d{3}$/.test(e.codigo)) continue;
      const arq = await lerJsonEstatico(origin, `/dados/inmet-chuva/${ano}/${e.codigo}.json`);
      if (!arq || !Array.isArray(arq.chuva) || arq.inicio !== `${ano}-01-01`) continue;
      arq.chuva.forEach((mm: unknown, i: number) => {
        if (typeof mm !== 'number' || !isFinite(mm) || mm < 0) return;
        const dia = somarDias(arq.inicio, i);
        if (dia >= dataInicio && dia <= dataFimPassado) porDia[dia] = mm;
      });
    }
    if (Object.keys(porDia).length > 0) {
      const publicados = Object.values(indice.anos || {}).map((a: any) => a?.ultimoDiaComDado).filter(Boolean).sort();
      return {
        porDia,
        estacao: `${e.nome}/${e.uf} (${e.codigo}, a ${Math.round(km)} km)`,
        codigo: e.codigo,
        publicadoAte: publicados.length ? publicados[publicados.length - 1] : null,
      };
    }
  }
  return vazio;
}

interface SeriePreco {
  pontos: { data: string; preco: number }[];
  /** mensal = média do mês (vale para o mês todo); pontual = só na data publicada. */
  periodicidade: 'mensal' | 'pontual';
  /** Como a fonte descreve a periodicidade (ex.: "semanal", "Diária"). */
  periodicidadeTexto: string;
  fonte: string;
  unidade: string | null;
  avisos: string[];
}

function gerarDatasNoIntervalo(inicio: string, fim: string): string[] {
  const datas: string[] = [];
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) datas.push(d);
  return datas;
}

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const json = (status: number, corpo: unknown, cache = false) => new Response(JSON.stringify(corpo), {
  status, headers: { 'Content-Type': 'application/json', ...(cache ? { 'Cache-Control': 'public, max-age=3600' } : {}) },
});

export const onRequestGet: PagesFunction<Env> = async (context) => {
  try {
    const url = new URL(context.request.url);
    const produto = url.searchParams.get('produto') || 'boi_gordo';
    const estado = url.searchParams.get('estado') || '';
    const cidade = url.searchParams.get('cidade') || '';
    const hoje = hojeBrasilia();
    const dataInicio = url.searchParams.get('inicio') || `${hoje.slice(0, 4)}-01-01`;
    let dataFim = url.searchParams.get('fim') || hoje;

    if (!estado && !cidade) return json(400, { error: 'Informe ao menos um estado ou cidade.' });
    if (!isoValido(dataInicio) || !isoValido(dataFim)) return json(400, { error: 'Datas inválidas. Use o formato AAAA-MM-DD.' });
    // A previsão do Open-Meteo vai até 16 dias; depois disso não há dado.
    const fimMaximo = somarDias(hoje, 15);
    if (dataFim > fimMaximo) dataFim = fimMaximo;
    if (dataInicio > dataFim) return json(400, { error: 'A data inicial é depois da final.' });
    if ((new Date(dataFim).getTime() - new Date(dataInicio).getTime()) / DIA_MS > 3 * 366) {
      return json(400, { error: 'Período longo demais. Escolha até 3 anos.' });
    }

    const local = await geocodificar(cidade, estado);
    if (!local) return json(404, { error: `Não foi possível localizar "${cidade || estado}" pra buscar o clima.` });

    const ontem = somarDias(hoje, -1);
    const fimPassado = dataFim < hoje ? dataFim : ontem;

    const chuvaOmP = buscarChuvaOpenMeteo(local.lat, local.lon, dataInicio, dataFim, hoje);
    const chuvaInmetP: Promise<ChuvaInmet> = chuvaOmP.then(async om => {
      const arquivos = await buscarChuvaInmetArquivos(url.origin, local.lat, local.lon, dataInicio, fimPassado);
      const api = await buscarChuvaInmet(context.env, local.lat, local.lon, dataInicio, fimPassado, om.utcOffsetSeg ?? OFFSET_SEG_POR_ESTADO[estado] ?? -3 * 3600);
      if (!arquivos.codigo) return { ...api, publicadoAte: null };
      // A API só completa dias da MESMA estação: misturar duas estações
      // numa série daria saltos que não são do clima.
      if (api.codigo === arquivos.codigo) return { ...arquivos, porDia: { ...api.porDia, ...arquivos.porDia } };
      return arquivos;
    });

    const [chuvaOm, chuvaInmet, historicoConab, historicoIpea] = await Promise.all([
      chuvaOmP,
      chuvaInmetP,
      estado ? buscarHistoricoConab(produto, estado, dataInicio, dataFim) : Promise.resolve(null),
      buscarHistoricoIpea(produto, dataInicio, dataFim, estado),
    ]);

    // ---------- clima ----------
    // Passado: INMET e Open-Meteo separados. Hoje em diante: só previsão.
    const chuvaInmetDia: Record<string, number> = {};
    const chuvaOmDia: Record<string, number> = {};
    const chuvaPrevista: Record<string, number> = {};
    for (const d of gerarDatasNoIntervalo(dataInicio, dataFim)) {
      if (d >= hoje) {
        if (chuvaOm.porDia[d] != null) chuvaPrevista[d] = chuvaOm.porDia[d];
        continue;
      }
      if (chuvaInmet.porDia[d] != null) chuvaInmetDia[d] = chuvaInmet.porDia[d];
      if (chuvaOm.porDia[d] != null) chuvaOmDia[d] = chuvaOm.porDia[d];
    }
    // Dias que de fato aparecem no gráfico, por fonte (preenchido abaixo).
    // A legenda só cita a fonte que forneceu algum desses dias.
    let diasInmet = 0, diasOpenMeteo = 0, diasPrevisao = 0;

    // ---------- preço (só série oficial) ----------
    let serie: SeriePreco | null = null;
    if (historicoConab && historicoConab.pontos.length > 0) {
      serie = {
        pontos: historicoConab.pontos,
        periodicidade: /semanal/i.test(historicoConab.urlUsada || '') ? 'pontual' : 'mensal',
        periodicidadeTexto: /semanal/i.test(historicoConab.urlUsada || '') ? 'semanal' : 'mensal',
        fonte: `CONAB — preços ${/semanal/i.test(historicoConab.urlUsada || '') ? 'semanais' : 'mensais'} em ${estado}${historicoConab.produtoEncontrado ? ` ("${historicoConab.produtoEncontrado}")` : ''}`,
        unidade: historicoConab.unidade,
        avisos: historicoConab.aviso ? [historicoConab.aviso] : [],
      };
    } else if (historicoIpea.pontos.length > 0 && historicoIpea.serie) {
      serie = {
        pontos: historicoIpea.pontos,
        // O IPEADATA pode cair numa série diária ou anual: só a mensal é
        // espalhada pelo mês; as outras ficam na data de cada valor.
        periodicidade: /mensal/i.test(historicoIpea.serie.periodicidade || '') ? 'mensal' : 'pontual',
        periodicidadeTexto: (historicoIpea.serie.periodicidade || 'não informada').toLowerCase(),
        fonte: `${historicoIpea.serie.fonte} via IPEADATA ("${historicoIpea.serie.nome}")`,
        unidade: historicoIpea.serie.unidade,
        avisos: [
          ...(historicoConab?.aviso ? [`CONAB: ${historicoConab.aviso}`] : []),
          ...(historicoIpea.aviso ? [historicoIpea.aviso] : []),
        ],
      };
    }
    let unidadePreco: string | null = serie?.unidade ? unidadeCanonica(serie.unidade) : null;
    if (unidadePreco?.endsWith('/?')) unidadePreco = null;

    const precoPorDia = new Map<string, number>();
    if (serie) {
      for (const p of [...serie.pontos].sort((a, b) => a.data.localeCompare(b.data))) {
        if (serie.periodicidade === 'mensal') {
          // Média do mês: vale para os dias daquele mês (até hoje).
          const [ano, mes] = p.data.split('-');
          const diasNoMes = new Date(Date.UTC(Number(ano), Number(mes), 0)).getUTCDate();
          for (let d = 1; d <= diasNoMes; d++) {
            const dia = `${ano}-${mes}-${String(d).padStart(2, '0')}`;
            if (dia >= dataInicio && dia <= dataFim && dia <= hoje) precoPorDia.set(dia, p.preco);
          }
        } else if (p.data >= dataInicio && p.data <= dataFim) {
          precoPorDia.set(p.data, p.preco);
        }
      }
    }

    // ---------- pontos ----------
    const todasDatas = gerarDatasNoIntervalo(dataInicio, dataFim);
    const agruparPorMes = todasDatas.length > 31;
    const pontos: ChartPoint[] = [];
    const mesesIncompletos: string[] = [];

    const r1 = (v: number) => Number(v.toFixed(1));
    if (agruparPorMes) {
      const porMes = new Map<string, string[]>();
      for (const d of todasDatas) {
        const k = d.slice(0, 7);
        if (!porMes.has(k)) porMes.set(k, []);
        porMes.get(k)!.push(d);
      }
      // Total do mês de cada fonte só com TODOS os dias passados daquele
      // mês cobertos POR ELA. Total parcial pareceria um mês seco.
      // Previsão não entra no total mensal.
      const totalDoMes = (passados: string[], fonte: Record<string, number>, nome: string, rotulo: string): number | null => {
        const cobertos = passados.filter(d => fonte[d] != null);
        if (passados.length > 0 && cobertos.length === passados.length) {
          if (nome === 'INMET') diasInmet += cobertos.length; else diasOpenMeteo += cobertos.length;
          return r1(cobertos.reduce((soma, d) => soma + fonte[d], 0));
        }
        if (cobertos.length > 0) mesesIncompletos.push(`${nome} em ${rotulo} (${cobertos.length} de ${passados.length} dias)`);
        return null;
      };
      for (const [chave, dias] of [...porMes.entries()].sort()) {
        const [ano, mes] = chave.split('-');
        const rotulo = `${MESES[Number(mes) - 1]}/${ano}`;
        const passados = dias.filter(d => d < hoje);
        const precos = dias.filter(d => precoPorDia.has(d)).map(d => precoPorDia.get(d)!);
        const parcial = dias[0] !== `${chave}-01` || passados.length < new Date(Date.UTC(Number(ano), Number(mes), 0)).getUTCDate();
        pontos.push({
          label: `${rotulo}${parcial && passados.length > 0 ? '*' : ''}`,
          data: `${chave}-01`,
          chuvaInmetMm: totalDoMes(passados, chuvaInmetDia, 'INMET', rotulo),
          chuvaOpenMeteoMm: totalDoMes(passados, chuvaOmDia, 'Open-Meteo', rotulo),
          chuvaPrevistaMm: null,
          preco: precos.length > 0 ? Number((precos.reduce((a, b) => a + b, 0) / precos.length).toFixed(2)) : null,
        });
      }
    } else {
      for (const d of todasDatas) {
        if (chuvaInmetDia[d] != null) diasInmet++;
        if (chuvaOmDia[d] != null) diasOpenMeteo++;
        if (chuvaPrevista[d] != null) diasPrevisao++;
        pontos.push({
          label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
          data: d,
          chuvaInmetMm: chuvaInmetDia[d] != null ? r1(chuvaInmetDia[d]) : null,
          chuvaOpenMeteoMm: chuvaOmDia[d] != null ? r1(chuvaOmDia[d]) : null,
          chuvaPrevistaMm: chuvaPrevista[d] != null ? r1(chuvaPrevista[d]) : null,
          preco: precoPorDia.has(d) ? precoPorDia.get(d)! : null,
        });
      }
    }

    const publicadoAte = chuvaInmet.publicadoAte ? chuvaInmet.publicadoAte.split('-').reverse().join('/') : null;
    const fonteInmet = diasInmet > 0
      ? `INMET, estação ${chuvaInmet.estacao} — medição, ${diasInmet} dia(s)${publicadoAte ? `; arquivo oficial publicado até ${publicadoAte}` : ''}`
      : chuvaInmet.estacao
        ? `INMET, estação ${chuvaInmet.estacao} — sem medição completa no período${publicadoAte ? ` (arquivo oficial publicado até ${publicadoAte})` : ''}`
        : 'INMET — nenhuma estação com dado a até 150 km neste período';
    const fonteOpenMeteo = [
      diasOpenMeteo > 0 ? `Open-Meteo, reanálise ERA5/modelo — estimativa, ${diasOpenMeteo} dia(s)` : 'Open-Meteo — sem dado no período',
      diasPrevisao > 0 ? `previsão ${diasPrevisao} dia(s)` : '',
    ].filter(Boolean).join('; ');
    const fonteClima = `${fonteInmet} · ${fonteOpenMeteo}`;

    const avisos: string[] = [...(serie?.avisos || [])];
    if (!serie) {
      avisos.push([
        'Sem série oficial de preço (CONAB ou IPEADATA) para esse produto e período — o gráfico mostra só a chuva.',
        historicoConab?.aviso ? `CONAB: ${historicoConab.aviso}` : '',
        historicoIpea.aviso ? `IPEADATA: ${historicoIpea.aviso}` : '',
      ].filter(Boolean).join(' '));
    }
    if (mesesIncompletos.length) avisos.push(`Sem total de chuva para: ${mesesIncompletos.join('; ')}. Faltam dias nessa fonte, e um total parcial pareceria um mês seco.`);
    if (agruparPorMes && pontos.some(p => p.label.endsWith('*'))) avisos.push('* Mês parcial: só os dias dentro do período escolhido e já passados.');
    if (agruparPorMes && dataFim >= hoje) avisos.push('Com o período agrupado por mês, a previsão de chuva não entra nos totais. Escolha até 31 dias para ver a previsão dia a dia.');

    return json(200, {
      produto, estado, cidade, local: local.nomeEncontrado,
      fonteClima,
      fonteInmet,
      fonteOpenMeteo,
      fontePreco: serie?.fonte,
      periodicidadePreco: serie?.periodicidadeTexto ?? null,
      precoAgregadoNoMes: agruparPorMes && serie?.periodicidade === 'pontual',
      unidadePreco,
      granularidade: agruparPorMes ? 'mes' : 'dia',
      pontos,
      avisos,
      fetchedAt: new Date().toISOString(),
    }, true);
  } catch (error: any) {
    console.error('climate-price-chart error:', error);
    return json(500, { error: 'Falha ao montar o gráfico: ' + (error?.message || String(error)) });
  }
};
