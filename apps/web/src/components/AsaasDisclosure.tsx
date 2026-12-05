import { useState, type ReactNode } from 'react'
import '../styles/asaas-disclosure.css'

export function AsaasSupport() {
  return <>
    <a className="link" href="tel:08000090037">0800 009 0037</a> (ligações para pessoa jurídica; WhatsApp só para mensagens) ·{' '}
    <a className="link" href="mailto:contato@asaas.com.br">contato@asaas.com.br</a>
  </>
}

export function AsaasDisclosure({ sealUrl, disclosureUrl, children = 'Os serviços financeiros da Carteira são prestados pelo Asaas.' }: {
  sealUrl?: string | null
  disclosureUrl?: string | null
  children?: ReactNode
}) {
  const [failedSeal, setFailedSeal] = useState<string | null>(null)
  return (
    <aside className="asaas-disclosure" aria-label="Prestador dos serviços financeiros">
      {sealUrl && sealUrl !== failedSeal && (
        <a className="asaas-seal" href="https://www.asaas.com/" target="_blank" rel="noopener noreferrer">
          <img src={sealUrl} alt="Serviços financeiros Asaas" width={160} height={48}
            referrerPolicy="strict-origin" onError={() => setFailedSeal(sealUrl)} />
        </a>
      )}
      <div className="asaas-disclosure-text">
        <strong>{children}</strong>
        <p>Atendimento do Asaas: <AsaasSupport /></p>
        {disclosureUrl && <a className="link" href={disclosureUrl} target="_blank" rel="noopener noreferrer">Condições e avisos da Carteira</a>}
      </div>
    </aside>
  )
}
