/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ehBovino } from '../lib/bovinos';
import { dataLocal, isoLocal, hojeISO } from '../lib/datas';
import { mensagemDeErro } from '../lib/mensagemErro';
import React, { useState, useEffect, useRef } from 'react';
import { useFirebase } from '../contexts/FirebaseContext';
import { Animal, WeighingSheet, WeighingRow } from '../types';
import { 
  Plus, 
  Trash2, 
  Save, 
  FileText, 
  TrendingUp, 
  ArrowLeftRight, 
  ChevronRight, 
  FileDown, 
  Edit, 
  Check, 
  Calendar,
  Layers,
  Sparkles,
  ClipboardList,
  Scale
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

const colStyles = [
  { width: '140px', minWidth: '140px', maxWidth: '140px' },
  { width: '165px', minWidth: '165px', maxWidth: '165px' },
  { width: '150px', minWidth: '150px', maxWidth: '150px' }, // Peso (kg)/ Animal
  { width: '165px', minWidth: '165px', maxWidth: '165px' }, // Arrobas (peso vivo ÷ 30)
  { width: '175px', minWidth: '175px', maxWidth: '175px' }, // Média @/Animal
  { width: '165px', minWidth: '165px', maxWidth: '165px' }, // Valor da Arroba
  { width: '190px', minWidth: '190px', maxWidth: '190px' }, // Valor parcial/ animal
  { width: '200px', minWidth: '200px', maxWidth: '200px' }, // Total Geral
  { width: '60px', minWidth: '60px', maxWidth: '60px' },    // Ações
];

// Mensagem clara quando o Firestore recusa a gravação (ex.: conta em modo
// somente leitura → "permission-denied"; handleFirestoreError relança o
// erro com o texto original dentro).
function mensagemErroSalvar(err: unknown, acao: 'salvar' | 'excluir' = 'salvar'): string {
  const texto = err instanceof Error ? err.message : String(err);
  // Conta com acesso só de consulta: a mensagem do app já diz o motivo.
  if (/somente para consulta/i.test(texto)) return texto;
  if (/permission|insufficient/i.test(texto)) {
    return `Não foi possível ${acao}: sua conta está sem permissão para alterar dados (somente leitura). Nada foi alterado.`;
  }
  return `Não foi possível ${acao}. Nada foi alterado — confira a internet e tente de novo.`;
}

export default function WeighingWorksheet() {
  const { weighingSheets, saveWeighingSheet, deleteWeighingSheet, animals, pastures, saveAnimal } = useFirebase();
  const [activeSheetId, setActiveSheetId] = useState<string | null>(null);
  
  // Sheet state
  const [sheetName, setSheetName] = useState('Planilha de Pesagem');
  const [sheetRows, setSheetRows] = useState<WeighingRow[]>([
    { id: '1', quantity: 0, weight: 0, arrobaValue: 0 },
  ]);
  const [sheetNotes, setSheetNotes] = useState('');
  
  // Modals/Ui state
  const [isEditingName, setIsEditingName] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [analiseResultado, setAnaliseResultado] = useState<{ totalExato: number; totalArredondado: number; margemPct: number; direcao: 'igual' | 'maior' | 'menor' } | null>(null);
  const [activeTab, setActiveTab] = useState<'sheets' | 'editor'>('sheets');
  const [isCreating, setIsCreating] = useState(false);

  // Planilha aberta já existe no servidor? (uma nova, ainda não salva, não
  // tem o que excluir).
  const activeSheetSaved = !!activeSheetId && weighingSheets.some(s => s.id === activeSheetId);
  const planilhaAtiva = activeSheetId ? weighingSheets.find(s => s.id === activeSheetId) : undefined;
  const [registrando, setRegistrando] = useState(false);
  // Data da pesagem para o histórico ('' = a data da planilha). A planilha
  // pode ter sido criada antes do dia em que o gado foi pesado.
  const [dataPesagemInput, setDataPesagemInput] = useState('');
  // Outra planilha aberta: volta para a data dela.
  useEffect(() => { setDataPesagemInput(''); }, [activeSheetId]);
  const registrandoRef = useRef(false); // trava o clique duplo antes de a tela atualizar

  // Load selected sheet
  useEffect(() => {
    if (activeSheetId) {
      const selected = weighingSheets.find(s => s.id === activeSheetId);
      if (selected) {
        setSheetName(selected.name);
        setSheetRows(selected.rows || []);
        setSheetNotes(selected.notes || '');
      }
    }
  }, [activeSheetId, weighingSheets]);

  // Create new blank sheet
  const handleCreateNewSheet = async () => {
    if (isCreating) return;
    const newId = `sheet_${Date.now()}`;
    const todayStr = new Date().toLocaleDateString('pt-BR');
    const newSheet: WeighingSheet = {
      id: newId,
      name: `Pesagem de Bovinos - ${todayStr}`,
      date: new Date().toISOString(),
      rows: [
        { id: '1', quantity: 0, weight: 0, arrobaValue: 0 }
      ],
      notes: ''
    };
    
    // Salva na hora e ESPERA a resposta: se o Firestore recusar (ex.:
    // conta somente leitura), avisa e não abre uma planilha que não existe.
    setIsCreating(true);
    try {
      await saveWeighingSheet(newSheet);
    } catch (err) {
      console.error('Erro ao criar planilha:', err);
      alert(mensagemErroSalvar(err));
      return;
    } finally {
      setIsCreating(false);
    }
    setAnaliseResultado(null);
    setActiveSheetId(newId);
    setSheetName(newSheet.name);
    setSheetRows(newSheet.rows);
    setSheetNotes('');
    setActiveTab('editor');
  };

  // Auto-populate from animal lots
  const handlePopulateFromLots = (pastureId: string) => {
    // Só lotes de bovinos ainda na fazenda: vendidos não entram, e a
    // planilha calcula arroba (que só vale para bovinos).
    const lotAnimals = animals.filter(a => a.currentPastureId === pastureId && !a.isSold && ehBovino(a));
    if (lotAnimals.length === 0) {
      alert("Nenhum lote ativo de bovinos cadastrado atualmente neste pasto!");
      return;
    }

    // A coluna "Peso (kg)" da planilha é o peso TOTAL da linha (a tela
    // divide pela quantidade para mostrar o peso por animal). Antes ia o
    // peso médio por cabeça ali, e as arrobas saíam N vezes menores.
    // Sem peso ou preço cadastrado, a célula fica 0 para o produtor
    // preencher — antes o app inventava 400 kg e R$ 310/@.
    const newRows: WeighingRow[] = lotAnimals.map((animal, idx) => ({
      id: `anim_${idx}_${Date.now()}`,
      quantity: animal.quantity || 0,
      weight: (animal.averageWeight || 0) * (animal.quantity || 0),
      arrobaValue: animal.arrobaValue || 0,
      // Liga a linha ao lote para "Registrar no histórico dos lotes".
      animalId: animal.id,
      pesoCarregado: animal.averageWeight || 0,
    }));

    setSheetRows(newRows);
    const semPeso = lotAnimals.filter(a => !a.averageWeight).map(a => a.lotName || 'sem nome');
    if (semPeso.length > 0) {
      alert(`Lotes sem peso cadastrado (preencha na planilha): ${semPeso.join(', ')}.`);
    }
  };

  const handleAddRow = () => {
    const newRow: WeighingRow = {
      id: `row_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      quantity: 0,
      weight: 0,
      arrobaValue: 0
    };
    setSheetRows([...sheetRows, newRow]);
  };

  const handleUpdateRowField = (rowId: string, field: keyof WeighingRow, value: number) => {
    setSheetRows(prevRows => 
      prevRows.map(row => {
        if (row.id === rowId) {
          const updated = { ...row, [field]: value };
          if (field === 'weight') {
            updated.divisionBy15 = (value / 15) / 2; // com rendimento de carcaça — mantido só por consistência, não é mais lido em nenhum cálculo
          }
          return updated;
        }
        return row;
      })
    );
  };

  const handleDeleteRow = (rowId: string) => {
    if (sheetRows.length <= 1) {
      alert("A planilha precisa ter pelo menos 1 linha!");
      return;
    }
    setSheetRows(sheetRows.filter(r => r.id !== rowId));
  };

  // Compara o Total Geral calculado com precisão total (o que o app
  // realmente usa internamente) contra o que se chegaria arredondando
  // cada etapa (peso/animal, arrobas, valor parcial) pras casas
  // decimais que aparecem na tela antes de seguir pra próxima conta —
  // como alguém faria copiando os números mostrados numa calculadora.
  // A diferença entre os dois é a margem de erro real e honesta: dá
  // mais confiança mostrando que o total automático é o mais preciso
  // possível, e por quanto ele poderia divergir se recalculado à mão.
  function analisarPlanilha(rows: WeighingRow[]) {
    let totalExato = 0;
    let totalArredondado = 0;
    for (const row of rows) {
      const { parcialTotal } = calculateRowValues(row);
      totalExato += parcialTotal;

      // Simula arredondamento manual: Arrobas (peso ÷ 30) e Média @/Animal a
      // 2 casas (como alguém leria numa calculadora simples), Valor
      // Parcial a 2 casas, depois multiplica pela quantidade.
      const divRound = Number(((row.weight / 15) / 2).toFixed(2));
      const mediaRound = row.quantity > 0 ? Number((divRound / row.quantity).toFixed(2)) : 0;
      const valorRound = Number((mediaRound * row.arrobaValue).toFixed(2));
      totalArredondado += valorRound * row.quantity;
    }

    if (totalExato === 0) return null;
    const diferenca = totalArredondado - totalExato;
    const margemPct = Math.abs(diferenca / totalExato) * 100;
    const direcao: 'igual' | 'maior' | 'menor' = Math.abs(diferenca) < 0.005 ? 'igual' : diferenca > 0 ? 'maior' : 'menor';
    return { totalExato, totalArredondado, margemPct, direcao };
  }

  const handleSaveSheet = async () => {
    setSaveStatus('saving');
    const id = activeSheetId || `sheet_${Date.now()}`;
    const targetSheet: WeighingSheet = {
      id,
      name: sheetName,
      date: activeSheetId ? (weighingSheets.find(s => s.id === activeSheetId)?.date || new Date().toISOString()) : new Date().toISOString(),
      rows: sheetRows,
      notes: sheetNotes,
      // Salvar de novo não apaga a marca de "registrada no histórico".
      registradoNoHistoricoEm: planilhaAtiva?.registradoNoHistoricoEm
    };

    try {
      await saveWeighingSheet(targetSheet);
      if (!activeSheetId) {
        setActiveSheetId(id);
      }
      setSaveStatus('saved');
      setAnaliseResultado(analisarPlanilha(sheetRows));
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (err) {
      console.error("Erro ao salvar planilha:", err);
      setSaveStatus('idle');
      alert(mensagemErroSalvar(err));
    }
  };

  // ---- Registrar no histórico dos lotes ----
  // Linha que veio de um lote e tem peso e quantidade para dar peso/animal.
  const linhaDeLoteComPeso = (r: WeighingRow) => !!r.animalId && (r.quantity || 0) > 0 && (r.weight || 0) > 0;
  // Compara só o que importa (sem depender da ordem das chaves do Firestore).
  const assinaturaPlanilha = (nome: string, notas: string, rows: WeighingRow[]) =>
    JSON.stringify([nome, notas, rows.map(r => [r.id, r.quantity || 0, r.weight || 0, r.arrobaValue || 0, r.animalId || ''])]);
  const alteracoesNaoSalvas = !!planilhaAtiva &&
    assinaturaPlanilha(sheetName, sheetNotes, sheetRows) !== assinaturaPlanilha(planilhaAtiva.name, planilhaAtiva.notes || '', planilhaAtiva.rows || []);
  const motivoSemRegistro = !sheetRows.some(linhaDeLoteComPeso)
    ? 'Nenhuma linha ligada a um lote com peso. Use "Carregar de Lotes de Animais" e preencha os pesos da balança.'
    : alteracoesNaoSalvas
      ? 'Há alterações não salvas: salve a planilha antes de registrar no histórico dos lotes.'
      : null;
  const kg = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const handleRegistrarNoHistorico = async () => {
    // Usa a planilha SALVA (a tela precisa estar igual a ela).
    if (!planilhaAtiva || registrandoRef.current || planilhaAtiva.registradoNoHistoricoEm) return;
    if (alteracoesNaoSalvas) {
      alert('Salve a planilha antes de registrar no histórico dos lotes.');
      return;
    }
    const dataPlanilha = dataLocal(planilhaAtiva.date);
    if (isNaN(dataPlanilha.getTime())) {
      alert('A planilha está sem uma data válida; não dá para registrar a pesagem.');
      return;
    }
    const dataPesagem = dataPesagemInput || isoLocal(dataPlanilha); // "AAAA-MM-DD" no fuso do aparelho
    if (dataPesagem > hojeISO()) {
      alert('A data da pesagem não pode ser no futuro.');
      return;
    }
    const dataTela = dataLocal(dataPesagem).toLocaleDateString('pt-BR');

    const aGravar: { lote: Animal; peso: number }[] = [];
    let jaNoHistorico = 0;
    let lotesFora = 0;     // lote excluído ou vendido
    let linhasSemPeso = 0; // linha de lote sem quantidade ou peso
    let naoAlteradas = 0;  // peso igual ao já cadastrado no lote (não veio da balança)
    for (const row of planilhaAtiva.rows || []) {
      if (!row.animalId) continue;
      // O peso da linha é o TOTAL; no histórico vai o peso por animal (0,1 kg).
      const peso = (row.quantity || 0) > 0 ? Math.round(((row.weight || 0) / row.quantity) * 10) / 10 : 0;
      if (peso <= 0) { linhasSemPeso++; continue; }
      const lote = animals.find(a => a.id === row.animalId);
      if (!lote || lote.isSold) { lotesFora++; continue; }
      const repetida = (lote.weightHistory || []).some(h =>
        isoLocal(dataLocal(h.date)) === dataPesagem && Math.round((h.weight || 0) * 10) === Math.round(peso * 10));
      if (repetida) { jaNoHistorico++; continue; }
      // "Carregar de Lotes" traz o peso já cadastrado do lote. Se ninguém o
      // trocou pelo da balança, gravá-lo seria registrar uma pesagem que
      // não aconteceu (e, se era estimativa da IA, ela viraria "pesagem").
      // Compara com o peso que veio ao carregar (ou, em planilha antiga sem
      // esse dado, com o peso atual do lote).
      const referencia = typeof row.pesoCarregado === 'number' ? row.pesoCarregado : (lote.averageWeight || 0);
      if (Math.round(referencia * 10) === Math.round(peso * 10)) { naoAlteradas++; continue; }
      aGravar.push({ lote, peso });
    }

    const detalhes = [
      jaNoHistorico > 0 ? `${jaNoHistorico} lote(s) já têm essa pesagem no histórico e ficam como estão.` : '',
      lotesFora > 0 ? `${lotesFora} linha(s) são de lotes excluídos ou vendidos e ficam de fora.` : '',
      linhasSemPeso > 0 ? `${linhasSemPeso} linha(s) de lote sem quantidade ou peso ficam de fora.` : '',
      naoAlteradas > 0 ? `${naoAlteradas} linha(s) estão com o mesmo peso já cadastrado no lote (não foram trocadas pelo peso da balança) e ficam de fora.` : '',
    ].filter(Boolean);

    if (aGravar.length === 0 && jaNoHistorico === 0) {
      alert(['Nenhum lote para atualizar.', ...detalhes].join('\n\n'));
      return;
    }

    const lista = aGravar.map(({ lote, peso }) => `• ${lote.lotName || 'sem nome'}: ${kg(peso)} kg por animal`);
    const mensagem = [
      aGravar.length > 0
        ? `${aGravar.length} lote(s) vão receber uma pesagem com a data de ${dataTela}:\n${lista.join('\n')}`
        : `Nenhum lote novo para receber a pesagem de ${dataTela}.`,
      ...detalhes,
      aGravar.length > 0 ? 'O peso médio de cada lote passa a ser o da pesagem mais recente do histórico.' : '',
      'Depois disso a planilha fica marcada como registrada. Continuar?',
    ].filter(Boolean).join('\n\n');
    if (!confirm(mensagem)) return;

    registrandoRef.current = true;
    setRegistrando(true);
    try {
      let feitos = 0;
      for (const { lote, peso } of aGravar) {
        // Igual ao WeightHistoryPanel: acrescenta, ordena por data e o peso
        // médio vira o da pesagem mais recente. O peso de entrada não muda.
        const historico = [...(lote.weightHistory || []), { date: dataPesagem, weight: peso }];
        historico.sort((a, b) => dataLocal(a.date).getTime() - dataLocal(b.date).getTime());
        try {
          await saveAnimal({ ...lote, averageWeight: historico[historico.length - 1].weight, weightHistory: historico });
        } catch (err) {
          console.error('Erro ao registrar pesagem no lote:', err);
          alert(`${mensagemDeErro(err, `Não foi possível gravar a pesagem no lote ${lote.lotName || 'sem nome'}. Verifique a internet e tente de novo.`)}\n\n${feitos} lote(s) já tinham sido atualizados antes do erro${feitos > 0 ? ' (ao tentar de novo, eles são pulados)' : ''}.`);
          return;
        }
        feitos++;
      }

      try {
        await saveWeighingSheet({ ...planilhaAtiva, registradoNoHistoricoEm: new Date().toISOString() });
      } catch (err) {
        console.error('Erro ao marcar planilha como registrada:', err);
        alert(`Pesagem gravada em ${feitos} lote(s), mas a planilha não ficou marcada como registrada: ${mensagemDeErro(err, 'verifique a internet e tente de novo.')}\n\nAo tentar de novo, os lotes que já têm essa pesagem são pulados.`);
        return;
      }

      alert([
        feitos > 0 ? `Pesagem de ${dataTela} registrada no histórico de ${feitos} lote(s).` : 'Nenhum lote precisou ser atualizado.',
        ...detalhes,
      ].join('\n\n'));
    } finally {
      registrandoRef.current = false;
      setRegistrando(false);
    }
  };

  const [deletingSheetId, setDeletingSheetId] = useState<string | null>(null);

  const handleDeleteSheet = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDeletingSheetId(id);
  };

  const handleConfirmDeleteSheet = async () => {
    if (deletingSheetId) {
      try {
        await deleteWeighingSheet(deletingSheetId);
      } catch (err) {
        console.error('Erro ao excluir planilha:', err);
        alert(mensagemErroSalvar(err, 'excluir'));
        setDeletingSheetId(null);
        return;
      }
      if (activeSheetId === deletingSheetId) {
        setActiveSheetId(null);
        setActiveTab('sheets');
      }
      setDeletingSheetId(null);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // Find all number inputs inside the table
      const inputs = Array.from(document.querySelectorAll('table input[type="number"]')) as HTMLInputElement[];
      const currentIndex = inputs.indexOf(e.currentTarget);
      
      if (currentIndex !== -1) {
        if (currentIndex < inputs.length - 1) {
          inputs[currentIndex + 1].focus();
          inputs[currentIndex + 1].select();
        } else {
          // If we are on the last input of the last row, add a new row
          handleAddRow();
          // Focus the first input of the new row after state update
          setTimeout(() => {
            const freshInputs = Array.from(document.querySelectorAll('table input[type="number"]')) as HTMLInputElement[];
            if (freshInputs.length > inputs.length) {
              const nextIndex = inputs.length; // Index of first input of the new row
              freshInputs[nextIndex].focus();
              freshInputs[nextIndex].select();
            }
          }, 80);
        }
      }
    }
  };

  // Formulas for calculations per row
  const calculateRowValues = (row: WeighingRow) => {
    // divisionBy15 (nome antigo do campo) = ARROBAS da linha. É só de
    // exibição — sempre recalcula do peso atual, nunca confia num valor
    // antigo salvo. A arroba de comércio é sobre o peso de CARCAÇA (15 kg
    // de carcaça = 1 @); a planilha usa rendimento de carcaça FIXO de 50%,
    // então: peso vivo ÷ 2 ÷ 15 = peso vivo ÷ 30. Entra aqui, na origem,
    // pra propagar certo pra Média @/Animal, Valor Parcial e Total Geral.
    const divisionBy15 = (row.weight / 15) / 2;
    // parcialArrobaAnimal is "Média @/Animal" = divisionBy15 / quantity
    const parcialArrobaAnimal = row.quantity > 0 ? (divisionBy15 / row.quantity) : 0;
    // valorParcialAnimal is "Valor parcial/ animal" = Média @/Animal × Valor da Arroba
    // (havia uma divisão por 2 aqui antes, sem motivo — corrigido: o valor
    // parcial deve bater exatamente com Média@/Animal × Valor da Arroba,
    // sem cortar pela metade)
    const valorParcialAnimal = parcialArrobaAnimal * row.arrobaValue;
    // parcialTotal is "Total Geral" of the row = valorParcialAnimal * row.quantity
    const parcialTotal = valorParcialAnimal * row.quantity;
    const averageWeight = row.quantity > 0 ? (row.weight / row.quantity) : 0;

    return {
      averageWeight,
      divisionBy15,
      parcialArrobaAnimal,
      valorParcialAnimal,
      parcialTotal,
    };
  };

  // Overall calculations
  const calculateTotals = () => {
    let qTotal = 0;
    let weightSum = 0;               // Sum of total weight in kg
    let totalDivisionBy15 = 0;       // Total @ = Sum of divisionBy15 of all rows
    let totalQuantityValue = 0;      // Sum of parcial total of each row (Total Geral no final)

    sheetRows.forEach(row => {
      const q = row.quantity || 0;
      const w = row.weight || 0;
      const { divisionBy15, parcialTotal } = calculateRowValues(row);
      
      qTotal += q;
      weightSum += w;
      totalDivisionBy15 += divisionBy15; // Sum of row level @ weight
      totalQuantityValue += parcialTotal; // Sum of total geral of each row
    });

    // Average weight per head (in kg)
    const averageWeight = qTotal > 0 ? (weightSum / qTotal) : 0;
    
    // Average Arroba value is weighted: Sum (arrobaValue_i * divisionBy15_i) / Total @
    let totalArrobaWeightedSum = 0;
    sheetRows.forEach(row => {
      const { divisionBy15 } = calculateRowValues(row);
      totalArrobaWeightedSum += (row.arrobaValue * divisionBy15);
    });
    // Sem arrobas não há média: fica vazio ("—"). Antes mostrava R$ 310
    // inventado quando a planilha estava vazia.
    const weightedArrobaValue: number | null = totalDivisionBy15 > 0 ? (totalArrobaWeightedSum / totalDivisionBy15) : null;

    // As requested: No valor parcial pega o valor do resultado final (totalQuantityValue) dividido pela quantidade total de animais (qTotal)
    const averageValuePerHead = qTotal > 0 ? (totalQuantityValue / qTotal) : 0;

    // Average Arrobas per head
    const averageArrobas = qTotal > 0 ? (totalDivisionBy15 / qTotal) : 0;

    return {
      qTotal,
      weightSum,
      averageWeight,
      totalDivisionBy15,
      averageArrobas,
      weightedArrobaValue,
      averageValuePerHead,
      totalQuantityValue
    };
  };

  const totals = calculateTotals();

  // Export spreadsheet as CSV standard text file
  const handleExportCSV = () => {
    const csvRows = [];
    // Headers
    csvRows.push("Quantidade,Peso vivo (kg),Peso vivo (kg)/ Animal,Arrobas (peso vivo ÷ 30; rendimento de carcaça 50%) (@),Média @/Animal (@),Valor da Arroba (R$),Valor parcial/ animal (R$),Total Geral (R$)");
    
    sheetRows.forEach(row => {
      const { divisionBy15, parcialArrobaAnimal, valorParcialAnimal, parcialTotal, averageWeight } = calculateRowValues(row);
      csvRows.push([
        row.quantity,
        row.weight.toFixed(5),
        averageWeight.toFixed(5),
        divisionBy15.toFixed(5),
        parcialArrobaAnimal.toFixed(5),
        row.arrobaValue.toFixed(5),
        valorParcialAnimal.toFixed(5),
        parcialTotal.toFixed(5)
      ].join(','));
    });

    // Pule uma linha
    csvRows.push("");

    // Totals row in order
    csvRows.push([
      totals.qTotal,
      totals.weightSum.toFixed(5),
      totals.averageWeight.toFixed(5),
      totals.totalDivisionBy15.toFixed(5),
      totals.averageArrobas.toFixed(5),
      totals.weightedArrobaValue === null ? '' : totals.weightedArrobaValue.toFixed(5),
      totals.averageValuePerHead.toFixed(5),
      totals.totalQuantityValue.toFixed(5)
    ].join(','));

    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + csvRows.join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${sheetName.replace(/\s+/g, '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 legacy-light">
      {/* View Selector Headers */}
      <div className="flex border-b border-theme gap-4 mb-4 bg-theme-card text-theme-primary overflow-x-auto scrollbar-hide [&>*]:shrink-0">
        <button 
          onClick={() => setActiveTab('sheets')}
          className={`pb-3 font-semibold text-sm transition-all relative ${
            activeTab === 'sheets' ? 'text-theme-primary font-bold border-b-2 border-[var(--primary)]' : 'text-theme-secondary hover:text-theme-primary'
          }`}
        >
          <span className="flex items-center gap-1.5 px-1">
            <ClipboardList size={16} /> Minhas Planilhas ({weighingSheets.length})
          </span>
        </button>
        <button 
          onClick={() => {
            if (!activeSheetId) {
              // Planilha nova, ainda não salva, com id ÚNICO. Antes o id era
              // fixo 'temp': cada nova planilha salva por aqui sobrescrevia a
              // anterior (mesmo documento no servidor).
              setActiveSheetId(`sheet_${Date.now()}`);
              setAnaliseResultado(null);
              setSheetName('Nova Planilha de Pesagem');
              setSheetRows([
                { id: '1', quantity: 0, weight: 0, arrobaValue: 0 }
              ]);
              setSheetNotes('');
            }
            setActiveTab('editor');
          }}
          className={`pb-3 font-semibold text-sm transition-all relative ${
            activeTab === 'editor' ? 'text-theme-primary font-bold border-b-2 border-[var(--primary)]' : 'text-theme-secondary hover:text-theme-primary'
          }`}
        >
          <span className="flex items-center gap-1.5 px-1">
            <FileText size={16} /> Planilha Ativa: {sheetName}
          </span>
        </button>
      </div>

      {activeTab === 'sheets' ? (
        /* Saved sheets index view */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div 
            onClick={handleCreateNewSheet}
            aria-busy={isCreating}
            className={`${isCreating ? 'opacity-50 pointer-events-none ' : ''}border-2 border-dashed border-theme hover:border-[var(--primary)] bg-theme-card p-8 rounded-3xl cursor-pointer flex flex-col items-center justify-center text-center gap-4 transition-all hover:shadow-md hover:scale-101 active:scale-99 group text-theme-primary`}
          >
            <div className="w-16 h-16 bg-theme-card rounded-full flex items-center justify-center border border-theme group-hover:bg-[var(--primary)]/5 group-hover:border-[var(--primary)]/20 group-hover:scale-110 transition-all text-theme-primary">
              <Plus size={28} className="text-theme-primary" />
            </div>
            <div>
              <h3 className="font-bold text-theme-primary text-lg group-hover:underline">{isCreating ? 'Criando...' : 'Criar Nova Planilha'}</h3>
              <p className="text-theme-secondary text-xs mt-1">Insira e calcule as médias de pesagens de gado instantaneamente.</p>
            </div>
          </div>

          <AnimatePresence>
            {weighingSheets.map((sheet) => {
              const rowCount = sheet.rows?.length || 0;
              const heads = sheet.rows?.reduce((acc, current) => acc + (current.quantity || 0), 0) || 0;
              const totalKg = sheet.rows?.reduce((acc, current) => acc + (current.weight || 0), 0) || 0;
              // Mesma fórmula de calculateRowValues: peso vivo ÷ 30 (15 kg de
              // carcaça por @, rendimento fixo de 50%) — nunca confia num
              // valor salvo antigo.
              const totalAt = sheet.rows?.reduce((acc, current) => acc + (((current.weight || 0) / 15) / 2), 0) || 0;

              return (
                <motion.div
                  key={sheet.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={() => {
                    setActiveSheetId(sheet.id);
                    setAnaliseResultado(null);
                    setSheetName(sheet.name);
                    setSheetRows(sheet.rows || []);
                    setSheetNotes(sheet.notes || '');
                    setActiveTab('editor');
                  }}
                  className="bg-theme-card p-6 rounded-3xl border border-theme shadow-xs cursor-pointer hover:shadow-md hover:border-[var(--primary)]/40 transition-all flex flex-col justify-between group relative overflow-hidden text-theme-primary"
                >
                  <div className="space-y-4">
                    <div className="flex items-start justify-between">
                      <div className="p-2 bg-theme-card rounded-xl border border-theme text-theme-primary">
                        <FileText size={20} className="text-theme-primary" />
                      </div>
                      <button
                        onClick={(e) => handleDeleteSheet(sheet.id, e)}
                        className="p-1.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:bg-red-950/30 rounded-lg transition-all"
                        title="Deletar Planilha"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <div>
                      <h4 className="font-serif italic text-base font-bold text-theme-primary truncate group-hover:underline">
                        {sheet.name}
                      </h4>
                      <p className="text-[10px] uppercase font-black text-theme-secondary mt-1 flex items-center gap-1">
                        <Calendar size={10} /> {dataLocal(sheet.date).toLocaleDateString('pt-BR')}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-theme text-xs bg-theme-card text-theme-primary">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-theme-secondary block">Total de Gado</span>
                        <strong className="text-sm font-black text-theme-primary">{heads} cab.</strong>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-theme-secondary block">Arrobas Totais</span>
                        <strong className="text-sm font-black text-orange-600">
                          {totalAt.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 5 })} @
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 flex items-center justify-between text-xs font-semibold text-theme-secondary group-hover:text-theme-primary">
                    <span>{rowCount} {rowCount === 1 ? 'linha' : 'linhas'} cadastradas</span>
                    <ChevronRight size={16} className="transform group-hover:translate-x-1 transition-transform" />
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      ) : (
        /* active spreadsheet workbench */
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="bg-theme-card p-6 rounded-3xl border border-theme flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm text-theme-primary">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-theme-secondary text-theme-primary rounded-2xl">
                <FileText size={24} />
              </div>
              <div className="space-y-1">
                {isEditingName ? (
                  <div className="flex items-center gap-2">
                    <input 
                      type="text" 
                      value={sheetName} 
                      onChange={(e) => setSheetName(e.target.value)}
                      className="border border-theme px-3 py-1 text-lg font-bold rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none bg-theme-card text-theme-primary"
                      onKeyDown={(e) => e.key === 'Enter' && setIsEditingName(false)}
                      autoFocus
                    />
                    <button 
                      onClick={() => setIsEditingName(false)}
                      className="btn-primary p-1 px-2.5 text-xs"
                    >
                      <Check size={14} /> OK
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 group">
                    <h2 className="text-xl font-bold text-theme-primary break-all">
                      {sheetName}
                    </h2>
                    <button 
                      onClick={() => setIsEditingName(true)}
                      className="p-1 text-theme-secondary hover:text-theme-primary hover:bg-theme-card rounded-lg transition-all"
                      title="Editar nome"
                    >
                      <Edit size={16} />
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2 text-xs text-theme-secondary font-medium">
                  <span>Modo de edição ativo</span>
                  <span>•</span>
                  <span>Calculado em tempo real</span>
                </div>
              </div>
            </div>

            {/* Practical Lot Selector Shortcut to accelerate entry */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <select 
                  onChange={(e) => {
                    if (e.target.value) {
                      handlePopulateFromLots(e.target.value);
                      e.target.value = ''; // Reset selection
                    }
                  }}
                  className="bg-theme-card border border-theme hover:border-[var(--primary)]/40 text-xs font-black text-theme-primary pl-8 pr-12 py-2.5 rounded-xl cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/10 appearance-none flex items-center"
                >
                  <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Carregar de Lotes de Animais...</option>
                  {pastures.map(p => {
                    const countInPasture = animals.filter(a => a.currentPastureId === p.id && !a.isSold && ehBovino(a)).reduce((sum, a) => sum + (a.quantity || 0), 0);
                    if (countInPasture === 0) return null;
                    return (
                      <option key={p.id} value={p.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                        {p.number} - {p.name} ({countInPasture} cab.)
                      </option>
                    );
                  })}
                </select>
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-primary">
                  <Layers size={14} />
                </div>
                <div className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold pointer-events-none text-theme-secondary">
                  ▼
                </div>
              </div>

              <button 
                onClick={handleExportCSV}
                className="btn-outline px-3 py-2.5 text-xs"
              >
                <FileDown size={14} /> Exportar
              </button>

              <button 
                onClick={handleSaveSheet}
                disabled={saveStatus === 'saving'}
                className="btn-primary px-4 py-2.5 text-xs disabled:opacity-50"
              >
                <Save size={14} />
                {saveStatus === 'saving' ? 'Salvando...' : saveStatus === 'saved' ? 'Salvo!' : 'Salvar no Servidor'}
              </button>
            </div>
          </div>

          {analiseResultado && (
            <div className={`rounded-2xl border p-3 mb-4 ${analiseResultado.direcao === 'igual' ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800' : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'}`}>
              <p className={`text-xs font-bold mb-1 ${analiseResultado.direcao === 'igual' ? 'text-green-800 dark:text-green-300' : 'text-amber-800 dark:text-amber-300'}`}>
                📊 Análise da planilha
              </p>
              <p className={`text-xs ${analiseResultado.direcao === 'igual' ? 'text-green-700 dark:text-green-300' : 'text-amber-700 dark:text-amber-300'}`}>
                Total Geral calculado com precisão total: <strong>R$ {analiseResultado.totalExato.toFixed(2)}</strong>.{' '}
                {analiseResultado.direcao === 'igual' ? (
                  <>Esse valor não muda mesmo se cada etapa fosse arredondada à mão — pode confiar nele com segurança (margem de erro: 0%).</>
                ) : (
                  <>Se alguém recalculasse arredondando cada etapa numa calculadora (em vez de usar o total automático), chegaria em R$ {analiseResultado.totalArredondado.toFixed(2)} — uma diferença de <strong>{analiseResultado.margemPct.toFixed(3)}% para {analiseResultado.direcao === 'maior' ? 'mais' : 'menos'}</strong>. O valor automático acima é o mais preciso; use-o como referência.</>
                )}
              </p>
            </div>
          )}

          {/* Excel Spreadsheet Table Interface */}
          <div className="bg-theme-card rounded-3xl border border-theme overflow-hidden shadow-sm text-theme-primary">
            <div className="overflow-x-auto w-full scrollbar-thin">
              <table style={{ width: '1410px', minWidth: '1410px', tableLayout: 'fixed' }} className="text-left border-collapse">
                <colgroup>
                  <col style={colStyles[0]} />
                  <col style={colStyles[1]} />
                  <col style={colStyles[2]} />
                  <col style={colStyles[3]} />
                  <col style={colStyles[4]} />
                  <col style={colStyles[5]} />
                  <col style={colStyles[6]} />
                  <col style={colStyles[7]} />
                  <col style={colStyles[8]} />
                </colgroup>
                <thead>
                  <tr className="bg-theme-card border-b border-theme h-14 text-theme-primary">
                    <th style={colStyles[0]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Quantidade (Cab.)</th>
                    <th style={colStyles[1]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Peso vivo (kg)</th>
                    <th style={colStyles[2]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Peso (kg)/ Animal</th>
                    <th style={colStyles[3]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap" title="Arrobas = peso vivo ÷ 30 (15 kg de carcaça por arroba, rendimento de carcaça fixo de 50%)">
                      <div>Arrobas (@)</div>
                      <div className="text-[8px] font-bold text-theme-secondary/80 mt-0.5 normal-case">peso vivo ÷ 30</div>
                      <div className="text-[8px] font-bold text-theme-secondary/80 normal-case">(rend. carcaça 50%)</div>
                    </th>
                    <th style={colStyles[4]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Média @/Animal</th>
                    <th style={colStyles[5]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Valor da Arroba (R$)</th>
                    <th style={colStyles[6]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Valor parcial/ animal</th>
                    <th style={colStyles[7]} className="p-4 text-[10px] font-black uppercase text-theme-secondary text-center overflow-hidden text-ellipsis whitespace-nowrap">Total Geral</th>
                    <th style={colStyles[8]} className="p-4"></th>
                  </tr>
                </thead>
                <tbody>
                  <AnimatePresence initial={false}>
                    {sheetRows.map((row, idx) => {
                      const { averageWeight, divisionBy15, parcialArrobaAnimal, valorParcialAnimal, parcialTotal } = calculateRowValues(row);

                      return (
                        <motion.tr 
                           key={row.id}
                           initial={{ opacity: 0 }}
                           animate={{ opacity: 1 }}
                           exit={{ opacity: 0 }}
                           style={{ display: 'table-row' }}
                           className="border-b border-theme hover:bg-theme-card/50 text-theme-primary"
                        >
                           {/* Quantidade */}
                           <td style={colStyles[0]} className="p-3 text-center align-middle">
                             <div className="inline-flex items-center gap-1 border border-theme focus-within:border-[var(--primary)] rounded-xl px-2 py-1.5 bg-theme-card/50 focus-within:bg-theme-card w-28 justify-center mx-auto text-theme-primary">
                               <input 
                                 type="number" 
                                 min="0"
                                 className="w-12 text-center font-bold text-sm bg-transparent border-0 p-0 focus:ring-0 focus:outline-none"
                                 value={row.quantity || ''}
                                 onChange={(e) => handleUpdateRowField(row.id, 'quantity', Math.max(0, parseInt(e.target.value) || 0))}
                                 onKeyDown={handleInputKeyDown}
                               />
                               <span className="text-[10px] uppercase font-black text-theme-secondary">cab.</span>
                             </div>
                            </td>

                           {/* Peso kg */}
                           <td style={colStyles[1]} className="p-3 text-center align-middle">
                             <div className="inline-flex items-center gap-1 border border-theme focus-within:border-[var(--primary)] rounded-xl px-2 py-1.5 bg-theme-card/50 focus-within:bg-theme-card w-32 justify-center mx-auto text-theme-primary">
                               <input 
                                 type="number" 
                                 min="0"
                                 step="any"
                                 className="w-16 text-center font-bold text-sm bg-transparent border-0 p-0 focus:ring-0 focus:outline-none"
                                 value={row.weight || ''}
                                 onChange={(e) => handleUpdateRowField(row.id, 'weight', Math.max(0, parseFloat(e.target.value) || 0))}
                                 onKeyDown={handleInputKeyDown}
                               />
                               <span className="text-[10px] uppercase font-black text-theme-secondary">kg</span>
                             </div>
                            </td>

                           {/* Peso (kg)/ Animal */}
                           <td style={colStyles[2]} className="p-3 text-center font-mono text-sm text-theme-primary font-semibold whitespace-nowrap align-middle">
                             {averageWeight.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 5 })} kg
                            </td>

                           {/* Arrobas da linha = peso vivo ÷ 30 (calculado, NÃO EDITÁVEL) */}
                           <td style={colStyles[3]} className="p-3 text-center font-mono text-sm text-theme-primary font-semibold whitespace-nowrap align-middle">
                             {divisionBy15.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 5 })} @
                            </td>

                           {/* Parcial de Arroba por Animal */}
                           <td style={colStyles[4]} className="p-3 text-center font-mono text-sm text-theme-primary font-semibold whitespace-nowrap align-middle">
                             {parcialArrobaAnimal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 5 })} @
                            </td>

                           {/* Valor Arroba R$ */}
                           <td style={colStyles[5]} className="p-3 text-center align-middle">
                             <div className="inline-flex items-center gap-1 border border-theme focus-within:border-[var(--primary)] rounded-xl px-2 py-1.5 bg-theme-card/50 focus-within:bg-theme-card w-32 justify-center mx-auto text-theme-primary">
                               <span className="text-[10px] font-black text-theme-secondary">R$</span>
                               <input 
                                 type="number" 
                                 step="any"
                                 min="0"
                                 className="w-16 text-center font-bold text-sm bg-transparent border-0 p-0 focus:ring-0 focus:outline-none"
                                 value={row.arrobaValue || ''}
                                 onChange={(e) => handleUpdateRowField(row.id, 'arrobaValue', Math.max(0, parseFloat(e.target.value) || 0))}
                                 onKeyDown={handleInputKeyDown}
                               />
                             </div>
                            </td>

                           {/* Valor parcial/ animal - CENTER ALIGNED! */}
                           <td style={colStyles[6]} className="p-3 text-center font-mono text-sm text-theme-primary font-bold whitespace-nowrap align-middle">
                             {valorParcialAnimal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 5 })}
                            </td>

                           {/* Parcial Total - CENTER ALIGNED! */}
                           <td style={colStyles[7]} className="p-3 text-center font-mono text-sm text-theme-primary font-black whitespace-nowrap align-middle">
                             {parcialTotal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 5 })}
                            </td>

                           {/* Excluir linha */}
                           <td style={colStyles[8]} className="p-3 text-center align-middle">
                             <button 
                               onClick={() => handleDeleteRow(row.id)}
                               className="p-1 px-1.5 text-theme-secondary hover:text-red-500 hover:bg-red-50 dark:bg-red-950/30 rounded-lg transition-colors mx-auto block"
                               title="Deletar linha"
                             >
                               <Trash2 size={14} />
                             </button>
                            </td>
                         </motion.tr>
                       );
                     })}
                  </AnimatePresence>

                  {/* !!! AS REQUESTED: Pule sempre uma linha !!! */}
                  <tr className="bg-theme-card border-b border-theme text-theme-primary">
                    <td style={{ ...colStyles[0], height: '40px' }} />
                    <td style={{ ...colStyles[1], height: '40px' }} />
                    <td style={{ ...colStyles[2], height: '40px' }} />
                    <td style={{ ...colStyles[3], height: '40px' }} />
                    <td style={{ ...colStyles[4], height: '40px' }} />
                    <td style={{ ...colStyles[5], height: '40px' }} />
                    <td style={{ ...colStyles[6], height: '40px' }} />
                    <td style={{ ...colStyles[7], height: '40px' }} />
                    <td style={{ ...colStyles[8], height: '40px' }} />
                  </tr>

                  {/* !!! AS REQUESTED: Totais Row in order: 
                     "Quantidade total, peso total, divisão por 15, valor da arroba, total por unidade e total por quantidade" 
                  !!! */}
                  <tr className="bg-theme-card font-black border-t-2 border-theme text-theme-primary">
                    {/* Quantidade total */}
                    <td style={colStyles[0]} className="p-4 px-2 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Qtd Total</div>
                      <span className="text-xs font-black text-theme-primary block whitespace-nowrap">
                        {totals.qTotal} <span className="text-[10px] font-medium text-theme-secondary">cab.</span>
                      </span>
                    </td>

                    {/* Peso total sum */}
                    <td style={colStyles[1]} className="p-4 px-2 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Peso Total</div>
                      <span className="text-xs font-black text-theme-primary block whitespace-nowrap">
                        {totals.weightSum.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 5 })} kg
                      </span>
                    </td>

                    {/* Peso (kg)/ Animal (Average Weight per head) */}
                    <td style={colStyles[2]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Média kg/Animal</div>
                      <span className="text-xs font-black text-theme-primary block whitespace-nowrap">
                        {totals.averageWeight.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 5 })} kg
                      </span>
                    </td>

                    {/* Total de arrobas (peso vivo ÷ 30) */}
                    <td style={colStyles[3]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Total de Arrobas</div>
                      <span className="text-xs font-black text-theme-primary font-mono whitespace-nowrap block">
                        {totals.totalDivisionBy15.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 5 })} @
                      </span>
                    </td>

                    {/* Parcial de Arroba por Animal (Sum/Avg) */}
                    <td style={colStyles[4]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Média @/Animal</div>
                      <span className="text-xs font-black text-theme-primary font-mono whitespace-nowrap block">
                        {totals.averageArrobas.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 5 })} @
                      </span>
                    </td>

                    {/* Valor da Arroba (Weighted Price Average) */}
                    <td style={colStyles[5]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Valor da Arroba</div>
                      <span className="text-xs font-bold text-orange-600 font-mono whitespace-nowrap">
                        {totals.weightedArrobaValue === null
                          ? '—'
                          : totals.weightedArrobaValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 5 })}
                       </span>
                    </td>

                    {/* Valor parcial/ animal (Average Value per Head) - CENTER ALIGNED! */}
                    <td style={colStyles[6]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1">Valor parcial/ animal</div>
                      <span className="text-sm font-black text-theme-primary font-mono whitespace-nowrap">
                        {totals.averageValuePerHead.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 5 })}
                      </span>
                    </td>

                    {/* Total por quantidade - CENTER ALIGNED! */}
                    <td style={colStyles[7]} className="p-4 text-center">
                      <div className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider mb-1 text-orange-600">Total Geral</div>
                      <span className="text-base font-black text-theme-primary font-mono bg-orange-100 dark:bg-orange-900/30 px-3 py-1.5 rounded-xl border border-orange-200 dark:border-orange-800 whitespace-nowrap inline-block">
                        {totals.totalQuantityValue.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 5 })}
                      </span>
                    </td>

                    {/* Empty cell for column matching delete actions */}
                    <td style={colStyles[8]} className="p-4"></td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Quick action footer */}
            <div className="p-5 bg-theme-card border-t border-theme flex items-center justify-between text-theme-primary">
              <button 
                onClick={handleAddRow}
                className="btn-outline px-4 py-2.5 text-xs"
              >
                <Plus size={14} /> Adicionar Nova Linha
              </button>
              
              <div className="text-[10px] text-theme-secondary uppercase font-bold flex items-center gap-1">
                <Sparkles size={12} className="text-orange-500 animate-spin" /> Digite diretamente nas celulas para recalcular
              </div>
            </div>
          </div>

          {/* Levar as pesagens da planilha salva para o histórico de peso dos lotes */}
          {planilhaAtiva && (
            <div className="bg-theme-card border border-theme rounded-3xl p-4 px-6 shadow-xs text-theme-primary flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {planilhaAtiva.registradoNoHistoricoEm ? (
                <p className="text-xs font-bold text-green-700 dark:text-green-300 flex items-center gap-1.5">
                  <Check size={14} /> Registrada no histórico dos lotes em {dataLocal(planilhaAtiva.registradoNoHistoricoEm).toLocaleDateString('pt-BR')}
                </p>
              ) : (
                <>
                  <p className="text-xs text-theme-secondary leading-snug font-medium">
                    {motivoSemRegistro ?? 'Grava o peso por animal das linhas carregadas de lotes (só as que tiveram o peso trocado pelo da balança) no histórico de peso de cada lote.'}
                  </p>
                  <label className="text-[11px] font-semibold text-theme-secondary shrink-0">
                    Data da pesagem
                    <input
                      type="date"
                      max={hojeISO()}
                      value={dataPesagemInput || (isNaN(dataLocal(planilhaAtiva.date).getTime()) ? '' : isoLocal(dataLocal(planilhaAtiva.date)))}
                      onChange={(e) => setDataPesagemInput(e.target.value)}
                      className="block mt-1 border border-theme rounded-xl px-3 py-1.5 text-xs bg-theme-card text-theme-primary"
                    />
                  </label>
                  <button
                    onClick={handleRegistrarNoHistorico}
                    disabled={!!motivoSemRegistro || registrando}
                    className="btn-primary px-4 py-2.5 text-xs disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    <Scale size={14} /> {registrando ? 'Registrando...' : 'Registrar no histórico dos lotes'}
                  </button>
                </>
              )}
            </div>
          )}

          {/* Notes and description */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-theme-card p-6 rounded-3xl border border-theme text-theme-primary">
            <div className="md:col-span-2 space-y-2">
              <label className="text-xs font-bold uppercase text-theme-secondary">Observações de Lote / Observações Gerais</label>
              <textarea 
                value={sheetNotes}
                onChange={(e) => setSheetNotes(e.target.value)}
                placeholder="Exemplo: Vacina aplicada, condições climáticas do dia, destino do lote..."
                className="w-full bg-theme-card border border-theme focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]/20 focus:outline-none p-4 rounded-2xl text-xs font-semibold leading-relaxed h-20 shadow-theme text-theme-primary placeholder:text-theme-secondary"
              />
            </div>
            
            <div className="p-4 bg-theme-card rounded-2xl border border-theme space-y-3 shadow-xs text-theme-primary">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-theme-primary">
                <TrendingUp size={16} /> Resumo Prático
              </div>
              <ul className="text-[11px] text-theme-secondary space-y-1.5 leading-snug font-medium list-disc list-inside">
                <li><strong>Arrobas (@)</strong> = peso vivo total da linha ÷ 30. A arroba é de 15 kg de carcaça e a planilha considera rendimento de carcaça fixo de 50% (peso vivo ÷ 2 ÷ 15).</li>
                <li><strong>Média @/Animal</strong> = arrobas da linha ÷ quantidade de animais da linha.</li>
                <li><strong>Valor parcial/ animal</strong> = Média @/Animal × Valor da Arroba.</li>
                <li><strong>Total Geral</strong> da linha = Valor parcial/ animal × quantidade (o mesmo que arrobas × valor da arroba).</li>
                <li>No rodapé, o <strong>Valor da Arroba</strong> é a média ponderada pelas arrobas de cada linha, e o <strong>Valor parcial/ animal</strong> é o Total Geral ÷ total de cabeças.</li>
                <li><strong>Registrar no histórico dos lotes</strong> (planilha salva): nas linhas vindas de "Carregar de Lotes de Animais", grava o peso por animal (arredondado a 0,1 kg) no histórico de peso do lote, na data da pesagem escolhida (de início, a data da planilha), e o peso médio do lote passa a ser o da pesagem mais recente. Ao carregar, a linha vem com o peso já cadastrado do lote: troque pelo peso da balança — linha com o peso igual ao cadastrado é pulada. Lotes vendidos ou excluídos e pesagens já registradas também são pulados. Isso é feito uma vez por planilha; mudanças depois não vão para o histórico.</li>
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-between bg-theme-card border border-theme rounded-3xl p-4 px-6 shadow-xs text-theme-primary">
            <button 
              onClick={() => setActiveTab('sheets')}
              className="btn-outline px-4 py-2 text-xs"
            >
              ← Voltar para Minhas Planilhas
            </button>

            {/* Excluir aparece para qualquer planilha já salva (pede confirmação no modal abaixo). */}
            {activeSheetId && activeSheetSaved && (
              <button 
                onClick={() => handleDeleteSheet(activeSheetId)}
                className="btn-outline text-red-500 hover:bg-red-50 dark:bg-red-950/30 hover:text-red-600 border-red-200 dark:border-red-800 text-xs flex items-center gap-1.5"
              >
                <Trash2 size={14} /> Excluir Planilha
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Exclusão */}
      <AnimatePresence>
        {deletingSheetId && (
          <div className="fixed inset-0 bg-[#2d2a26]/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="bg-theme-card rounded-3xl border border-theme shadow-xl p-6 max-w-sm w-full space-y-4 text-theme-primary"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 text-red-500">
                <div className="p-3 bg-red-50 dark:bg-red-950/30 rounded-2xl border border-red-100 dark:border-red-800">
                  <Trash2 size={24} />
                </div>
                <div>
                  <h3 className="font-serif italic font-bold text-lg text-theme-primary">Deletar Planilha</h3>
                  <p className="text-[10px] uppercase font-black tracking-wider text-red-500/80">Ação irreversível</p>
                </div>
              </div>

              <p className="text-xs text-theme-secondary leading-relaxed font-semibold">
                Deseja realmente deletar esta planilha? Todos os dados de pesagem salvos nela serão excluídos permanentemente.
              </p>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingSheetId(null)}
                  className="btn-outline px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteSheet}
                  className="btn-primary px-4 py-2 text-xs bg-red-500 hover:bg-red-600"
                >
                  Excluir Planilha
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}