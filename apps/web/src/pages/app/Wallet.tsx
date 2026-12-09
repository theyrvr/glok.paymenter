import { Notice, PageHeader } from '../../ui'

// Kept for old hosted-checkout return links.
export const WALLET_RETURN_ORG = 'suypay:wallet-return-org'

export function Wallet() {
  return (
    <>
      <PageHeader title="Carteira" subtitle="A Carteira está temporariamente indisponível." />
      <Notice tone="info">
        A abertura de Carteira, o saldo e os saques não estão disponíveis no momento.
        As contas conectadas continuam disponíveis separadamente.
      </Notice>
    </>
  )
}
