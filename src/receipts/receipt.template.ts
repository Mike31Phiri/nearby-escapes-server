import { ReceiptPayload } from './receipts.types';
import {
  escapeHtml,
  formatAmount,
  formatDateShort,
  formatLongDate,
  formatNights,
  formatPaymentMethod,
  formatPaymentStatus,
  formatStayRange,
  toDate,
} from './receipts.format';

export function renderReceiptEmailHtml(payload: ReceiptPayload): string {
  const company = payload.company;
  const title = `Your receipt for ${escapeHtml(payload.propertyName)} (${escapeHtml(payload.bookingRef)})`;

  const startDate = toDate(payload.checkIn ?? payload.serviceDate);
  const endDate = toDate(payload.checkOut);
  let preheaderStay = '';
  if (startDate && endDate) {
    const startDay = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lusaka',
      day: 'numeric',
    }).format(startDate);
    preheaderStay = `, ${startDay} to ${formatLongDate(endDate)}`;
  } else if (startDate) {
    preheaderStay = ` on ${formatLongDate(startDate)}`;
  }
  const preheader = `We received ${formatAmount(payload.amount, payload.currency)} for your stay${preheaderStay}.`;

  const amountText = escapeHtml(formatAmount(payload.amount, payload.currency));
  const guests = payload.guests ?? 1;
  const nightsLabel = formatNights(payload.nights);
  const guestLine = `${guests} ${guests === 1 ? 'guest' : 'guests'}`;
  const stayLine = formatStayRange(payload.checkIn ?? payload.serviceDate, payload.checkOut);
  const statusLine = `<b>${escapeHtml(formatPaymentStatus(payload.payment.status))}</b> by ${escapeHtml(formatPaymentMethod(payload.payment.method).toLowerCase())}`;
  const rightLines = [
    `Booking: ${escapeHtml(payload.bookingRef)}`,
    `Date: ${escapeHtml(formatDateShort(payload.payment.paidAt) || '—')}`,
    `Destination: ${escapeHtml(payload.propertyName)}`,
    stayLine ? `Stay: ${escapeHtml(stayLine)}` : '',
  ].filter(Boolean).join('<br>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#F1EDF6;font-family:Verdana,Geneva,sans-serif;color:#241B30;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#FFFFFF;">

<tr><td style="background:#F6F3FA;border-top:8px solid #3F1D6B;padding:24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;line-height:20px;"><tr>
<td valign="top"><div style="font:bold 14px Verdana,sans-serif;color:#3F1D6B;">Nearby Escapes</div>
<div style="font:bold 30px Verdana,sans-serif;line-height:36px;padding-top:12px;">Travel Stay</div>
<div style="font-size:22px;line-height:30px;color:#8A6410;">RECEIPT</div><b>${escapeHtml(payload.receiptNo)}</b></td>
<td valign="top" align="right"><b>${escapeHtml(company.name.toUpperCase())}</b><br>${escapeHtml(company.address)}<br>${escapeHtml(company.email)}<br>${escapeHtml(company.phone)}<br>TPIN ${escapeHtml(company.tpin)}</td></tr></table></td></tr>
<tr><td style="padding:24px 24px 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;line-height:20px;border-bottom:2px solid #E5BD52;line-height:22px;"><tr><td valign="top"><b>${escapeHtml(payload.guestName)}</b><br>${escapeHtml(payload.guestEmail || '—')}<br>${escapeHtml(payload.guestPhone || '—')}<br>Guests: ${escapeHtml(String(guests))}</td>
<td valign="top" align="right" style="color:#3F1D6B;">${rightLines}</td></tr></table></td></tr>
<tr><td style="padding:0 24px 20px;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;line-height:18px;text-align:center;">
<tr><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Service</th><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Description</th><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Rate</th><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Amount</th></tr>
<tr><td style="padding:12px 4px;background:#F6F3FA;">Lodging</td><td style="padding:12px 4px;background:#F6F3FA;">${escapeHtml(payload.propertyName)}<br>${escapeHtml([nightsLabel, guestLine].filter(Boolean).join(', '))}</td><td style="padding:12px 4px;background:#F6F3FA;">${amountText} per stay</td><td style="padding:12px 4px;background:#F6F3FA;">${amountText}</td></tr>
</table></td></tr>
<tr><td style="padding:0 24px 20px;"><table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;text-align:center;border-top:2px solid #E5BD52;">
<tr><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Subtotal</th><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Tax</th><th style="padding:8px 4px;border-bottom:1px solid #3F1D6B;color:#3F1D6B;">Total paid</th></tr>
<tr><td style="padding:12px 4px;background:#F6F3FA;">${amountText}</td><td style="padding:12px 4px;background:#F6F3FA;">Not itemised</td><td style="padding:12px 4px;background:#F6F3FA;"><b style="font-size:18px;color:#3F1D6B;">${amountText}</b></td></tr>
</table></td></tr>
<tr><td style="padding:0 24px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:12px;line-height:20px;"><tr><td>${statusLine}<br>Transaction ID: ${escapeHtml(payload.payment.transactionId || '—')}</td></tr></table></td></tr>
<tr><td style="padding:20px 24px;background:#3F1D6B;color:#FFFFFF;font-size:12px;line-height:20px;">Questions? Email ${escapeHtml(company.email)}<br><span style="color:#E5BD52;">This is a payment receipt, not a tax invoice.</span></td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}
