/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import {
  X, ChevronDown, HelpCircle, LayoutDashboard, Building2, Beef, Wheat, Wallet,
  Tractor, UserCog, FileText, Sparkles, Users, Receipt, Package, PawPrint,
  Scale, MapIcon, Calendar, BarChart3, Leaf, Settings, CloudSun, Bell, Moon,
  CreditCard, Image as ImageIcon, Smartphone, ShieldAlert, DollarSign, AlertCircle, Megaphone, MapPin, BadgeCheck,
} from 'lucide-react';
import { APP_VERSAO, EMAIL_SUPORTE, EM_BETA } from '../lib/versao';

interface Section {
  icon: typeof LayoutDashboard;
  title: string;
  content: string[];
}

const SECTIONS: Section[] = [
  {
    icon: LayoutDashboard,
    title: 'Painel',
    content: [
      'Visão geral da fazenda: gastos totais, total de animais, custo por cabeça e ganho de peso mensal.',
      'O card de data (com o ícone de sol/nuvem) é clicável e leva direto para o Clima Agora.',
      'Se a cidade não estiver informada, aparece o link "Detectar minha localização" — pede permissão do navegador e preenche sozinho, via GPS.',
      'O painel "Alertas Climáticos" mostra restrições do dia (chuva forte, vento, calor, geada) para a propriedade ativa — usa a localização cadastrada em Propriedades; se a propriedade não tiver, usa a localização salva pelo botão "Detectar localização" do Painel.',
      'O painel "Outros módulos" resume Financeiro, Agricultura, Pecuária Profissional, Máquinas e Documentos, com atalho direto ao clicar em cada card.',
    ],
  },
  {
    icon: DollarSign,
    title: 'Cotações',
    content: [
      'No topo, mostra a cotação do Dólar, Euro, Iene, Yuan, Ouro, Bitcoin e Petróleo, atualizada a cada consulta. Cada card diz de qual fonte veio aquele número. Compra e venda só aparecem separadas quando a fonte publica as duas (caso do Banco Central/PTAX e das corretoras de cripto); nas demais é uma cotação de referência só — o app não calcula spread por conta própria.',
      'Toque em "Produto selecionado" para abrir a lista completa de produtos (Boi Gordo, Vaca, Novilha, Café Arábica/Conilon, Algodão, Soja, Milho, Trigo, Laranja, Açúcar, Suínos, Frango, Leite, Arroz, Feijão, Cacau, Amendoim, Sorgo, Ovos, Mandioca, Frutas e mais) — escolha e toque em "Ok" para carregar.',
      'Escolha o estado no primeiro campo para restringir a lista de cidades disponíveis; o campo de busca ao lado mostra sozinho as cidades que realmente têm dado para o produto escolhido. O botão "Usar minha localização" preenche isso automaticamente.',
      'Se a cidade exata não tiver dado, o app busca o local mais próximo (mesmo estado) antes de cair no preço geral do Brasil — sempre avisando qual dos três casos aconteceu.',
      'Os resultados aparecem em 3 blocos, sempre nessa ordem: 🇧🇷 Preço Atual no Brasil, depois 📈 Futuro B3, e por fim 🌍 Mercado Internacional (com o preço equivalente nos Estados Unidos via CBOT/ICE/CME — Europa e China ainda não têm fonte gratuita confiável disponível).',
      'Quando você digita uma cidade específica (com o estado selecionado), aparece também um bloco "📍 Cotações em [cidade] (Agrolink)" — uma fonte com cobertura por município exato, que complementa os dados principais.',
      'Os dados vêm de fontes públicas do mercado (CEPEA/ESALQ, B3, Scot Consultoria, Datagro, IMEA, Agrolink), consolidadas principalmente pelo Notícias Agrícolas — os links para as fontes completas ficam no fim da tela.',
    ],
  },
  {
    icon: BadgeCheck,
    title: 'Fontes Verificadas de Cotação',
    content: [
      'Na tela de Cotações, o bloco "Cotações de fontes cadastradas" mostra preços publicados pelas próprias empresas (frigoríficos, cooperativas, compradores), cada um com o nome da empresa, a praça e a data e hora em que foi publicado.',
      'Cada preço fica 7 dias no ar, contando o dia em que foi publicado, e sai sozinho às 23:59 (horário de Brasília) do 7º dia — por exemplo, publicado na segunda às 8h, some no domingo às 23:59. Assim a tela nunca mostra preço velho. Se a empresa alterar o preço ou tocar em "Confirmar preço" (mesmo preço, ainda válido), ele fica no ar por mais 7 dias. Excluir e restaurar não renovam o prazo. A tela de publicar mostra até quando o preço fica no ar, e no último dia útil do prazo (segunda a sexta, fora feriados nacionais) quem publicou recebe um aviso no app — e no celular, se ativou as notificações — para confirmar ou alterar.',
      'O selo "✓ Fonte verificada" segue só critérios objetivos: a empresa foi cadastrada pelo administrador, tem CNPJ com dígitos válidos, tem um responsável identificado, pelo menos um usuário ativo da empresa aceitou a versão atual do Termo de Responsabilidade, e a empresa está com status "Verificada" (não aparece para empresa pendente, suspensa ou inativa). O selo NÃO garante o preço: é a empresa quem responde pelo que publica.',
      'Preço à vista e preço a prazo são mostrados separados, e as médias também são calculadas separadas — um nunca entra na conta do outro. O preço a prazo sempre vem com o prazo em dias.',
      'A média só aparece depois que você escolhe um produto (misturar produtos daria um número sem sentido); se o produto tiver cotações em unidades diferentes (R$/@ e R$/kg, por exemplo), cada unidade tem a sua média. Com várias praças, a tela avisa de quantas praças é a média. Cada empresa entra com uma cotação por produto e praça: a atualizada por último.',
      'Empresas com status diferente de "Verificada" (pendente, suspensa ou inativa) ficam escondidas e fora da média — a caixa "Mostrar também fontes suspensas/não verificadas" nos filtros as mostra, com aviso em cada cartão. Uma empresa "Verificada" que está sem o selo (por exemplo, sem nenhum usuário com o termo atual aceito) continua aparecendo, com a indicação "Fonte não verificada" no cartão.',
      'FOB/CIF (quem paga o frete) e a inspeção (SIF, SIE, SIM, SISBI) são informações à parte, dadas pela empresa: use os filtros para comparar só cotações nas mesmas condições.',
      'Toda alteração fica guardada: toque em "Ver histórico" numa cotação para ver o gráfico com as duas linhas (à vista e a prazo).',
      'Se você representa uma empresa e recebeu um convite, abra o link, crie a senha e aceite o termo. Depois aparece no menu a opção "Minhas cotações (fonte)", onde você publica, altera e exclui as cotações (sempre com confirmação). Para publicar e alterar, o seu e-mail precisa estar confirmado: abra o link do e-mail de confirmação (dá para pedir de novo na própria tela). Quem é gerente da empresa também convida pessoas e suspende ou cancela o acesso dos usuários dela, na parte "Equipe da empresa".',
    ],
  },
  {
    icon: Building2,
    title: 'Propriedades',
    content: [
      'Cadastre cada fazenda, sítio, chácara, arrendamento ou parceria separadamente — todos os dados do sistema (animais, despesas, talhões etc.) ficam vinculados à propriedade ativa.',
      'Se você tem mais de uma propriedade, um seletor aparece no cabeçalho para trocar entre elas a qualquer momento.',
      'O botão "Usar minha localização atual (GPS)" no cadastro é importante: sem localização, os Alertas Climáticos e o Consultor Rural não conseguem checar o clima daquela propriedade.',
      'A unidade de área (hectare, alqueire, tarefa, etc.) é configurável por propriedade — o número digitado não é convertido automaticamente entre unidades.',
      'Excluir a única propriedade é permitido; uma nova, vazia, pode ser criada em seguida com o nome que você quiser.',
    ],
  },
  {
    icon: Beef,
    title: 'Pecuária Profissional',
    content: [
      '"Cadastro por Lote" reaproveita a tela Animais — compra, aluguel, meia, terceiros, venda e cálculo financeiro por lote.',
      '"Cadastro Individual" registra cada animal por brinco/RFID, com raça, categoria, genealogia (pais) e status.',
      '"Reprodução" registra cobertura, inseminação, IATF, diagnóstico de prenhez, parto e desmama. A previsão de parto é calculada sozinha (283 dias após a cobertura/IA/IATF), e a previsão de desmama/apartação também é calculada automaticamente a partir da data do parto (~210 dias).',
      '"Estação de Monta" organiza o período concentrado de reprodução (monta natural ou IA/IATF) — data de início, duração (60 a 120 dias, 90 é o mais recomendado), touros usados, proporção touro:vaca e lote de fêmeas. A taxa de prenhez é calculada sozinha a partir dos diagnósticos já registrados em Reprodução, e o início avisa na Central de Obrigações.',
      '"Sanidade" registra vacinas, vermífugos, medicamentos e exames, com data de reforço — esses avisos aparecem também na Central de Obrigações (sino no topo).',
      '"Produção Leiteira" registra litros por vaca ou por lote, com CCS e CBT opcionais, e soma o total do mês automaticamente.',
      'Nenhum campo é obrigatório em nenhuma dessas telas — você pode salvar preenchendo só o que quiser.',
    ],
  },
  {
    icon: Wheat,
    title: 'Agricultura',
    content: [
      '"Talhões" cadastra cada área de plantio, com cultura atual, status (ativo/em descanso/em preparo) e tipo de solo.',
      '"Planejamento Agrícola" registra o que será plantado em cada safra, com datas previstas de plantio e colheita — essas datas também avisam na Central de Obrigações.',
      '"Caderno de Campo" registra plantio, pulverização, adubação, controle de pragas/doenças e colheita, com responsável, produto e GPS. Ao registrar pulverização/aplicação foliar/controle de pragas, um aviso amarelo aparece se o clima do dia não for favorável (chuva ou vento fortes) — mas isso nunca impede de salvar.',
      '"Manejo de Pragas" registra o tipo de praga, nível de infestação e ação de controle tomada.',
      '"Pulverização Programada" planeja aplicações futuras com os parâmetros da receita agronômica: produto, alvo, dose, taxa de aplicação (L/ha), equipamento, carência antes da colheita e intervalo de reentrada na área. Avisa na Central de Obrigações conforme a data se aproxima, e mostra o aviso de clima do dia quando a data programada é hoje.',
      '"Irrigação" registra método (gotejamento, aspersão, pivô central), duração e volume de água usado.',
    ],
  },
  {
    icon: Wallet,
    title: 'Financeiro',
    content: [
      '"Contas a Pagar" e "Contas a Receber" — cadastre com descrição, valor, vencimento e centro de custo. Vencimentos próximos avisam na Central de Obrigações.',
      '"Centros de Custo" agrupa despesas/receitas por safra ou por lote de animal, para saber onde o dinheiro está sendo gasto ou ganho.',
      '"Fluxo de Caixa" mostra o saldo projetado (contas a receber em aberto menos contas a pagar em aberto) e, abaixo, o realizado por mês: contas pagas/recebidas, Despesas, pagamentos de funcionários, compras e vendas de gado dos lotes (com os custos da venda) e aluguel de pasto calculado na saída do lote. Vendas de lotes de Terceiros/Outro e lançamentos com data futura ficam de fora. Não é um extrato bancário, e um gasto lançado em dois lugares aparece duas vezes.',
    ],
  },
  {
    icon: Tractor,
    title: 'Máquinas',
    content: [
      '"Cadastro" registra trator, colheitadeira, pulverizador, caminhão etc., com placa, horímetro e consumo médio.',
      '"Manutenção" registra serviços preventivos e corretivos, com custo e o horímetro previsto para a próxima revisão.',
    ],
  },
  {
    icon: UserCog,
    title: 'RH Rural',
    content: [
      '"Equipes" agrupa funcionários por time de trabalho.',
      '"Escalas" define dias da semana e horário de cada funcionário/equipe.',
      '"Treinamentos" registra capacitações realizadas.',
      '"EPIs" controla entrega de equipamentos de segurança, com data de validade.',
      '"Certificações" registra certificados dos funcionários, com validade.',
      'Pagamentos de salário continuam na tela separada "Funcionários", no menu principal.',
    ],
  },
  {
    icon: FileText,
    title: 'Documentos',
    content: [
      'Guarda CAR, CCIR, ITR, contratos, licenças ambientais e receituários agronômicos, com data de validade.',
      'Você pode anexar uma foto ou PDF pequeno (até ~700KB) — fotos são comprimidas automaticamente. O arquivo fica guardado dentro do próprio banco de dados, sem custo extra.',
      'Documentos vencendo em até 30 dias aparecem destacados no topo da tela.',
    ],
  },
  {
    icon: Sparkles,
    title: 'Consultor Rural IA',
    content: [
      'Pergunte em português sobre clima, financeiro, talhões, rebanho, reprodução, vacinas, produção de leite, documentos, máquinas ou estoque.',
      'A pergunta e os dados já cadastrados (sem arquivos nem fotos) são enviados a um serviço de inteligência artificial externo, que responde cruzando esses dados. Cada resposta mostra se veio da IA ou do próprio aplicativo.',
      'Se a IA não responder, o aplicativo responde pelas próprias regras (por palavra-chave). Se a pergunta não for reconhecida, ele avisa e sugere os temas que consegue responder.',
      'Cada conta tem um limite diário de usos da IA (somando Consultor, análise de foto e sugestão de capacidade). Ao chegar nele, o aplicativo avisa; o limite volta no dia seguinte (horário de Brasília).',
    ],
  },
  {
    icon: Users,
    title: 'Funcionários',
    content: [
      'Cadastro de funcionários com cargo, data de admissão, férias e aviso prévio.',
      'Registro de pagamentos (salário e outros) por funcionário, com histórico.',
      'Na ficha do funcionário, a "Calculadora de encargos" mostra, para o salário digitado: INSS descontado (tabela oficial de 2026), FGTS de 8%, 13º proporcional e férias com 1/3. São valores brutos de conferência — não inclui IRRF nem INSS patronal/RAT/SENAR.',
    ],
  },
  {
    icon: Receipt,
    title: 'Despesas',
    content: [
      'Registro de despesas variáveis (não recorrentes) da fazenda, por categoria e fornecedor.',
      'Despesas com vencimento e status "pendente" aparecem na Central de Obrigações.',
    ],
  },
  {
    icon: Package,
    title: 'Estoque Suprimentos',
    content: [
      'Controle de insumos (sal, ração, sementes) e equipamentos, com quantidade, fornecedor e histórico de movimentação.',
      'Defina estoque mínimo e crítico em cada item para receber alertas visuais quando a quantidade cair muito. Com a data de validade preenchida, o item também aparece em destaque quando faltar 30 dias ou menos para vencer (ou se já tiver vencido).',
    ],
  },
  {
    icon: PawPrint,
    title: 'Animais',
    content: [
      'Cadastro de lotes de animais: próprio, aluguel, meia ou terceiros — com compra, venda, custos e receita calculados automaticamente.',
      'No tipo "Aluguel", cadastre o dia de vencimento mensal do pagamento — a Central de Obrigações avisa 2 dias antes, no dia (a partir das 8h), e destaca em vermelho se passar do prazo sem marcar como pago.',
      'Esta mesma tela também está disponível dentro de Pecuária Profissional, na aba "Cadastro por Lote" — são os mesmos dados, em dois lugares por conveniência.',
    ],
  },
  {
    icon: Scale,
    title: 'Planilha Pesagem',
    content: [
      'Calculadora de pesagem de gado: informe quantidade e peso total do lote, e o sistema calcula sozinho @ (arrobas), valor por arroba e valor total.',
      'Você pode criar várias planilhas separadas (uma por dia ou por lote) e adicionar observações gerais em cada uma.',
    ],
  },
  {
    icon: MapIcon,
    title: 'Pastos',
    content: [
      'Cadastro de cada pasto/piquete, com tamanho, gramíneas, finalidade (engorda/manutenção/finalização) e capacidade de lotação nas águas e na seca.',
      'O botão "Sugerir capacidade com IA" pede a um serviço de inteligência artificial uma estimativa de lotação a partir da gramínea e do tamanho do pasto. É só uma sugestão: confira com seu técnico antes de usar. Se a IA não responder, nada é preenchido.',
      'Defina a data do "Próximo Remanejo" para ser avisado na Central de Obrigações quando for hora de trocar os animais de pasto.',
    ],
  },
  {
    icon: Calendar,
    title: 'Tarefas',
    content: [
      'Lista de afazeres da fazenda, com prazo, prioridade, responsável e local de execução.',
      'Tarefas com prazo próximo aparecem na Central de Obrigações; marque como concluída para elas saírem da lista.',
    ],
  },
  {
    icon: BarChart3,
    title: 'Relatórios',
    content: [
      'Gráficos e resumos consolidados de gastos, produção e desempenho da fazenda ao longo do tempo.',
    ],
  },
  {
    icon: Leaf,
    title: 'Cálculo Nutrição',
    content: [
      'Calculadora de necessidades nutricionais do rebanho, com base em categoria animal e objetivo produtivo.',
    ],
  },
  {
    icon: Settings,
    title: 'Configurações',
    content: [
      'Nome da fazenda, cidade/região, data de aniversário (opcional) e outras preferências gerais do sistema.',
      'A cidade aparece no Painel e no relatório em PDF, já vem preenchida na busca de Cotações e é usada pelo administrador para enviar avisos por cidade. O nome da cidade não é usado no clima: os Alertas Climáticos usam as coordenadas cadastradas em Propriedades ou, sem elas, as salvas pelo botão "Detectar localização" do Painel.',
      'Pouco depois do login, o app tenta pedir sozinho a permissão de notificação. Alguns navegadores (Firefox e o Safari do iPhone/iPad) só mostram esse pedido depois de um toque seu — nesses, use o botão "Ativar notificações push" em Configurações. Há uma opção logo abaixo dele para desligar o pedido automático, se preferir.',
    ],
  },
  {
    icon: CreditCard,
    title: 'Minha Assinatura',
    content: [
      'Toda conta nova tem 7 dias de acesso completo e grátis, sem precisar cadastrar nenhum pagamento.',
      'Depois dos 7 dias, esta tela convida você a assinar um plano para ganhar mais 7 dias de teste (14 no total) — nesses 7 dias você pode cancelar a qualquer momento sem pagar nada. Se não cancelar até lá, a primeira mensalidade é debitada automaticamente.',
      'Se os 14 dias passarem sem uma forma de pagamento cadastrada, a conta passa a somente leitura: tudo o que você cadastrou continua visível e exportável, mas não dá para cadastrar nem alterar nada, e as telas de Cotações e Consultor Rural IA ficam fechadas até você assinar um plano. Isso vale também para quem abriu o pagamento e não concluiu: sem pagamento confirmado, o prazo do teste vale normalmente. Nesse caso você recebe um lembrete no app (e no celular, se ativou as notificações) — no máximo 3, com uma semana de intervalo.',
      'Mostra seu plano atual, valor mensal, data de validade e último pagamento, além de recomendar os outros planos disponíveis.',
      'Você pode cancelar sua assinatura a qualquer momento por aqui. A cobrança é cancelada na hora no meio de pagamento (Mercado Pago, Stripe ou PayPal), e o acesso completo continua até o fim do período já pago (a tela mostra a data); só depois a conta passa a somente leitura.',
      'A assinatura é renovada automaticamente a cada período pelo valor do plano mostrado nesta tela, até você cancelar.',
      `Reembolso: se você se arrepender, pode pedir o dinheiro de volta em até 7 dias corridos contados da primeira cobrança (direito de arrependimento, art. 49 do Código de Defesa do Consumidor). Escreva para ${EMAIL_SUPORTE} com o e-mail da sua conta; o valor integral é estornado no mesmo meio de pagamento, no prazo do próprio meio de pagamento.`,
      'Se sua conta ficar "Suspensa" ou "Bloqueada" pelo administrador, ela também passa a somente leitura (sem Cotações e Consultor Rural IA) até a situação ser regularizada.',
    ],
  },
  {
    icon: ImageIcon,
    title: 'Publicidade',
    content: [
      'Espaços de anúncio, sempre identificados com o selo "Publicidade", podem aparecer no topo das telas Painel, Cotações, Consultor IA, Estoque, Nutrição, Animais e Pastos. Quem cadastra é o administrador.',
      'O carrossel troca sozinho a cada 6 segundos, e você pode navegar pelas setas. Ele para enquanto o mouse (ou o dedo) está em cima.',
    ],
  },
  {
    icon: Smartphone,
    title: 'Instalar como aplicativo (PWA)',
    content: [
      'O Agro Gestão pode ser instalado no seu celular ou computador como um aplicativo de verdade, com ícone próprio — sem precisar baixar de nenhuma loja de aplicativos.',
      'No Chrome/Edge, procure o botão "Instalar" na barra de endereço ou no menu do navegador. No iPhone (Safari), use "Compartilhar" → "Adicionar à Tela de Início".',
      'Funciona parcialmente offline (você consegue reabrir o app sem internet, mas precisa de conexão para salvar ou carregar dados novos).',
    ],
  },
  {
    icon: CloudSun,
    title: 'Clima Agora',
    content: [
      'Previsão do tempo do site Clima Agora, aberta dentro do Agro Gestão — sem precisar sair do aplicativo.',
    ],
  },
  {
    icon: Bell,
    title: 'Central de Obrigações (sino no topo)',
    content: [
      'Reúne todos os avisos de vencimento do sistema em um só lugar: tarefas, despesas, custos fixos, aluguel de animais, vacinas, plantio/colheita, contas a pagar/receber, apartação de bezerros e remanejo de pasto.',
      'Avisos aparecem a partir de 3 dias antes do vencimento (ou 2 dias, no caso do aluguel de animais) e ficam vermelhos quando vencidos.',
      '"Fechar" apenas esconde o aviso na sua tela atual — ele volta a aparecer depois. "Concluir" marca como resolvido de verdade.',
    ],
  },
  {
    icon: Moon,
    title: 'Alternância de tema (ícone de lua/sol no topo)',
    content: [
      'Alterna entre modo verde (escuro) e modo claro. O padrão do sistema é o modo verde.',
    ],
  },
  {
    icon: ShieldAlert,
    title: 'Painel Admin (visível só para administradores)',
    content: [
      '"Visão Geral" mostra usuários ativos, assinaturas por status, receita e despesas do aplicativo.',
      '"Usuários" lista todas as contas, com busca, filtro por status (incluindo teste grátis 7 dias, teste estendido 7 dias, e inatividade de 30/60/90 dias), e botões para ativar, suspender, bloquear, cancelar ou excluir qualquer uma. O botão "Sincronizar todos os usuários do Firebase" traz de uma vez todas as contas já cadastradas, mesmo as que nunca apareceram na lista antes.',
      '"Notificações" envia avisos para todos os usuários, para um usuário específico, ou filtrado por cidade, região ou mês de aniversário — chegam tanto dentro do app quanto por notificação push (se configurada).',
      '"Publicidade" cadastra os anúncios do carrossel exibido no Painel dos usuários — banner com imagem (upload direto, comprimida automaticamente), vídeo, texto, texto com link ou imagem com link.',
      '"Despesas do App" é um registro manual dos custos do próprio negócio (hospedagem, taxas etc.), usado para calcular o resultado financeiro do aplicativo.',
    ],
  },
  {
    icon: MapPin,
    title: 'Cotações por Estado',
    content: [
      'Na tela de Cotações, a seção "Cotações por Estado" abre e fecha inteira pelo cabeçalho — vem recolhida para não encher a tela.',
      'Aberta, os 27 estados aparecem numa grade compacta. Clique num deles e o painel com os produtos abre logo abaixo, em largura total.',
      'Dentro de cada produto, a tabela mostra preço, data e fonte de cada praça. O aviso "Atenção à data" avisa quando as linhas não são todas do mesmo dia — parte da diferença de preço pode ser só o tempo passado.',
      'Estado sem nenhum produto mostra quais fontes foram consultadas. Se alguma fonte não respondeu na hora, a tela avisa que ela está indisponível agora, em vez de dizer que não há produto. Nunca inventamos um número para preencher.',
      'Administradores veem o botão "Admin" dentro de cada estado, para cadastrar um preço pesquisado localmente, com a data da cotação. Ele entra na mesma tabela, identificado como "Adicionado manualmente". Esse preço fica 7 dias no ar (contando a data da cotação) e some sozinho às 23:59 de Brasília do 7º dia; para mantê-lo, edite com a data de hoje e salve.',
    ],
  },
  {
    icon: Megaphone,
    title: 'Publicidade (Administrador)',
    content: [
      'No Painel Admin, a aba "Publicidade" cadastra os anúncios que aparecem no app.',
      'Cada anúncio pode ser texto, banner, GIF animado, vídeo do YouTube/Vimeo ou imagem com link de destino.',
      'Você escolhe em quais das sete telas ele aparece: Painel, Cotações, Consultor IA, Estoque, Nutrição, Animais e Pastos.',
      'Dá para agendar início e fim da veiculação, definir a ordem no carrossel e informar o nome do anunciante, que aparece junto do selo "Publicidade".',
      'Na tela do usuário, o carrossel troca sozinho a cada 6 segundos e PARA enquanto o mouse está em cima (ou o dedo, no celular) — para ninguém clicar no anunciante errado.',
    ],
  },
  {
    icon: AlertCircle,
    title: 'Avisar sobre um erro',
    content: [
      'No rodapé de qualquer tela há o link "Encontrou um erro? Avise aqui". Ele abre um campo para você descrever o que aconteceu.',
      'Junto com o seu texto vão automaticamente: a tela em que você estava, a versão do aplicativo, o seu e-mail de login e a identificação do navegador/aparelho. Isso evita a troca de mensagens de "em qual tela foi?" antes de alguém conseguir investigar.',
      'O aviso chega direto no Painel Admin, na aba "Avisos de Erro", e fica marcado como pendente até ser resolvido. Um selo vermelho no menu (no celular, no botão que abre o menu) mostra ao administrador quantos estão pendentes. Não é preciso ter e-mail configurado no aparelho.',
      'Se o administrador tiver ativado as notificações no celular dele, normalmente o aviso também toca lá na hora (para evitar excesso, a mesma conta gera no máximo um toque a cada 2 minutos — os avisos seguintes chegam só no Painel).',
      `Se preferir, o botão "E-mail" ao lado envia a mesma mensagem para ${EMAIL_SUPORTE}, pelo seu programa de e-mail.`,
      'Avisos sobre preço são os mais úteis de todos: diga qual produto, qual estado e o que estava estranho. Boa parte das correções recentes veio exatamente assim.',
    ],
  },
  {
    icon: ShieldAlert,
    title: `Versão ${APP_VERSAO} — leia antes de usar`,
    content: [
      `Este aplicativo está na versão ${APP_VERSAO}: uma versão de testes, em desenvolvimento ativo, que PODE CONTER ERROS.`,
      'Preços, datas, cálculos, alertas e respostas do Consultor Rural podem estar incorretos, desatualizados ou incompletos. Confira sempre na fonte original antes de fechar qualquer negócio.',
      `Encontrou algo errado? Avise pelo rodapé de qualquer tela, ou escreva para ${EMAIL_SUPORTE}. Cada aviso ajuda a corrigir mais rápido.`,
      'A plataforma, seus criadores, desenvolvedores e parceiros NÃO se responsabilizam por perdas, prejuízos ou decisões tomadas com base nas informações exibidas. O uso é por sua conta e risco.',
      'As informações do aplicativo são apoio à decisão, não aconselhamento profissional — não substituem avaliação de agrônomo, veterinário, contador, advogado ou consultor financeiro.',
      'Os dados de mercado vêm de fontes públicas de terceiros (CEPEA/ESALQ, B3, Banco Central, Scot Consultoria, Datagro, IEA-SP, Incaper, AIBA, CNA, entre outras). Falhas, atrasos ou imprecisões nessas fontes aparecem no aplicativo sem que isso seja defeito do serviço.',
      'Os Termos de Uso, a Política de Privacidade e a Política de Cookies completos estão nos links do rodapé de todas as telas (e na tela de login), e continuam valendo integralmente nesta versão de testes. Sempre que os Termos forem atualizados, o app mostra a nova versão e só continua depois de um novo aceite.',
    ],
  },
];

export default function HelpScreen({ onClose }: { onClose: () => void }) {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <div className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center p-0 md:p-4">
      <div className="bg-theme-card w-full max-w-2xl md:rounded-3xl overflow-hidden flex flex-col h-full md:h-auto md:max-h-[85vh] shadow-2xl">
        <div className="p-5 border-b border-theme flex items-center justify-between shrink-0">
          <h2 className="text-lg font-bold text-theme-primary flex items-center gap-2">
            <HelpCircle className="text-primary" size={22} /> Como usar o Agro Gestão
          </h2>
          <button onClick={onClose} className="p-2 rounded-full bg-theme-secondary text-theme-secondary hover:opacity-80">
            <X size={18} />
          </button>
        </div>

        {EM_BETA && (
          <div className="mx-5 mt-4 shrink-0 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3">
            <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
              Versão {APP_VERSAO} — pode conter erros
            </p>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-200/90 mt-1 leading-relaxed">
              Confira sempre na fonte antes de fechar negócio. Encontrou algo errado? Avise pelo rodapé de
              qualquer tela ou escreva para <strong>{EMAIL_SUPORTE}</strong>. A plataforma e seus criadores
              não se responsabilizam por decisões tomadas com base nas informações exibidas.
            </p>
          </div>
        )}

        <p className="px-5 pt-4 text-xs text-theme-secondary shrink-0">
          Toque em cada módulo abaixo para ver o que ele faz e como usar.
        </p>

        <div className="flex-1 overflow-y-auto p-5 space-y-2">
          {SECTIONS.map((section, i) => {
            const isOpen = openIndex === i;
            return (
              <div key={section.title} className="border border-theme rounded-2xl overflow-hidden">
                <button
                  onClick={() => setOpenIndex(isOpen ? null : i)}
                  className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-theme-secondary transition-colors"
                >
                  <section.icon size={18} className="text-primary shrink-0" />
                  <span className="flex-1 font-bold text-sm text-theme-primary">{section.title}</span>
                  <ChevronDown size={16} className={`text-theme-secondary shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 space-y-2 bg-theme-secondary/40">
                    {section.content.map((line, j) => (
                      <p key={j} className="text-xs text-theme-secondary leading-relaxed">• {line}</p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
