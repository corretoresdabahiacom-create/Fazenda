/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Animal, AnimalCategory } from '../types';

// A capacidade do pasto e a arroba são de BOVINOS (bois, vacas, bezerros,
// novilhas). Outras espécies (galinha, cavalo, ovelha...) não entram nessas
// contas — sem conversão inventada para UA.
export const CATEGORIAS_BOVINAS: string[] = [AnimalCategory.COW, AnimalCategory.BULL, AnimalCategory.CALF, AnimalCategory.HEIFER];

// Lote sem categoria: o cadastro de Animais trata como "Boi"
// (category || AnimalCategory.BULL), então conta como bovino.
export const ehBovino = (a: Pick<Animal, 'category'>) => !a.category || CATEGORIAS_BOVINAS.includes(a.category);
