import PDFDocument from 'pdfkit';
import { ReceiptPayload } from './receipts.types';
import {
  currencyPrefix,
  firstName,
  formatAmountNumber,
  formatDateTime,
  formatNights,
  formatPaymentMethod,
  formatPaymentStatus,
  formatShortDate,
} from './receipts.format';

const COLORS = {
  page: '#F1EDF6',
  card: '#FFFFFF',
  purple: '#3F1D6B',
  gold: '#E5BD52',
  headerMuted: '#E4DAF2',
  ink: '#241B30',
  muted: '#645873',
  footerBg: '#F6F3FA',
  footerInk: '#4C405C',
};

const PAGE_MARGIN = 24;
const CARD_X = 40;
const CARD_PADDING = 24;
const BODY_FONT = 'Helvetica';
const BOLD_FONT = 'Helvetica-Bold';
const SERIF_FONT = 'Times-Roman';

export function renderReceiptPdf(payload: ReceiptPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      info: {
        Title: `Receipt ${payload.receiptNo}`,
        Author: payload.company?.name || 'Nearby Escapes',
        Subject: `Payment receipt for booking ${payload.bookingRef}`,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));
    try {
      drawReceipt(doc, payload);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function truncate(doc: any, text: string, maxWidth: number): string {
  const value = text ?? '';
  if (doc.widthOfString(value) <= maxWidth) return value;
  let out = value;
  while (out.length > 1 && doc.widthOfString(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawReceipt(doc: any, payload: ReceiptPayload) {
  const pageWidth = doc.page.width as number;
  const pageHeight = doc.page.height as number;
  const cardX = CARD_X;
  const cardW = pageWidth - CARD_X * 2;
  const innerX = cardX + CARD_PADDING;
  const innerW = cardW - CARD_PADDING * 2;

  const checkIn =
    formatShortDate(payload.checkIn) ?? formatShortDate(payload.serviceDate);
  const checkOut = formatShortDate(payload.checkOut);
  const hasDates = Boolean(checkIn || checkOut);

  const detailRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Booking reference', value: payload.bookingRef, bold: true },
    { label: 'Payment status', value: formatPaymentStatus(payload.payment.status) },
    { label: 'Payment date', value: formatDateTime(payload.payment.paidAt) },
    { label: 'Payment method', value: formatPaymentMethod(payload.payment.method) },
    { label: 'Transaction ID', value: payload.payment.transactionId || '—' },
    { label: 'Guest', value: payload.guestName || '—' },
    { label: 'Guests', value: String(payload.guests ?? 1) },
    { label: 'Email', value: payload.guestEmail || '—' },
    { label: 'Phone', value: payload.guestPhone || '—' },
  ];

  const headerH = 182;
  const stripH = hasDates ? 62 : 0;
  const detailsH = 10 + detailRows.length * 22 + 8;
  const amountH = 74;

  const footerNote =
    'Keep your booking reference handy when you arrive. If anything here looks wrong, contact Nearby Escapes before you travel.';
  doc.font(BODY_FONT).fontSize(9);
  const footerNoteH = doc.heightOfString(footerNote, { width: innerW, lineGap: 3 });
  const companyLines = [
    { text: payload.company?.name || '', bold: true },
    { text: payload.company?.address || '' },
    { text: payload.company?.email || '' },
    { text: payload.company?.phone || '' },
    { text: payload.company?.tpin ? `TPIN ${payload.company.tpin}` : '' },
  ].filter((line) => Boolean(line.text));
  const footerH = 18 + footerNoteH + 12 + companyLines.length * 14 + 10 + 14 + 16;
  const cardH = headerH + stripH + detailsH + amountH + footerH;

  doc.rect(0, 0, pageWidth, pageHeight).fill(COLORS.page);
  const cardY = PAGE_MARGIN;
  doc
    .rect(cardX, cardY, cardW, Math.min(cardH, pageHeight - PAGE_MARGIN * 2))
    .fill(COLORS.card);
  let y = cardY;

  // Header
  doc.rect(cardX, y, cardW, headerH).fill(COLORS.purple);
  doc.fillColor(COLORS.gold).font(BOLD_FONT).fontSize(11)
    .text('Nearby Escapes', innerX, y + 22, { width: innerW });
  doc.fillColor('#FFFFFF').font(SERIF_FONT).fontSize(30)
    .text('Receipt', innerX, y + 42, { width: innerW });
  doc.fillColor(COLORS.gold).font(BOLD_FONT).fontSize(11)
    .text(payload.receiptNo, innerX, y + 82, { width: innerW });
  doc.font(SERIF_FONT).fontSize(20);
  const propertyName = truncate(doc, payload.propertyName || 'Nearby Escapes', innerW);
  doc.fillColor('#FFFFFF').text(propertyName, innerX, y + 110, { width: innerW });
  const greeting = `Hi ${firstName(payload.guestName)}, we’ve received your payment. Here is your receipt.`;
  doc.fillColor(COLORS.headerMuted).font(BODY_FONT).fontSize(10)
    .text(greeting, innerX, y + 144, { width: innerW, lineGap: 2 });
  y += headerH;

  // Gold stay strip
  if (hasDates) {
    doc.rect(cardX, y, cardW, stripH).fill(COLORS.gold);
    const colW = innerW * 0.4;
    const midW = innerW * 0.2;
    const top = y + 12;

    doc.fillColor(COLORS.ink).font(BODY_FONT).fontSize(8)
      .text(payload.checkIn ? 'Check-in' : 'Service date', innerX, top, { width: colW });
    doc.font(SERIF_FONT).fontSize(17)
      .text(checkIn ? checkIn.day : '—', innerX, top + 12, { width: colW });
    doc.font(BODY_FONT).fontSize(8)
      .text(checkIn ? checkIn.year : '', innerX, top + 36, { width: colW });

    const nightsLabel = formatNights(payload.nights);
    if (nightsLabel) {
      doc.font(BODY_FONT).fontSize(8)
        .text(nightsLabel, innerX + colW, top + 16, { width: midW, align: 'center' });
    }

    const rightX = innerX + colW + midW;
    doc.font(BODY_FONT).fontSize(8)
      .text('Check-out', rightX, top, { width: colW, align: 'right' });
    doc.font(SERIF_FONT).fontSize(17)
      .text(checkOut ? checkOut.day : '—', rightX, top + 12, { width: colW, align: 'right' });
    doc.font(BODY_FONT).fontSize(8)
      .text(checkOut ? checkOut.year : '', rightX, top + 36, { width: colW, align: 'right' });
    y += stripH;
  }

  // Details
  let rowY = y + 18;
  for (const row of detailRows) {
    doc.fillColor(COLORS.ink).font(BODY_FONT).fontSize(9.5)
      .text(row.label, innerX, rowY, { width: innerW * 0.5 });
    doc.font(row.bold ? BOLD_FONT : BODY_FONT).fontSize(9.5);
    const value = truncate(doc, row.value, innerW * 0.5);
    doc.text(value, innerX + innerW * 0.5, rowY, {
      width: innerW * 0.5,
      align: 'right',
    });
    rowY += 22;
  }
  y += detailsH;

  // Amount block
  doc.moveTo(innerX, y + 6).lineTo(innerX + innerW, y + 6)
    .lineWidth(1.5).strokeColor(COLORS.purple).stroke();
  doc.fillColor(COLORS.ink).font(BOLD_FONT).fontSize(11)
    .text('Amount paid', innerX, y + 22, { width: innerW * 0.5 });
  const amountText = `${currencyPrefix(payload.currency)}${formatAmountNumber(payload.amount)}`;
  doc.fillColor(COLORS.ink).font(SERIF_FONT).fontSize(24)
    .text(amountText, innerX + innerW * 0.5, y + 16, {
      width: innerW * 0.5,
      align: 'right',
    });
  doc.fillColor(COLORS.muted).font(BODY_FONT).fontSize(8.5)
    .text(payload.currency || 'ZMW', innerX + innerW * 0.5, y + 46, {
      width: innerW * 0.5,
      align: 'right',
    });
  y += amountH;

  // Footer
  doc.rect(cardX, y, cardW, footerH).fill(COLORS.footerBg);
  let fy = y + 18;
  doc.fillColor(COLORS.footerInk).font(BODY_FONT).fontSize(9);
  doc.text(footerNote, innerX, fy, { width: innerW, lineGap: 3 });
  fy += footerNoteH + 12;
  for (const line of companyLines) {
    doc.font(line.bold ? BOLD_FONT : BODY_FONT).fontSize(9)
      .fillColor(COLORS.footerInk);
    doc.text(truncate(doc, line.text, innerW), innerX, fy, { width: innerW });
    fy += 14;
  }
  fy += 10;
  doc.font(BODY_FONT).fontSize(8.5).fillColor(COLORS.footerInk)
    .text('This is a payment receipt, not a tax invoice.', innerX, fy, { width: innerW });
}
