/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Termos e Condições de Uso — texto único, usado em dois lugares:
//   1. na tela de login (link "Termos e Condições" + caixa de aceite);
//   2. no bloqueio de NOVO ACEITE, que aparece para quem já está logado
//      sempre que VERSAO_DOS_TERMOS muda.
// Antes o texto vivia dentro do App.tsx, só na tela de login. Quem já
// estava com a sessão aberta nunca via uma versão nova — a troca de
// versão era só um registro, não um pedido de aceite.

import { useState } from 'react';
import { APP_VERSAO, EM_BETA, EMAIL_SUPORTE } from '../lib/versao';
import { EMPRESA } from '../lib/empresa';

/**
 * Versão dos Termos. AO ALTERAR O TEXTO ABAIXO, MUDE ESTA DATA: todo
 * usuário logado cuja versão aceita for diferente é obrigado a aceitar
 * de novo antes de continuar usando o app.
 */
export const VERSAO_DOS_TERMOS = '2026-12-14';

// ACEITE FEITO NA TELA DE LOGIN.
// A caixa "Li e aceito" é marcada ANTES de existir um uid. Guardamos a
// versão aqui; quando o login termina, o App grava o aceite no registro
// DAQUELA conta (userDirectory/{uid}) e só então limpa a marca. Enquanto
// a marca existe, o pedido de novo aceite não aparece — a pessoa acabou
// de aceitar.
//
// (Antes, o login tentava gravar o aceite com o uid devolvido pelas
// funções de login — que não devolviam nada. O aceite do login nunca foi
// gravado; a versão aceita não ficava registrada para ninguém.)
let aceiteDoLogin: string | null = null;
export function marcarAceiteNoLogin(versao: string) {
  aceiteDoLogin = versao;
}
export function aceiteDoLoginPendente(versao: string): boolean {
  return aceiteDoLogin === versao;
}
export function limparAceiteDoLogin() {
  aceiteDoLogin = null;
}

// Aceite já gravado nesta aba, POR CONTA: o snapshot do Firestore pode
// demorar um instante para trazer a versão nova, e sem isto o pedido
// piscaria de novo. Guardar o uid evita que o aceite da conta A esconda
// o pedido da conta B que entrar depois na mesma aba.
let aceitoNestaSessao: { uid: string; versao: string } | null = null;
export function marcarAceiteNestaSessao(uid: string, versao: string) {
  aceitoNestaSessao = { uid, versao };
}
export function aceitouNestaSessao(uid: string, versao: string): boolean {
  return !!aceitoNestaSessao && aceitoNestaSessao.uid === uid && aceitoNestaSessao.versao === versao;
}

export function TextoDosTermos() {
  return (
    <>
      <p className="font-bold text-sm text-theme-primary">TERMOS DE USO — AGRO GESTÃO</p>

      {/* A cláusula do beta vem ANTES da numeração e em
          destaque: quem aceita os Termos precisa saber que
          está entrando num teste antes de ler qualquer
          outra coisa, não na cláusula 14. */}
      {EM_BETA && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3 space-y-2">
          <p className="font-bold text-sm text-amber-900 dark:text-amber-200">
            VERSÃO {APP_VERSAO.toUpperCase()} — VERSÃO DE TESTES
          </p>
          <p className="text-amber-900/90 dark:text-amber-200/90">
            O Agro Gestão está em versão <strong>{APP_VERSAO}</strong>: um estágio de testes, em
            desenvolvimento ativo, que <strong>PODE CONTER ERROS</strong>. Preços, datas, cálculos,
            alertas e respostas do Consultor Rural podem aparecer incorretos, desatualizados ou
            incompletos, e funções podem mudar ou sair do ar sem aviso. Confira sempre na fonte
            original antes de fechar qualquer negócio.
          </p>
          <p className="text-amber-900/90 dark:text-amber-200/90">
            Encontrou um erro? Avise pelo link no rodapé de qualquer tela do aplicativo, ou escreva
            para <strong className="text-theme-primary">{EMAIL_SUPORTE}</strong>. Cada aviso ajuda a
            corrigir mais rápido.
          </p>
          <p className="text-amber-900/90 dark:text-amber-200/90">
            A plataforma, seus criadores, desenvolvedores, sócios e parceiros <strong>não se
            responsabilizam</strong> por perdas, prejuízos ou decisões tomadas com base nas
            informações exibidas nesta versão de testes, nos termos da cláusula 9 abaixo. O uso é
            por sua conta e risco.
          </p>
        </div>
      )}

      <p><strong>1. Aceitação dos Termos.</strong> Ao criar uma conta, marcar a caixa de aceite ou simplesmente usar o Agro Gestão, você concorda integralmente com estes Termos. Se você não concorda com algum ponto, a orientação é simples: não use o aplicativo, e caso já tenha instalado, desinstale-o. O uso continuado do aplicativo, a partir de agora, é considerado como sua concordância expressa com estes Termos.</p>

      <p><strong>2. O que é o serviço.</strong> O Agro Gestão é um sistema de gestão rural (rebanho, agricultura, financeiro, clima e módulos correlatos) oferecido "como está" e "conforme disponível", sem garantia de disponibilidade ininterrupta, ausência de erros, ou adequação a uma finalidade específica.</p>

      <p><strong>3. Cadastro e responsabilidade pela conta.</strong> Você é responsável por manter a confidencialidade da sua senha e por todas as atividades realizadas na sua conta. Informações incorretas, desatualizadas ou incompletas cadastradas por você são de sua exclusiva responsabilidade.</p>

      <p><strong>4. Teste grátis e assinatura.</strong> Toda nova conta tem <strong>7 (sete) dias de acesso completo e gratuito</strong>, sem necessidade de cadastrar qualquer forma de pagamento. Após esse período, você será convidado a assinar um plano para continuar testando por mais 7 dias (14 dias no total) — durante esses 7 dias, você pode cancelar a qualquer momento sem que nenhum valor seja cobrado. Se você não cancelar até o fim desse prazo, a primeira mensalidade é debitada automaticamente. Encerrado o prazo de 14 dias sem uma assinatura ativa, a conta passa a <strong>somente leitura</strong>: você continua vendo e exportando tudo o que já cadastrou — o seu histórico não é apagado nem fica inacessível por falta de pagamento —, mas não é possível cadastrar nem alterar nada, e as telas de <strong>Cotações</strong> e <strong>Consultor Rural IA</strong> ficam indisponíveis até a regularização. O mesmo vale para assinatura suspensa ou bloqueada. <strong>Cancelamento:</strong> quem cancela continua com acesso completo até o fim do período já pago (ou até o fim dos 14 dias de teste, se ainda estiver neles); só depois disso a conta passa a somente leitura. A cobrança é recorrente, através de gateways de pagamento parceiros (como Mercado Pago, Stripe ou PayPal). O acesso pode ser suspenso ou bloqueado em caso de inadimplência, sem prejuízo da cobrança dos valores já devidos. Você pode cancelar sua assinatura a qualquer momento pela própria tela do aplicativo: a cobrança recorrente é cancelada no meio de pagamento e você mantém o acesso completo até o fim do período já pago. <strong>Renovação:</strong> a assinatura é renovada automaticamente a cada período pelo valor do plano mostrado na tela "Minha Assinatura" no momento da contratação; qualquer mudança de preço é avisada com antecedência e só vale a partir do período seguinte. <strong>Reembolso (direito de arrependimento):</strong> você pode desistir da contratação em até 7 (sete) dias corridos contados da primeira cobrança e receber de volta o valor integral pago, conforme o art. 49 do Código de Defesa do Consumidor, pedindo pelo e-mail de suporte. O estorno é feito no mesmo meio de pagamento usado, no prazo do próprio meio de pagamento. O administrador também pode suspender, bloquear ou cancelar contas a seu critério, inclusive por uso indevido, fraude ou violação destes Termos — nesses casos a conta passa a somente leitura imediatamente, sem o período restante.</p>

      <p><strong>5. Localização (GPS).</strong> Algumas funções (como alertas climáticos e o Consultor Rural) precisam saber onde fica sua propriedade, e por isso podem solicitar acesso à sua localização ou pedir que você a cadastre manualmente. Esse acesso é sempre opcional e usado exclusivamente para o funcionamento dessas funções — se você não permitir o acesso, apenas essas funções específicas ficam indisponíveis; o restante do aplicativo continua funcionando normalmente.</p>

      <p><strong>6. Privacidade e LGPD.</strong> Tratamos seus dados pessoais em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018). Coletamos apenas os dados necessários para o funcionamento do aplicativo (como e-mail, nome da propriedade, cidade e, se você informar, data de aniversário). Você pode solicitar a qualquer momento a exclusão da sua conta e dos seus dados, entrando em contato pelo e-mail de suporte abaixo. A <strong>Política de Privacidade</strong> e a <strong>Política de Cookies</strong>, disponíveis no rodapé de todas as telas e nos endereços /privacidade e /cookies, detalham quais dados coletamos, para quê, com quem compartilhamos, por quanto tempo guardamos e como exercer seus direitos. <strong>Inteligência artificial:</strong> quando você usa o Consultor Rural IA, a análise de foto de animais ou de pasto, ou a sugestão de capacidade de pasto, o conteúdo é transmitido a um serviço de inteligência artificial de terceiros apenas para gerar a resposta: no Consultor, a pergunta e os dados cadastrados da propriedade ativa (contas a pagar e a receber, talhões, animais cadastrados individualmente, reprodução, sanidade, leite, dados dos documentos como título e vencimento, máquinas, manutenções, estoque e o clima do local) — sem seu e-mail, senha e sem os arquivos ou fotos dos documentos; nas análises, a foto enviada; na capacidade, o tamanho do pasto, as gramíneas, a categoria dos animais e o objetivo. Conforme a configuração do serviço, o provedor pode ser Google (Gemini), OpenAI, Anthropic, Groq, Mistral, DeepSeek, Hugging Face ou Pollinations, e os dados podem ser processados fora do Brasil. Se não quiser esse envio, não use essas funções — o restante do aplicativo funciona sem elas.</p>

      <p><strong>7. O que NÃO coletamos nem guardamos.</strong> O Agro Gestão não solicita, não processa e não armazena dados bancários, número de cartão de crédito, CVV, senhas de banco ou qualquer dado sensível de pagamento — essas informações, quando aplicável, são digitadas diretamente nas telas seguras dos gateways de pagamento parceiros (Mercado Pago, PayPal, processadoras de cartão), nunca dentro do nosso próprio sistema. Também não coletamos dados sensíveis (como origem racial, convicção religiosa, opinião política, dado de saúde ou biometria) além do estritamente necessário ao uso do aplicativo.</p>

      <p><strong>8. Publicidade.</strong> O aplicativo pode exibir conteúdo publicitário de terceiros em espaços próprios e identificados com o selo "Publicidade", em telas como Painel, Cotações, Consultor Rural IA, Estoque e Suprimentos, Cálculo Nutrição, Animais e Pastos. Não nos responsabilizamos pelo conteúdo, veracidade ou pelas transações realizadas com anunciantes — qualquer negociação com um anunciante é de responsabilidade exclusiva das partes envolvidas.</p>

      <p><strong>9. Isenção de responsabilidade e limitação de responsabilidade.</strong> Todo conteúdo informativo exibido pelo Agro Gestão — incluindo, sem limitação, previsões e alertas climáticos, cotações e preços de mercado (atuais, futuros/B3 e internacionais, de boi gordo, grãos, café, moedas, ouro, criptoativos e quaisquer outros produtos), dados e sugestões relacionados a animais, rebanho, reprodução e sanidade, dados e recomendações de agricultura e manejo de lavoura, cálculos financeiros, e respostas geradas pelo Consultor Rural (incluindo por inteligência artificial) — é fornecido exclusivamente a título de referência e apoio à decisão, sem qualquer garantia de exatidão, integralidade, atualidade ou adequação a uma finalidade específica. Este conteúdo NÃO constitui aconselhamento profissional de nenhuma natureza (financeiro, agronômico, veterinário, contábil, jurídico ou de investimento) e não substitui a avaliação de um profissional qualificado.</p>
      <p>Parte relevante desse conteúdo é obtida de fontes de terceiros (como CEPEA/ESALQ, B3, Banco Central do Brasil, Scot Consultoria, Datagro, CNA, Notícias Agrícolas, exchanges de criptoativos, serviços de geolocalização e provedores de dados meteorológicos), sobre as quais o Agro Gestão não tem controle, não audita e não garante a correção, atualidade ou disponibilidade contínua. Falhas, atrasos, indisponibilidades ou imprecisões nessas fontes podem refletir diretamente no aplicativo, sem que isso configure defeito do serviço.</p>
      <p>É de responsabilidade única e exclusiva do usuário e produtor rural conferir, validar de forma independente e decidir, por sua conta e risco, sobre qualquer ação prática tomada com base nas informações do aplicativo — incluindo, sem limitação, decisões de compra, venda, investimento, plantio, colheita, aplicação de insumos, manejo sanitário ou reprodutivo do rebanho, ou qualquer outra decisão operacional, comercial ou financeira da atividade rural. Na máxima extensão permitida pela legislação aplicável, o Agro Gestão, seus desenvolvedores, sócios, administradores, a empresa responsável pelo aplicativo e seus parceiros (incluindo provedores de dados, gateways de pagamento e fontes de informação de terceiros citadas acima) não se responsabilizam civilmente por qualquer perda, dano direto, indireto, incidental, consequencial, lucro cessante, perda de oportunidade ou prejuízo patrimonial de qualquer natureza decorrente de decisões tomadas — ou deixadas de tomar — com base, total ou parcial, em informações fornecidas pelo aplicativo, ainda que o Agro Gestão tenha sido avisado da possibilidade de tais danos. Esta cláusula limita responsabilidade civil na forma da lei — ela não afasta, e não tem o poder de afastar, eventual responsabilidade criminal, que é sempre apurada e determinada exclusivamente pelas autoridades e pelo Poder Judiciário competentes, conforme a legislação vigente.</p>

      <p><strong>10. Manutenção e disponibilidade.</strong> O Agro Gestão pode sair do ar temporariamente para manutenção, atualizações ou correções, sem aviso prévio, sempre que necessário para o bom funcionamento do serviço. Em caso de encerramento definitivo do aplicativo, você será avisado com a maior antecedência possível e receberá de volta o valor proporcional aos dias não utilizados do mês já pago da sua assinatura.</p>

      <p><strong>11. Alterações destes Termos.</strong> Podemos atualizar estes Termos periodicamente para refletir mudanças no aplicativo ou na legislação. Sempre que os Termos forem atualizados, o aplicativo exibirá a nova versão e o uso só continua depois que você a aceitar novamente. A data de cada aceite e a versão aceita ficam registradas na sua conta.</p>

      <p><strong>12. Quem somos, suporte e contato.</strong> O {EMPRESA.nomeFantasia} é oferecido por <strong>{EMPRESA.razaoSocial}</strong>, CNPJ <strong>{EMPRESA.cnpj}</strong>, com sede em {EMPRESA.endereco}. Dúvidas, pedidos de reembolso, solicitações relacionadas a dados pessoais (LGPD) ou suporte geral podem ser enviados para: <strong className="text-theme-primary">{EMAIL_SUPORTE}</strong>. O encarregado pelo tratamento de dados pessoais é {EMPRESA.encarregadoNome} ({EMPRESA.encarregadoEmail}).</p>

      <p><strong>13. Notificações push.</strong> Pouco depois do login, o aplicativo pode solicitar automaticamente ao seu navegador ou celular permissão para enviar notificações push (avisos de vencimento, comunicados do administrador e outros lembretes), sem necessidade de ação manual sua além da própria permissão do navegador. Essa solicitação automática é ativada por padrão, mas pode ser desativada a qualquer momento na tela de Configurações, através da opção "Pedir permissão de notificação automaticamente ao entrar no app" — mesmo desativada essa opção, você continua podendo ativar as notificações manualmente quando quiser, pela mesma tela. Independentemente dessa configuração, a permissão final de exibir notificações é sempre controlada pelo seu próprio navegador ou sistema operacional, podendo ser revogada por você a qualquer momento diretamente nas configurações do dispositivo.</p>

      <p className="italic">Ao aceitar estes Termos, você confirma que leu, entendeu e concorda com todo o conteúdo acima. Se, a qualquer momento, você discordar de qualquer parte, o uso do aplicativo deve ser interrompido e ele deve ser desinstalado — continuar usando significa que você permitiu e aceitou.</p>
    </>
  );
}

interface ReaceiteProps {
  /** Grava o aceite; se rejeitar (lançar), a tela mostra o erro. */
  onAceitar: () => Promise<void>;
  onSair: () => void;
  /** true quando a conta nunca teve aceite registrado (conta antiga). */
  semRegistroAnterior: boolean;
}

/**
 * Bloqueio de tela inteira: os Termos mudaram e o uso só continua depois
 * de aceitar a versão nova. A alternativa é sair da conta.
 */
export function ReaceiteDosTermos({ onAceitar, onSair, semRegistroAnterior }: ReaceiteProps) {
  const [marcado, setMarcado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function aceitar() {
    if (!marcado || gravando) return;
    setGravando(true);
    setErro(null);
    try {
      await onAceitar();
    } catch {
      // Sem registro gravado, não há aceite — a tela não libera o app.
      setErro('Não foi possível registrar o seu aceite agora. Verifique a conexão e tente novamente.');
      setGravando(false);
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-[100]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-reaceite"
    >
      <div className="bg-theme-card rounded-3xl border border-theme shadow-2xl p-6 max-w-lg w-full max-h-[90vh] flex flex-col">
        <h2 id="titulo-reaceite" className="font-serif italic font-bold text-2xl text-[var(--primary)] mb-1">
          Termos e Condições atualizados
        </h2>
        <p className="text-xs text-theme-secondary mb-4">
          {semRegistroAnterior
            ? 'Não encontramos o registro do seu aceite dos Termos. Leia e aceite a versão atual para continuar usando o aplicativo.'
            : 'Os Termos e Condições de Uso mudaram. Leia e aceite a nova versão para continuar usando o aplicativo.'}
          {' '}Versão de {VERSAO_DOS_TERMOS.split('-').reverse().join('/')}.
        </p>
        <div className="overflow-y-auto pr-2 space-y-4 text-xs text-theme-secondary leading-relaxed flex-1 border border-theme rounded-xl p-3">
          <TextoDosTermos />
        </div>
        <label className="flex items-start gap-2 mt-4 text-xs text-theme-primary cursor-pointer">
          <input
            type="checkbox"
            checked={marcado}
            onChange={e => setMarcado(e.target.checked)}
            className="mt-0.5"
          />
          <span>Li e aceito a nova versão dos Termos e Condições de Uso.</span>
        </label>
        {erro && <p className="text-[11px] text-red-500 mt-2">{erro}</p>}
        <div className="mt-4 flex gap-3 pt-3 border-t border-theme">
          <button
            onClick={aceitar}
            disabled={!marcado || gravando}
            className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 px-4 rounded-xl font-bold transition-all text-xs disabled:opacity-50"
          >
            {gravando ? 'Registrando...' : 'Aceitar e continuar'}
          </button>
          <button
            onClick={onSair}
            className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2.5 px-4 rounded-xl font-semibold transition-all text-xs"
          >
            Não aceito — sair
          </button>
        </div>
      </div>
    </div>
  );
}
