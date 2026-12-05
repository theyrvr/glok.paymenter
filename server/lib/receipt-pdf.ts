import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import qrcode from 'qrcode-generator'
import logoGeometry from '../../design/logo/sarah.json' with { type: 'json' }

/*
 * The receipt of a paid sale as a real PDF file (GET /public/payments/:id/receipt.pdf), the same content as the
 * receipt on the payment page, without the receiving account's identifiers. A narrow page
 * (105 mm, the width of half an A4) whose height follows the content, so it reads like a slip on a phone and
 * prints on any printer. Text is real text (searchable, copyable in a PDF reader); the QR opens the payment page.
 */

export type ReceiptPdf = {
  merchant: string; description: string | null; url: string; refunded: boolean; walletPayment?: boolean
  code: string; amount: number; amount_refunded: number; method: string | null; paid_at: string | Date | null
  end_to_end_id: string | null; card: { brand: string | null; last4: string } | null
  boleto: { digitable_line: string | null } | null; payer: { name: string; document: string | null } | null
}

const INK = rgb(0.11, 0.1, 0.1)
const INK_2 = rgb(0.43, 0.41, 0.39)
const RULE = rgb(0.86, 0.84, 0.82)
const PINK = rgb(1, 0.239, 0.498)
const PINK_INK = rgb(0.102, 0.02, 0.063)
const OK = rgb(0.09, 0.53, 0.33)
const BAD = rgb(0.71, 0.14, 0.09)

const METHOD: Record<string, string> = { pix: 'Pix', card: 'Cartão de crédito', boleto: 'Boleto' }
const BRAND: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', master: 'Mastercard', elo: 'Elo', amex: 'Amex', hipercard: 'Hipercard' }

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ')
const when = (at: string | Date | null) => at ? new Date(at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às') : '—'

const W = 297.64 // 105 mm
const PAD = 24
const INNER = W - PAD * 2

/** Words that fit the width; a word longer than a line (an id, a code) breaks anywhere */
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = []
  let line = ''
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= width
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (fits(next)) { line = next; continue }
    if (line) lines.push(line)
    line = ''
    let rest = word
    while (!fits(rest)) {
      let n = rest.length
      while (n > 1 && !fits(rest.slice(0, n))) n--
      lines.push(rest.slice(0, n))
      rest = rest.slice(n)
    }
    line = rest
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

export async function receiptPdf(r: ReceiptPdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(`Comprovante · ${r.merchant} · ${money(r.amount)}`)
  doc.setSubject('Comprovante de pagamento')
  doc.setAuthor(r.merchant)
  doc.setProducer('Sarah')
  doc.setCreator('Sarah')
  doc.setLanguage('pt-BR')
  const sans = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const mono = await doc.embedFont(StandardFonts.Courier)

  const brand = r.card?.brand ? BRAND[r.card.brand.toLowerCase()] ?? r.card.brand : null
  const rows: [string, string][] = [
    ['Pago em', when(r.paid_at)],
    ['Forma', r.method ? METHOD[r.method] ?? r.method : '—'],
    ...(r.card ? [['Cartão', `${brand ?? 'Final'} •••• ${r.card.last4}`] as [string, string]] : []),
    ...(r.payer ? [['Pagador', r.payer.name] as [string, string]] : []),
    ...(r.payer?.document ? [['CPF/CNPJ', r.payer.document] as [string, string]] : []),
    ...(r.amount_refunded > 0 ? [['Devolvido', money(r.amount_refunded)] as [string, string]] : []),
  ]
  const blocks: [string, string][] = [
    ...(r.end_to_end_id ? [['ID da transação Pix', r.end_to_end_id] as [string, string]] : []),
    ...(r.boleto?.digitable_line ? [['Linha digitável', r.boleto.digitable_line] as [string, string]] : []),
  ]

  // Drawn twice: once to measure (no page), once on a page as tall as the first pass said
  const layout = (page: PDFPage | null, H: number) => {
    let y = H - PAD
    const text = (s: string, x: number, size: number, font: PDFFont, color = INK) => page?.drawText(s, { x, y, size, font, color })
    const rule = (dashed = true) => page?.drawLine({ start: { x: PAD, y }, end: { x: W - PAD, y }, thickness: 0.6, color: RULE, dashArray: dashed ? [2, 2] : undefined })
    const label = (s: string, x = PAD) => text(s.toUpperCase(), x, 6.5, bold, INK_2)

    // head: Sarah's lockup on the left (same grid as the site's: the tile is 50 units, the letters 40), the
    // receipt's name on the right. Strokes are 10 units, scaled with the path.
    const u = 0.27
    y -= 12
    if (page) {
      const { wordmark, symbol, stroke, lockup: { tile, top, gap } } = logoGeometry
      const markScale = tile / symbol.tile
      const lettersTop = y + 12
      const tileTop = lettersTop - top * u
      page.drawRectangle({ x: PAD, y: tileTop - tile * u, width: tile * u, height: tile * u, color: PINK })
      page.drawSvgPath(symbol.d, { x: PAD + symbol.x * markScale * u, y: tileTop - symbol.y * markScale * u,
        scale: symbol.scale * markScale * u, borderColor: PINK_INK, borderWidth: stroke })
      page.drawSvgPath(wordmark.d, { x: PAD + (tile + gap) * u, y: lettersTop, scale: u, borderColor: INK, borderWidth: stroke })
    }
    const kicker = r.refunded ? 'Comprovante · devolvido' : 'Comprovante de pagamento'
    text(kicker.toUpperCase(), W - PAD - bold.widthOfTextAtSize(kicker.toUpperCase(), 6.5), 6.5, bold, r.refunded ? BAD : INK_2)
    y -= 18
    rule(false)

    // who was paid, how much, for what
    y -= 22
    label('Pago para')
    y -= 15
    for (const l of wrap(r.merchant, bold, 12.5, INNER)) { text(l, PAD, 12.5, bold); y -= 15 }
    y -= 14
    const amount = money(r.amount)
    text(amount, PAD, 28, bold)
    const status = r.refunded ? 'Devolvido' : 'Pago'
    const sw = bold.widthOfTextAtSize(status, 8)
    page?.drawCircle({ x: W - PAD - sw - 6, y: y + 2.9, size: 2.4, color: r.refunded ? BAD : OK })
    text(status, W - PAD - sw, 8, bold, r.refunded ? BAD : OK)
    if (r.description) {
      y -= 16
      for (const l of wrap(r.description, sans, 9, INNER)) { text(l, PAD, 9, sans, INK_2); y -= 12 }
      y += 4
    } else y -= 8
    y -= 10
    rule()

    // the details, label on the left and value on the right
    for (const [k, v] of rows) {
      y -= 16
      text(k, PAD, 8.5, sans, INK_2)
      const lines = wrap(v, sans, 8.5, INNER * 0.62)
      lines.forEach((l, i) => { text(l, W - PAD - sans.widthOfTextAtSize(l, 8.5), 8.5, sans); if (i < lines.length - 1) y -= 11 })
      y -= 8
      rule()
    }
    for (const [k, v] of blocks) {
      y -= 17
      label(k)
      y -= 12
      for (const l of wrap(v, mono, 8, INNER)) { text(l, PAD, 8, mono); y -= 10.5 }
      y -= 2
      rule()
    }

    // the check: a QR to this sale's page and the authentication code
    y -= 14
    const qr = qrcode(0, 'M')
    qr.addData(r.url)
    qr.make()
    const n = qr.getModuleCount(), side = 64, cell = side / n
    if (page) {
      for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
        if (qr.isDark(row, col)) page.drawRectangle({ x: PAD + col * cell, y: y - side + (n - row - 1) * cell, width: cell + 0.05, height: cell + 0.05, color: INK })
      }
    }
    const tx = PAD + side + 14
    y -= 12
    label('Autenticação', tx)
    y -= 15
    text(r.code, tx, 11, mono)
    y -= 13
    for (const l of wrap('Aponte a câmera para abrir este pagamento e conferir o código.', sans, 7.5, W - PAD - tx)) { text(l, tx, 7.5, sans, INK_2); y -= 9.5 }
    y -= 18 + 14 // below the QR, which is taller than the text beside it
    rule(false)
    y -= 16
    const foot = (s: string) => text(s, PAD + (INNER - sans.widthOfTextAtSize(s, 7)) / 2, 7, sans, INK_2)
    if (r.walletPayment) {
      foot('Serviços financeiros prestados pelo Asaas')
      y -= 11
      foot('Atendimento Asaas: 0800 009 0037 · contato@asaas.com.br')
      y -= 11
      foot('Ligações para pessoa jurídica · WhatsApp só para mensagens')
      y -= 13
    }
    foot('Comprovante via Sarah · sarah.rest')
    return H - (y - PAD + 4)
  }

  const height = Math.ceil(layout(null, 2000))
  const page = doc.addPage([W, height])
  layout(page, height)
  return doc.save()
}
