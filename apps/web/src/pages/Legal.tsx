import { useEffect, type ReactNode } from 'react'
import { docsUrl } from '../lib/format'
import { Logo, Rise } from '../ui'
import { AsaasSupport } from '../components/AsaasDisclosure'
import { SmallFooter } from '../components/SmallFooter'
import '../styles/site.css'

/*
 * Privacy policy and terms of use. One column of text, same frame as the error pages. What the code does (vault,
 * encryption, retention) is described as it is; change these pages when the behavior changes.
 * Company details: fill LEGAL before publishing (razão social and CNPJ appear only when set).
 */
export const LEGAL = {
  company: 'Sarah',
  legalName: '',
  cnpj: '',
  privacyEmail: 'privacidade@sarah.rest',
  securityEmail: 'seguranca@sarah.rest',
  brandEmail: 'marca@sarah.rest',
  updated: '5 de dezembro de 2026',
}

const who = LEGAL.legalName ? `${LEGAL.legalName}${LEGAL.cnpj ? `, CNPJ ${LEGAL.cnpj}` : ''} (“Sarah”)` : 'a Sarah'
const ASAAS_LEGAL_NAME = 'Asaas Gestão Financeira Instituição de Pagamentos S.A.'

function LegalFrame({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  useEffect(() => { window.scrollTo(0, 0) }, [])
  return (
    <div className="legal">
      <header className="err-top"><a href="/" aria-label="Sarah, início"><Logo height={20} /></a></header>
      <main className="legal-body">
        <span className="kicker sweep">Atualizada em {LEGAL.updated}</span>
        <Rise as="h1" text={title} />
        <p className="legal-intro">{intro}</p>
        {children}
      </main>
      <SmallFooter theme />
    </div>
  )
}

const S = ({ id, t, children }: { id: string; t: string; children: ReactNode }) => <section id={id}><h2>{t}</h2>{children}</section>

export function Privacy() {
  return (
    <LegalFrame title="Política de privacidade" intro={<>Como {who} trata dados pessoais, segundo a Lei Geral de Proteção de Dados (Lei 13.709/2018, LGPD). Em resumo: guardamos só o que a cobrança precisa, criptografamos o que é sensível, e o número do cartão nunca passa pelo painel nem pela API.</>}>
      <S id="papeis" t="1. Quem decide o quê">
        <p><b>Lojistas</b> são as empresas que usam a Sarah para cobrar. Para os dados da conta deles (login, equipe, configurações), a Sarah é a <b>controladora</b>.</p>
        <p><b>Compradores</b> são as pessoas que pagam os lojistas. Para os dados delas, quem decide é o lojista, e a Sarah é <b>operadora</b>: trata os dados em nome do lojista e só para fazer a cobrança, avisar e conferir. Se você comprou de uma loja e quer saber o que ela faz com os seus dados, fale primeiro com ela. A Sarah ajuda a loja a responder.</p>
      </S>

      <S id="dados" t="2. Que dados tratamos">
        <ul>
          <li><b>Conta do lojista:</b> nome, e-mail e foto vindos do GitHub no login, empresas, membros da equipe e seus cargos, convites, chaves de API (guardamos só um resumo criptográfico delas), apps OAuth e registros de acesso.</li>
          <li><b>Contas de pagamento conectadas:</b> as chaves que o lojista cola em Contas conectadas. Ficam criptografadas e nunca voltam pela API.</li>
          <li><b>Comprador:</b> nome, CPF ou CNPJ, e-mail, celular e endereço, quando o lojista ou a conta de pagamento pedem; valor, forma de pagamento e situação de cada cobrança.</li>
          <li><b>Origem da venda:</b> UTMs e ids de clique de anúncio (<code>utm_*</code>, <code>src</code>, <code>sck</code>, <code>fbclid</code>, <code>gclid</code>, <code>ttclid</code>) e os identificadores dos pixels da Meta e do TikTok (<code>_fbp</code>, <code>_fbc</code>, <code>_ttp</code>), mais o IP e o navegador de quem pagou pela página da Sarah.</li>
          <li><b>Cartão:</b> o número, a validade e o código de segurança (CVV) entram direto no cofre de cartões da Sarah, num campo separado da página. O painel, a API e o lojista veem só a bandeira, os 6 primeiros e os 4 últimos dígitos e a validade.</li>
          <li><b>Antifraude das contas de pagamento:</b> quando o cartão pode ir para o Mercado Pago, a página de pagamento carrega o script de segurança dele, que cria um identificador do aparelho (Device ID) enviado junto com a cobrança. A página também cria um identificador da visita, enviado à conta que processa o cartão. Servem só para a análise de risco da conta e do banco.</li>
          <li><b>App no celular:</b> para avisar vendas, o app guarda no nosso banco o identificador de notificação do aparelho (Firebase Cloud Messaging, do Google), ligado à pessoa que entrou. A notificação leva o valor, a forma de pagamento e o primeiro nome do comprador. Ao sair da conta no app, o identificador é apagado.</li>
          <li><b>App no computador:</b> o app do Windows e do Linux guarda um identificador aleatório próprio, sem dados do computador além do nome que ele mesmo informa (sistema e nome da máquina). As notificações ficam no nosso Redis por até uma hora, para chegarem se o computador estava desligado.</li>
          <li><b>Carteira, quando disponível:</b> dados cadastrais da empresa e do titular para análise do Asaas, além de dados de cobranças, saldo, chaves Pix e saques. O cadastro da Carteira fica em registro cifrado e separado das contas que o lojista conecta.</li>
        </ul>
      </S>

      <S id="finalidades" t="3. Para que usamos e com que base">
        <ul>
          <li><b>Criar e acompanhar cobranças</b> nas contas do lojista, mandar avisos (webhooks) e conferir os repasses: execução do contrato com o lojista (art. 7º, V) e, para os dados do comprador, as instruções do lojista.</li>
          <li><b>Evitar fraude e proteger a conta:</b> IP, navegador e trilha de acesso, por legítimo interesse (art. 7º, IX) e para a proteção do crédito (art. 7º, X).</li>
          <li><b>Cumprir a lei:</b> guardar registros de acesso e de operações pelo prazo legal (art. 7º, II).</li>
          <li><b>Medir anúncios, só quando o lojista liga:</b> enviar a venda à Utmify, à Meta ou ao TikTok. A base legal é do lojista, que deve informar os compradores no próprio site.</li>
        </ul>
        <p>Não vendemos dados, não fazemos publicidade com eles e não juntamos compradores de lojistas diferentes. A única exceção é contra teste de cartões roubados: a Sarah conta, por uma hora, quantos cartões foram recusados a partir de cada IP em todas as empresas, guardando só um resumo cifrado do IP e nenhum dado do comprador.</p>
      </S>

      <S id="cartao" t="4. Cartões de pagamento">
        <p>O cofre de cartões é um sistema à parte, com banco e chaves próprios. Cada cartão é cifrado com AES-256-GCM, com uma chave por lojista, protegida por uma chave mestra que só abre com duas metades guardadas por pessoas diferentes. Esses controles não são uma certificação PCI DSS nem substituem uma avaliação independente do escopo aplicável.</p>
        <p>O <b>CVV</b> é apagado logo que a primeira cobrança é aprovada, ou uma hora depois de digitado, o que vier primeiro. O número só sai do cofre para a conta de pagamento escolhida, por uma lista fechada de endereços. Cada acesso fica numa trilha de auditoria, sem dados do cartão.</p>
        <p>O cartão é apagado do cofre quando o lojista o remove. Daí em diante ninguém consegue cobrá-lo pela Sarah.</p>
      </S>

      <S id="compartilhamento" t="5. Com quem compartilhamos">
        <ul>
          <li><b>Contas de pagamento que o lojista conecta</b> (como Mercado Pago, Asaas, Efí, Stripe, Pagar.me, PagBank, Appmax, Woovi, Inter e outras): recebem os dados que cada uma exige para cobrar. Cada uma tem a própria política.</li>
          <li><b>Asaas, na Carteira:</b> recebe os dados necessários à abertura da conta, à análise cadastral e à prestação dos serviços financeiros da Carteira. O tratamento feito pelo Asaas segue a <a className="link" href="https://central.ajuda.asaas.com/hc/pt-br/articles/32098003163035-Pol%C3%ADtica-de-Privacidade" target="_blank" rel="noopener noreferrer">política de privacidade do Asaas</a>.</li>
          <li><b>Ferramentas de anúncio que o lojista liga</b> em Integrações: a Utmify recebe o pedido com as UTMs; a Meta e o TikTok recebem a compra com e-mail, celular e id do cliente transformados em resumo SHA-256, como eles pedem.</li>
          <li><b>Webhooks e apps</b> que o próprio lojista cadastra ou autoriza.</li>
          <li><b>Infraestrutura:</b> hospedagem, rede, banco de dados e cache, sob contrato e só para rodar o serviço.</li>
          <li><b>Autoridades,</b> quando a lei ou uma ordem judicial exigir.</li>
        </ul>
        <p>Alguns desses fornecedores guardam dados fora do Brasil. Nesses casos a transferência segue o art. 33 da LGPD, com cláusulas contratuais e garantias de proteção equivalentes.</p>
      </S>

      <S id="retencao" t="6. Por quanto tempo">
        <ul>
          <li><b>CVV:</b> no máximo uma hora, ou até a primeira aprovação.</li>
          <li><b>Cartão salvo:</b> até o lojista apagar o cartão ou encerrar a conta.</li>
          <li><b>Cobranças, clientes e eventos:</b> enquanto a conta do lojista existir e, depois, pelo prazo que a lei fiscal e comercial exige (em geral, 5 anos).</li>
          <li><b>Registros de acesso:</b> pelo menos 6 meses, como pede o Marco Civil da Internet (art. 15). A trilha do cofre de cartões fica por 400 dias.</li>
          <li><b>Credenciais de contas e integrações:</b> até o lojista desconectar.</li>
        </ul>
      </S>

      <S id="seguranca" t="7. Como protegemos">
        <p>Toda conexão usa TLS. Chaves de contas, segredos de webhooks, credenciais de integrações e cartões salvos nas contas ficam cifrados com AES-256-GCM, cada valor preso à própria linha do banco: copiar o valor para outro lugar não abre nada. As chaves de API são guardadas como resumo criptográfico. A API e o cofre assinam cada pedido entre si (Ed25519). Os detalhes estão na <a className="link" href={docsUrl('/security')}>página de segurança</a>.</p>
        <p>Se houver um incidente que possa causar risco ou dano relevante, avisamos os lojistas afetados e a ANPD, como manda o art. 48 da LGPD.</p>
      </S>

      <S id="direitos" t="8. Seus direitos">
        <p>Pelo art. 18 da LGPD, você pode pedir: confirmação de que tratamos seus dados, acesso, correção, anonimização ou exclusão do que for desnecessário, portabilidade, informação sobre com quem compartilhamos e revisão de decisões automatizadas. Também pode retirar um consentimento que tenha dado.</p>
        <p>No painel, o lojista desconecta contas e integrações, apaga cartões salvos e tira pessoas da equipe. Para receber uma cópia dos dados, apagar clientes ou encerrar a empresa, escreva para <a className="link" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>. Respondemos em até 15 dias.</p>
      </S>

      <S id="cookies" t="9. Cookies e armazenamento no navegador">
        <p>O site e o painel usam só o necessário: o cookie da sessão de login e a preferência de tema, guardada no próprio navegador. Não usamos cookies de publicidade.</p>
        <p>O script de UTMs (<code>utm.js</code>), que o lojista pode colocar no próprio site, guarda as UTMs da visita no navegador do visitante por até 30 dias, só naquele site, e as coloca nos links de pagamento. Ele não cria cookies nem manda nada para a Sarah sozinho. O lojista que o usa deve mencioná-lo na política do próprio site.</p>
      </S>

      <S id="contato" t="10. Encarregado e contato">
        <p>O encarregado pelo tratamento de dados pessoais (DPO) atende em <a className="link" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>
        <p>Quando esta política mudar de forma importante, avisamos os lojistas por e-mail ou no painel antes de a mudança valer.</p>
      </S>
    </LegalFrame>
  )
}

export function Terms() {
  return (
    <LegalFrame title="Termos de uso" intro={<>As regras para usar a Sarah: o site, o painel, a API, o MCP, a página de pagamento e o cofre de cartões. Ao criar uma conta ou usar a API, a empresa concorda com estes termos e com a <a className="link" href="/privacidade">política de privacidade</a>.</>}>
      <S id="servico" t="1. O que a Sarah faz">
        <p>A Sarah liga as contas de pagamento que o lojista já tem (Mercado Pago, Asaas, Efí, PagBank e outras) numa integração só: cria cobranças, escolhe a conta, tenta outra quando uma falha, junta os avisos e confere os repasses.</p>
        <p><b>A Sarah não guarda o dinheiro das vendas.</b> Ele cai direto nas contas de pagamento do lojista, que seguem os contratos e as taxas de cada uma. Aprovação de cartão, prazos de repasse, bloqueios, MED e chargebacks são decididos por essas contas e pelos bancos.</p>
      </S>
      <S id="carteira" t="2. Prestação de serviços financeiros na Carteira">
        <p>Quando disponível, os serviços financeiros e de pagamento da Carteira — incluindo abertura e manutenção de conta de pagamento, processamento de transações, emissão de boletos, transferências e demais movimentações de valores — são prestados pelo <b>{ASAAS_LEGAL_NAME}</b>, instituição de pagamento autorizada a funcionar pelo Banco Central do Brasil.</p>
        <p>A Sarah fornece o software que integra esses serviços ao painel. A Sarah não é instituição financeira ou de pagamento, não é autorizada a funcionar pelo Banco Central do Brasil e não atua em nome do Asaas na prestação dos serviços financeiros. O relacionamento financeiro e a responsabilidade regulatória por esses serviços são do Asaas.</p>
        <p>A mensalidade da Sarah remunera o uso do software. Os serviços financeiros seguem os termos e as tarifas do Asaas. O uso do Asaas como prestador de BaaS nesta plataforma se refere à Carteira; as contas de pagamento conectadas pelo lojista seguem seus próprios contratos.</p>
        <p>O Asaas atende dúvidas sobre a conta e suas operações: <AsaasSupport />. Veja <a className="link" href="/carteira">como consultar a disponibilidade da Carteira</a>.</p>
      </S>

      <S id="conta" t="3. Conta e acesso">
        <ul>
          <li>Quem cria a empresa responde por ela e por quem convida para a equipe. Dê a cada pessoa só o cargo que ela precisa.</li>
          <li>Chaves de API, segredos de webhook e chaves das contas conectadas são de responsabilidade do lojista. Guarde-as só no seu servidor e revogue na hora qualquer chave exposta.</li>
          <li>Use chaves "só cobranças" em bots, plugins e sistemas de terceiros.</li>
          <li>As informações da empresa e dos clientes enviadas à Sarah devem ser verdadeiras.</li>
        </ul>
      </S>

      <S id="lojista" t="4. Responsabilidades do lojista">
        <ul>
          <li>Cumprir os termos de cada conta de pagamento que conectar e as regras das bandeiras de cartão.</li>
          <li>Como controlador dos dados dos seus compradores, informar a eles como os dados são usados, inclusive quando liga integrações de anúncio (Utmify, Meta, TikTok) ou o script de UTMs.</li>
          <li>Cobrar só com autorização do comprador. Assinaturas e cartões salvos exigem que o comprador saiba o valor, a frequência e como cancelar.</li>
          <li>Pôr os campos de cartão da Sarah só nos próprios sites, e nunca pedir o número do cartão por outro meio.</li>
        </ul>
      </S>

      <S id="proibido" t="5. Uso proibido">
        <p>Não é permitido usar a Sarah para:</p>
        <ul>
          <li>vender produtos ou serviços ilegais, ou proibidos pelas contas de pagamento conectadas;</li>
          <li>testar cartões roubados, lavar dinheiro, financiar crimes ou esconder quem de fato recebe;</li>
          <li>fracionar valores para fugir de limites, receber em nome de terceiros ou passar vendas de outra empresa pelas suas contas;</li>
          <li>apostas, sorteios, pirâmides financeiras ou investimentos sem a autorização exigida por lei;</li>
          <li>enganar compradores, cobrar sem autorização ou se passar por outra empresa;</li>
          <li>atacar, sobrecarregar ou contornar os limites e a segurança da Sarah ou do cofre de cartões;</li>
          <li>revender o acesso à API sem acordo com a Sarah;</li>
          <li>oferecer os serviços financeiros da Carteira a terceiros como parceiro ou revendedor sem aprovação do Asaas.</li>
        </ul>
        <p>A Sarah analisa as vendas para achar esses usos (veja <a className="link" href={docsUrl('/protection')}>Proteção</a>). Diante de indícios, pode pedir documentos que mostrem a atividade da empresa e a origem das vendas, pausar chaves e cobranças ou suspender a empresa. Suspensa, a empresa não cria cobranças, saques nem subcontas, mas continua vendo os dados, devolvendo dinheiro aos compradores e respondendo contestações. A Sarah avisa as contas de pagamento e informa as autoridades quando a lei exige.</p>
      </S>

      <S id="seguranca" t="6. Segurança e falhas">
        <p>A Sarah protege os dados como descrito na <a className="link" href="/privacidade">política de privacidade</a> e na <a className="link" href={docsUrl('/security')}>página de segurança</a>. Encontrou uma falha? Escreva para <a className="link" href={`mailto:${LEGAL.securityEmail}`}>{LEGAL.securityEmail}</a> antes de divulgar. Não processamos quem testa de boa-fé, sem acessar dados de outras pessoas e sem prejudicar o serviço.</p>
      </S>

      <S id="disponibilidade" t="7. Disponibilidade">
        <p>A Sarah trabalha para ficar no ar o tempo todo, mas pode ter paradas para manutenção ou por falhas de fornecedores. Quando uma conta de pagamento cai, a venda passa pela próxima conta da sua ordem, se você tiver mais de uma. Avisos que não chegarem ao seu servidor são enviados de novo.</p>
      </S>

      <S id="responsabilidade" t="8. Limite de responsabilidade">
        <p>A Sarah não responde por decisões das contas de pagamento e dos bancos (recusas, retenções, bloqueios, contestações), por chaves vazadas pelo lojista, nem por lucros que deixaram de existir. Naquilo que a lei permitir, a responsabilidade total da Sarah fica limitada ao que a empresa pagou à Sarah nos 12 meses anteriores ao fato.</p>
      </S>

      <S id="fim" t="9. Encerramento">
        <p>O lojista pode encerrar a empresa quando quiser, pedindo em <a className="link" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>. Antes, mandamos uma cópia dos dados se ele pedir. Depois do encerramento, os dados seguem os prazos da política de privacidade, as credenciais das contas e integrações são apagadas e os cartões saem do cofre.</p>
      </S>

      <S id="mudancas" t="10. Mudanças e lei">
        <p>Mudanças importantes nestes termos são avisadas com pelo menos 15 dias de antecedência. Estes termos seguem as leis do Brasil.</p>
      </S>
    </LegalFrame>
  )
}

export function WalletDisclosure() {
  return (
    <LegalFrame title="Disponibilidade da Carteira" intro={<>A Carteira é o recurso da Sarah para acompanhar uma conta de pagamento no Asaas. Confira a disponibilidade no painel da sua empresa.</>}>
      <S id="estado" t="1. Abertura da conta">
        <p>Se o painel indicar que a Carteira está em preparação, a abertura no modo real e novas assinaturas ficam indisponíveis. Quando o recurso estiver disponível, o Asaas analisa o cadastro antes de aprovar a conta.</p>
      </S>
      <S id="quando" t="2. Quem presta os serviços financeiros">
        <p>O <b>{ASAAS_LEGAL_NAME}</b>, instituição de pagamento autorizada a funcionar pelo Banco Central do Brasil, é responsável pela conta de pagamento e pelas operações financeiras da Carteira, incluindo análise cadastral, prevenção a fraudes e prevenção à lavagem de dinheiro e ao financiamento do terrorismo.</p>
        <p>A Sarah fornece a interface da Carteira. As contas de pagamento que você conecta por conta própria ficam fora dessa operação de BaaS.</p>
      </S>
      <S id="seguranca" t="3. Assinatura e tarifas">
        <p>A mensalidade da Sarah é pelo acesso ao software, em separado das tarifas financeiras do Asaas. As condições da conta de pagamento são definidas pelo Asaas. Veja também os <a className="link" href="/termos">termos de uso da Sarah</a>.</p>
      </S>
      <S id="contato" t="4. Atendimento">
        <p>Para assuntos da conta de pagamento, cobranças, retenções ou saques, fale com o Asaas: <AsaasSupport />.</p>
        <p>Para solicitações de privacidade sobre a plataforma da Sarah, escreva para <a className="link" href={`mailto:${LEGAL.privacyEmail}`}>{LEGAL.privacyEmail}</a>.</p>
      </S>
    </LegalFrame>
  )
}
