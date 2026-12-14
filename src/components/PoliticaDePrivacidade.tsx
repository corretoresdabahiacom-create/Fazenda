/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Política de Privacidade e Política de Cookies.
//
// RASCUNHO PARA REVISÃO JURÍDICA: o texto descreve o que o código faz
// hoje (o que é coletado, para quê, com quem é compartilhado), mas a
// redação final, as bases legais e os prazos precisam do aval de um
// advogado antes de valerem como documento da empresa.
//
// Ao mudar algo que o app coleta ou compartilha, atualize a seção
// correspondente aqui E a data de VERSAO_DA_POLITICA.

import { EMPRESA } from '../lib/empresa';

export const VERSAO_DA_POLITICA = '2026-12-14';

function dataBr(iso: string) {
  return iso.split('-').reverse().join('/');
}

function Identificacao() {
  return (
    <p>
      O controlador dos seus dados é <strong>{EMPRESA.razaoSocial}</strong>, inscrita no CNPJ sob o nº{' '}
      <strong>{EMPRESA.cnpj}</strong>, com sede em {EMPRESA.endereco}, responsável pelo aplicativo{' '}
      {EMPRESA.nomeFantasia}. Encarregado pelo tratamento de dados pessoais (LGPD, art. 41):{' '}
      {EMPRESA.encarregadoNome}, e-mail <strong className="text-theme-primary">{EMPRESA.encarregadoEmail}</strong>.
      Atendimento geral: <strong className="text-theme-primary">{EMPRESA.email}</strong>.
    </p>
  );
}

const DADOS_COLETADOS: { dado: string; quando: string; para: string }[] = [
  { dado: 'E-mail e nome da conta (ou os do Google, se entrar com Google)', quando: 'No cadastro', para: 'Identificar você, entrar na conta, enviar avisos da conta e de suporte' },
  { dado: 'Senha', quando: 'No cadastro', para: 'Entrar na conta. Ela é guardada pelo Firebase Authentication (Google) de forma cifrada; nós não temos acesso a ela' },
  { dado: 'Nome da fazenda, cidade e data de aniversário (opcional)', quando: 'Em Configurações', para: 'Personalizar o Painel e os relatórios, sugerir a região nas Cotações e enviar avisos por cidade' },
  { dado: 'Localização (coordenadas) da propriedade', quando: 'Se você permitir o GPS ou cadastrar à mão', para: 'Alertas climáticos e o Consultor Rural. É opcional' },
  { dado: 'Dados da sua atividade: animais, pastos, lavouras, estoque, máquinas, contas, despesas, documentos, fotos e tarefas', quando: 'Quando você cadastra', para: 'Prestar o serviço de gestão que você contratou' },
  { dado: 'Dados de funcionários (nome, função, datas de admissão, férias e pagamentos)', quando: 'Se você usar RH Rural ou Funcionários', para: 'Controle da sua folha. Você é o responsável por informar esses dados e por ter base legal para isso' },
  { dado: 'Plano, situação da assinatura, datas e identificador da cobrança no meio de pagamento', quando: 'Ao assinar', para: 'Liberar o acesso, cobrar, cancelar e dar suporte. Não recebemos número de cartão nem dados bancários' },
  { dado: 'Registro do aceite dos Termos (versão e data)', quando: 'No cadastro e a cada nova versão', para: 'Comprovar o aceite' },
  { dado: 'Token de notificação do aparelho', quando: 'Se você permitir notificações', para: 'Enviar avisos de vencimento e comunicados' },
  { dado: 'Relatos de erro: mensagem, tela, versão do app, navegador e e-mail da conta', quando: 'Quando você usa "Encontrou um erro? Avise aqui"', para: 'Investigar e corrigir o erro' },
];

const COMPARTILHAMENTOS: { quem: string; o_que: string }[] = [
  { quem: 'Google (Firebase Authentication, Cloud Firestore e Firebase Cloud Messaging)', o_que: 'Hospedagem da conta, do banco de dados e envio de notificações' },
  { quem: 'Cloudflare', o_que: 'Hospedagem do site e das funções do servidor' },
  { quem: 'Mercado Pago, Stripe e PayPal', o_que: 'Processar a assinatura: e-mail, plano e valor. Os dados do cartão você digita direto na página deles' },
  { quem: 'Provedores de inteligência artificial (Google Gemini, OpenAI, Anthropic, Groq, Mistral, DeepSeek, Hugging Face ou Pollinations, conforme a configuração)', o_que: 'Somente quando você usa o Consultor Rural IA ou as análises por foto: a pergunta, os dados da propriedade ativa ou a foto enviada, sem seu e-mail e senha' },
  { quem: 'Serviços de clima e mapas (Open-Meteo, INMET, OpenStreetMap)', o_que: 'Coordenadas da propriedade, para buscar o clima e o nome da cidade' },
  { quem: 'Autoridades públicas', o_que: 'Quando exigido por lei ou ordem judicial' },
];

/** Política de Cookies — também mostrada sozinha, pelo link do banner. */
export function TextoDeCookies() {
  return (
    <>
      <p>
        <strong>O que guardamos no seu navegador.</strong> O {EMPRESA.nomeFantasia} usa o armazenamento local do
        navegador (localStorage, sessionStorage e o banco local do Firebase) e cookies apenas para o aplicativo
        funcionar:
      </p>
      <ul className="list-disc pl-5 space-y-1">
        <li><strong>Sessão de login</strong> (Firebase Authentication): mantém você conectado.</li>
        <li><strong>Preferências</strong>: tema claro ou escuro, propriedade ativa, seções abertas no Painel.</li>
        <li><strong>Controle de avisos</strong>: lembra se o pedido de notificação já apareceu nesta sessão.</li>
        <li><strong>Modo demonstração</strong>: os dados de exemplo ficam só no seu navegador.</li>
        <li><strong>Sua escolha sobre cookies</strong>: para não perguntar de novo.</li>
      </ul>
      <p>
        Esses itens são <strong>essenciais</strong> e não podem ser desligados sem que o aplicativo pare de funcionar.
        Eles não são usados para publicidade nem para rastrear você em outros sites.
      </p>
      <p>
        <strong>Não usamos</strong> ferramentas de analytics, pixel de anúncios (como Meta Pixel ou Google Ads) nem
        cookies de rastreamento. Se isso mudar, esta política será atualizada e o aplicativo pedirá o seu
        consentimento antes de ativar qualquer uma delas.
      </p>
      <p>
        <strong>Conteúdo de terceiros.</strong> Alguns anúncios em vídeo vêm do YouTube ou do Vimeo, que podem gravar
        cookies próprios. Esses vídeos só carregam se você permitir no aviso de cookies, ou tocar em "Carregar vídeo"
        em um anúncio específico. A tela Clima Agora é um serviço nosso, aberto em outro endereço
        (climaagorav2.pages.dev), e usa a localização apenas se você permitir.
      </p>
      <p>
        <strong>Como mudar a escolha.</strong> Use o link "Preferências de cookies" no rodapé do aplicativo, ou apague
        os dados do site nas configurações do seu navegador.
      </p>
    </>
  );
}

export function TextoDaPolitica() {
  return (
    <>
      <p className="font-bold text-sm text-theme-primary">POLÍTICA DE PRIVACIDADE — {EMPRESA.nomeFantasia.toUpperCase()}</p>
      <p className="italic">Versão de {dataBr(VERSAO_DA_POLITICA)}.</p>

      <p>
        Esta política explica quais dados pessoais o {EMPRESA.nomeFantasia} coleta, por que coleta, com quem compartilha
        e quais são os seus direitos, conforme a Lei Geral de Proteção de Dados (Lei nº 13.709/2018, LGPD).
      </p>

      <p><strong>1. Quem é o responsável.</strong></p>
      <Identificacao />

      <p><strong>2. Quais dados coletamos e para quê.</strong></p>
      <div className="overflow-x-auto">
        <table className="w-full text-left border border-theme">
          <thead>
            <tr className="bg-theme-secondary">
              <th className="p-2 border border-theme">Dado</th>
              <th className="p-2 border border-theme">Quando</th>
              <th className="p-2 border border-theme">Para quê</th>
            </tr>
          </thead>
          <tbody>
            {DADOS_COLETADOS.map(l => (
              <tr key={l.dado}>
                <td className="p-2 border border-theme align-top">{l.dado}</td>
                <td className="p-2 border border-theme align-top">{l.quando}</td>
                <td className="p-2 border border-theme align-top">{l.para}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Não coletamos dados sensíveis (origem racial, religião, opinião política, saúde, biometria) nem dados de
        crianças. O aplicativo é destinado a maiores de 18 anos.
      </p>

      <p><strong>3. Bases legais.</strong> Tratamos os dados para executar o contrato de uso e de assinatura (LGPD,
        art. 7º, V); para cumprir obrigações legais, como guardar registros de acesso e documentos fiscais (art. 7º, II);
        pelo nosso legítimo interesse em manter o serviço seguro e corrigir erros (art. 7º, IX); e com o seu
        consentimento para localização, notificações e conteúdo de terceiros (art. 7º, I), que você pode retirar a
        qualquer momento.</p>

      <p><strong>4. Com quem compartilhamos.</strong> Não vendemos seus dados. Compartilhamos apenas com os
        fornecedores necessários para o serviço funcionar:</p>
      <ul className="list-disc pl-5 space-y-1">
        {COMPARTILHAMENTOS.map(c => (
          <li key={c.quem}><strong>{c.quem}</strong>: {c.o_que}.</li>
        ))}
      </ul>

      <p><strong>5. Transferência internacional.</strong> Alguns desses fornecedores guardam ou processam dados fora
        do Brasil (por exemplo, nos Estados Unidos). Nesses casos, a transferência segue o art. 33 da LGPD, com
        fornecedores que adotam cláusulas contratuais e medidas de segurança compatíveis.</p>

      <p><strong>6. Por quanto tempo guardamos.</strong> Enquanto a sua conta existir. Se você pedir a exclusão, os
        dados da conta são apagados em até 30 dias, exceto o que a lei manda guardar: registros de acesso por 6 meses
        (Marco Civil da Internet, art. 15) e dados de cobrança pelo prazo fiscal (5 anos). Relatos de erro são apagados
        quando deixam de ser necessários.</p>

      <p><strong>7. Seus direitos.</strong> Você pode, a qualquer momento e sem custo: confirmar se tratamos seus
        dados; acessar os dados; corrigir dados incompletos ou errados; pedir anonimização, bloqueio ou eliminação do
        que for desnecessário; pedir a portabilidade; saber com quem compartilhamos; retirar o consentimento; e pedir a
        exclusão da conta (LGPD, art. 18). Grande parte disso você faz no próprio app (editar e exportar relatórios).
        Para o resto, escreva para <strong className="text-theme-primary">{EMPRESA.encarregadoEmail}</strong> ou{' '}
        <strong className="text-theme-primary">{EMPRESA.email}</strong>. Respondemos em até 15 dias. Você também pode
        reclamar à Autoridade Nacional de Proteção de Dados (ANPD), em gov.br/anpd.</p>

      <p><strong>8. Segurança.</strong> Cada conta só acessa os próprios dados, por regras de acesso no banco de dados;
        a comunicação é cifrada (HTTPS); senhas e pagamentos ficam com fornecedores especializados. Nenhum sistema é
        100% seguro: se houver um incidente que possa trazer risco a você, avisaremos você e a ANPD, como manda a lei.</p>

      <p><strong>9. Cookies e armazenamento no navegador.</strong></p>
      <TextoDeCookies />

      <p><strong>10. Mudanças nesta política.</strong> Quando esta política mudar, a data acima será atualizada e o
        aplicativo avisará você. Mudanças importantes serão comunicadas com antecedência.</p>
    </>
  );
}
