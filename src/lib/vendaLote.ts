/**
 * Contas da venda de um lote — uma função só, usada na prévia da tela e
 * na gravação (antes eram ~15 fórmulas repetidas no JSX, e divergiam).
 *
 * Correções que ela concentra:
 *  - Funrural é PERCENTUAL sobre a receita bruta da venda. O campo pedia
 *    "%", mas o número digitado era somado como reais.
 *  - Na venda a Meia, o ganho de peso parte do peso de ENTRADA do lote.
 *    Antes usava averageWeight, que cada pesagem sobrescreve — o ganho
 *    saía contado desde a última pesagem, e a parte da fazenda, menor.
 *  - A arroba é contada sobre peso vivo ÷ 30 (15 kg de carcaça com
 *    rendimento de 50%), como o resto do app.
 */
import { differenceInDays } from 'date-fns';
import { Animal, AnimalType } from '../types';
import { dataLocal } from './datas';

export const KG_VIVO_POR_ARROBA = 30;

export interface FormVenda {
  saleDate: string;
  arrobaPrice: number;
  averageWeight: number; // peso médio de saída por cabeça
  shippingCost: number;
  funruralPct: number;
  taxesCost: number;
  otherSaleCosts: number;
  partnershipFarmShare: number;
}

export interface PesoReferencia { peso: number; origem: 'entrada' | 'primeira pesagem' | 'cadastro'; estimadoIA?: boolean }

/** Peso de entrada do lote: o registrado na entrada; para lotes antigos,
 *  a pesagem mais antiga; sem nada disso, o peso do cadastro. */
export function pesoDeEntrada(a: Animal): PesoReferencia {
  if (a.entryWeight && a.entryWeight > 0) {
    return a.entryWeightEstimadoIA
      ? { peso: a.entryWeight, origem: 'entrada', estimadoIA: true }
      : { peso: a.entryWeight, origem: 'entrada' };
  }
  const hist = (a.weightHistory || []).filter(h => h.weight > 0);
  if (hist.length > 0) {
    const primeira = [...hist].sort((x, y) => dataLocal(x.date).getTime() - dataLocal(y.date).getTime())[0];
    return { peso: primeira.weight, origem: 'primeira pesagem' };
  }
  return a.pesoEstimadoIA
    ? { peso: a.averageWeight || 0, origem: 'cadastro', estimadoIA: true }
    : { peso: a.averageWeight || 0, origem: 'cadastro' };
}

export function calcularVenda(a: Animal, f: FormVenda) {
  const quantidade = a.quantity || 0;
  const pesoSaida = f.averageWeight || a.averageWeight || 0;
  const entrada = pesoDeEntrada(a);
  const participacao = f.partnershipFarmShare || a.partnershipFarmShare || 50;
  const diasNoLote = Math.max(0, differenceInDays(dataLocal(f.saleDate), dataLocal(a.entryDate)));
  const meses = Math.max(0.1, diasNoLote / 30);

  let receitaBruta = 0;
  let custoCompra = 0;
  let ganhoKgCab = 0;
  let arrobasTotais = 0;
  let receitaParceiro = 0;

  if (a.type === AnimalType.PARTIAL) {
    ganhoKgCab = Math.max(0, pesoSaida - entrada.peso);
    arrobasTotais = (ganhoKgCab / KG_VIVO_POR_ARROBA) * quantidade;
    const total = arrobasTotais * (f.arrobaPrice || 0);
    receitaBruta = total * (participacao / 100);
    receitaParceiro = total - receitaBruta;
  } else if (a.type === AnimalType.RENT) {
    receitaBruta = (a.rentValue || 0) * quantidade * meses;
  } else {
    arrobasTotais = (pesoSaida / KG_VIVO_POR_ARROBA) * quantidade;
    receitaBruta = arrobasTotais * (f.arrobaPrice || 0);
    custoCompra = (a.purchasePrice || 0) * quantidade;
  }

  const funruralValor = receitaBruta * ((f.funruralPct || 0) / 100);
  const deducoes = (f.shippingCost || 0) + funruralValor + (f.taxesCost || 0) + (f.otherSaleCosts || 0);
  const lucroBruto = receitaBruta - custoCompra;
  const lucroLiquido = lucroBruto - deducoes;

  return {
    quantidade, pesoSaida, entrada, participacao, diasNoLote, meses,
    ganhoKgCab, arrobasTotais, receitaBruta, receitaParceiro, custoCompra,
    funruralValor, deducoes, lucroBruto, lucroLiquido,
  };
}
