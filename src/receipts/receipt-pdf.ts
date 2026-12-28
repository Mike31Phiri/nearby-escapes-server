import PDFDocument from 'pdfkit';
import { ReceiptPayload } from './receipts.types';
import {
  currencyPrefix,
  formatAmountNumber,
  formatDateShort,
  formatNights,
  formatPaymentMethod,
  formatPaymentStatus,
  formatStayRange,
} from './receipts.format';

const COLORS = {
  page: '#F1EDF6',
  card: '#FFFFFF',
  purple: '#3F1D6B',
  gold: '#E5BD52',
  goldDark: '#8A6410',
  soft: '#F6F3FA',
  ink: '#241B30',
  white: '#FFFFFF',
};
const PAGE_MARGIN = 24;
const CARD_X = 40;
const PAD = 24;
const SANS = 'Helvetica';
const SANS_BOLD = 'Helvetica-Bold';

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
  const innerX = cardX + PAD;
  const innerW = cardW - PAD * 2;

  const amountText = `${currencyPrefix(payload.currency)}${formatAmountNumber(payload.amount)}`;
  const guests = payload.guests ?? 1;
  const guestLine = `${guests} ${guests === 1 ? 'guest' : 'guests'}`;
  const nightsLabel = formatNights(payload.nights);
  const stayRange = formatStayRange(payload.checkIn ?? payload.serviceDate, payload.checkOut);

  const headerH = 142;
  const guestH = 112;
  const serviceH = 86;
  const subtotalH = 84;
  const payH = 50;
  const footerH = 66;
  const cardH = headerH + guestH + serviceH + subtotalH + payH + footerH;

  doc.rect(0, 0, pageWidth, pageHeight).fill(COLORS.page);
  const cardY = PAGE_MARGIN;
  doc.rect(cardX, cardY, cardW, Math.min(cardH, pageHeight - PAGE_MARGIN * 2)).fill(COLORS.card);
  let y = cardY;

  // Header
  doc.rect(cardX, y, cardW, headerH).fill(COLORS.soft);
  doc.rect(cardX, y, cardW, 8).fill(COLORS.purple);
  const hy = y + 30;
  doc.fillColor(COLORS.purple).font(SANS_BOLD).fontSize(11).text('Nearby Escapes', innerX, hy);
  doc.fillColor(COLORS.ink).font(SANS_BOLD).fontSize(24).text('Travel Stay', innerX, hy + 20);
  doc.fillColor(COLORS.goldDark).font(SANS).fontSize(16).text('RECEIPT', innerX, hy + 52);
  doc.fillColor(COLORS.ink).font(SANS_BOLD).fontSize(10).text(payload.receiptNo, innerX, hy + 76);
  const companyLines = [
    (payload.company?.name || '').toUpperCase(),
    payload.company?.address || '',
    payload.company?.email || '',
    payload.company?.phone || '',
    payload.company?.tpin ? `TPIN ${payload.company.tpin}` : '',
  ].filter(Boolean);
  let cy = hy;
  companyLines.forEach((line, index) => {
    doc.font(index === 0 ? SANS_BOLD : SANS).fontSize(9.5).fillColor(COLORS.ink);
    doc.text(truncate(doc, line, innerW * 0.45), innerX + innerW * 0.55, cy, {
      width: innerW * 0.45,
      align: 'right',
    });
    cy += 15;
  });
  y += headerH;

  // Guest and booking block
  const gy = y + 22;
  doc.fillColor(COLORS.ink).font(SANS_BOLD).fontSize(10)
    .text(truncate(doc, payload.guestName || '—', innerW * 0.5), innerX, gy);
  doc.font(SANS).fontSize(9.5);
  doc.text(truncate(doc, payload.guestEmail || '—', innerW * 0.5), innerX, gy + 18);
  doc.text(truncate(doc, payload.guestPhone || '—', innerW * 0.5), innerX, gy + 34);
  doc.text(`Guests: ${guests}`, innerX, gy + 50);
  const rightLines = [
    `Booking: ${payload.bookingRef}`,
    `Date: ${formatDateShort(payload.payment.paidAt) || '—'}`,
    `Destination: ${payload.propertyName}`,
    stayRange ? `Stay: ${stayRange}` : '',
  ].filter(Boolean);
  let ry = gy;
  for (const line of rightLines) {
    doc.font(SANS).fontSize(9.5).fillColor(COLORS.purple);
    doc.text(truncate(doc, line, innerW * 0.48), innerX + innerW * 0.52, ry, {
      width: innerW * 0.48,
      align: 'right',
    });
    ry += 17;
  }
  doc.moveTo(innerX, y + guestH - 12).lineTo(innerX + innerW, y + guestH - 12)
    .lineWidth(2).strokeColor(COLORS.gold).stroke();
  y += guestH;

  // Service table
  const cols = [0, 0.2, 0.6, 0.8, 1];
  const colX = (i: number) => innerX + innerW * cols[i];
  const colW = (i: number) => innerW * (cols[i + 1] - cols[i]);
  const serviceHeaders = ['Service', 'Description', 'Rate', 'Amount'];
  let ty = y + 14;
  serviceHeaders.forEach((label, i) => {
    doc.fillColor(COLORS.purple).font(SANS_BOLD).fontSize(9);
    doc.text(label, colX(i), ty, { width: colW(i), align: i === 0 ? 'left' : 'center' });
  });
  doc.moveTo(innerX, ty + 16).lineTo(innerX + innerW, ty + 16)
    .lineWidth(0.8).strokeColor(COLORS.purple).stroke();
  const rowY = ty + 24;
  doc.rect(innerX, rowY - 6, innerW, 40).fill(COLORS.soft);
  doc.fillColor(COLORS.ink).font(SANS).fontSize(9);
  doc.text('Lodging', colX(0), rowY, { width: colW(0), align: 'left' });
  doc.text(truncate(doc, payload.propertyName, colW(1) - 8), colX(1), rowY, {
    width: colW(1),
    align: 'center',
  });
  doc.text([nightsLabel, guestLine].filter(Boolean).join(', '), colX(1), rowY + 14, {
    width: colW(1),
    align: 'center',
  });
  doc.text(`${amountText} per stay`, colX(2), rowY, { width: colW(2), align: 'center' });
  doc.text(amountText, colX(3), rowY, { width: colW(3), align: 'center' });
  y += serviceH;

  // Subtotal table
  const sy = y + 4;
  doc.moveTo(innerX, sy).lineTo(innerX + innerW, sy)
    .lineWidth(2).strokeColor(COLORS.gold).stroke();
  const thirds = [0, 1 / 3, 2 / 3, 1];
  const subLabels = ['Subtotal', 'Tax', 'Total paid'];
  const subValues = [amountText, 'Not itemised', amountText];
  subLabels.forEach((label, i) => {
    doc.fillColor(COLORS.purple).font(SANS_BOLD).fontSize(9);
    doc.text(label, innerX + innerW * thirds[i], sy + 8, {
      width: innerW * (thirds[i + 1] - thirds[i]),
      align: 'center',
    });
  });
  doc.moveTo(innerX, sy + 24).lineTo(innerX + innerW, sy + 24)
    .lineWidth(0.8).strokeColor(COLORS.purple).stroke();
  doc.rect(innerX, sy + 30, innerW, 36).fill(COLORS.soft);
  subValues.forEach((value, i) => {
    doc.fillColor(i === 2 ? COLORS.purple : COLORS.ink)
      .font(i === 2 ? SANS_BOLD : SANS)
      .fontSize(i === 2 ? 15 : 9.5);
    doc.text(value, innerX + innerW * thirds[i], sy + (i === 2 ? 38 : 41), {
      width: innerW * (thirds[i + 1] - thirds[i]),
      align: 'center',
    });
  });
  y += subtotalH;

  // Payment line
  const py = y + 12;
  const statusLabel = formatPaymentStatus(payload.payment.status);
  const methodLabel = formatPaymentMethod(payload.payment.method).toLowerCase();
  doc.fillColor(COLORS.ink).font(SANS_BOLD).fontSize(9.5)
    .text(statusLabel, innerX, py, { continued: true });
  doc.font(SANS).text(` by ${methodLabel}`);
  doc.text(`Transaction ID: ${payload.payment.transactionId || '—'}`, innerX, py + 16);
  y += payH;

  // Footer bar
  doc.rect(cardX, y, cardW, footerH).fill(COLORS.purple);
  doc.fillColor(COLORS.white).font(SANS).fontSize(9.5)
    .text(`Questions? Email ${payload.company?.email || ''}`, innerX, y + 20, { width: innerW });
  doc.fillColor(COLORS.gold)
    .text('This is a payment receipt, not a tax invoice.', innerX, y + 38, { width: innerW });
}
