import { ReceiptPayload } from './receipts.types';
import {
  escapeHtml,
  firstName,
  formatAmount,
  formatDateTime,
  formatNights,
  formatPaymentMethod,
  formatPaymentStatus,
  formatShortDate,
} from './receipts.format';

export function renderReceiptEmailHtml(payload: ReceiptPayload): string {
  const title = `Your receipt for ${escapeHtml(payload.propertyName)} (${escapeHtml(payload.bookingRef)})`;
  const checkIn = formatShortDate(payload.checkIn) ?? formatShortDate(payload.serviceDate);
  const checkOut = formatShortDate(payload.checkOut);
  const datePhrase =
    checkIn && checkOut
      ? `${checkIn.day} to ${checkOut.day} ${checkOut.year}`
      : checkIn
        ? checkIn.full
        : '';
  const preheader = `We received ${formatAmount(payload.amount, payload.currency)} for your stay${datePhrase ? `, ${datePhrase}` : ''}.`;

  const checkInLabel = payload.checkIn ? 'Check-in' : 'Service date';
  const checkInDay = checkIn ? escapeHtml(checkIn.day) : '&mdash;';
  const checkInYear = checkIn ? escapeHtml(checkIn.year) : '';
  const checkOutDay = checkOut ? escapeHtml(checkOut.day) : '&mdash;';
  const checkOutYear = checkOut ? escapeHtml(checkOut.year) : '';
  const nightsLabel = formatNights(payload.nights);
  const nightsCell = nightsLabel ? escapeHtml(nightsLabel) : '&nbsp;';
  const greeting = `Hi ${escapeHtml(firstName(payload.guestName))}, we’ve received your payment. Here is your receipt.`;
  const amountText = escapeHtml(formatAmount(payload.amount, payload.currency));
  const currency = escapeHtml(payload.currency || 'ZMW');
  const company = payload.company;

  const row = (label: string, value: string, bold = false) =>
    bold
      ? `<tr><td>${label}</td><td align="right"><b>${value}</b></td></tr>`
      : `<tr><td>${label}</td><td align="right">${value}</td></tr>`;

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

<tr><td style="background:#3F1D6B;padding:28px;color:#FFFFFF;">
<div style="font:bold 14px Verdana,sans-serif;color:#E5BD52;">Nearby Escapes</div>
<div style="font:34px Georgia,serif;padding-top:16px;">Receipt</div>
<div style="font-size:14px;padding-top:4px;color:#E5BD52;"><b>${escapeHtml(payload.receiptNo)}</b></div>
<div style="font:24px Georgia,serif;padding-top:22px;">${escapeHtml(payload.propertyName)}</div>
<div style="font-size:14px;line-height:22px;padding-top:8px;color:#E4DAF2;">${greeting}</div>
</td></tr>

<tr><td style="background:#E5BD52;padding:20px 28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr>
<td width="40%" style="font-size:12px;">${checkInLabel}<div style="font:24px Georgia,serif;padding-top:4px;">${checkInDay}</div>${checkInYear}</td>
<td width="20%" align="center" style="font-size:12px;">${nightsCell}</td>
<td width="40%" align="right" style="font-size:12px;">Check-out<div style="font:24px Georgia,serif;padding-top:4px;">${checkOutDay}</div>${checkOutYear}</td>
</tr>
</table>
</td></tr>

<tr><td style="padding:24px 28px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;line-height:30px;">
${row('Booking reference', escapeHtml(payload.bookingRef), true)}
${row('Payment status', escapeHtml(formatPaymentStatus(payload.payment.status)))}
${row('Payment date', escapeHtml(formatDateTime(payload.payment.paidAt)))}
${row('Payment method', escapeHtml(formatPaymentMethod(payload.payment.method)))}
${row('Transaction ID', escapeHtml(payload.payment.transactionId || '—'))}
${row('Guest', escapeHtml(payload.guestName))}
${row('Guests', escapeHtml(String(payload.guests ?? 1)))}
${row('Email', escapeHtml(payload.guestEmail || '—'))}
${row('Phone', escapeHtml(payload.guestPhone || '—'))}
</table>
</td></tr>

<tr><td style="padding:8px 28px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:2px solid #3F1D6B;">
<tr><td style="padding-top:16px;font-size:14px;"><b>Amount paid</b></td>
<td align="right" style="padding-top:16px;font:28px Georgia,serif;">${amountText}</td></tr>
<tr><td colspan="2" align="right" style="font-size:12px;color:#645873;">${currency}</td></tr>
</table>
</td></tr>

<tr><td style="padding:20px 28px 28px;background:#F6F3FA;font-size:12px;line-height:20px;color:#4C405C;">
Keep your booking reference handy when you arrive. If anything here looks wrong, contact Nearby Escapes before you travel.<br><br>
<b>${escapeHtml(company.name)}</b><br>
${escapeHtml(company.address)}<br><a href="mailto:${escapeHtml(company.email)}" style="color:#3F1D6B;">${escapeHtml(company.email)}</a><br>${escapeHtml(company.phone)}<br>TPIN ${escapeHtml(company.tpin)}<br><br>
This is a payment receipt, not a tax invoice.
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}
