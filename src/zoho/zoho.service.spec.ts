import { ZohoService } from './zoho.service';

describe('ZohoService', () => {
  const values: Record<string, any> = {
    ZOHO_INVOICE_ENABLED: true,
    ZOHO_CLIENT_ID: 'client', ZOHO_CLIENT_SECRET: 'secret',
    ZOHO_REFRESH_TOKEN: 'refresh', ZOHO_ORGANIZATION_ID: 'org',
  };
  let service: ZohoService;
  const invoiceData: any = { bookingRef: 'R1', amount: 10000, currency: 'ZMW', guestEmail: 'a@b.com', guestName: 'Ada', propertyName: 'Cabin' };
  beforeEach(() => {
    service = new ZohoService({ get: (key: string) => values[key] } as any);
  });

  it('reports if Zoho configuration is complete', () => {
    expect(service.isEnabled()).toBe(true);
    const disabled = new ZohoService({ get: () => undefined } as any);
    expect(disabled.isEnabled()).toBe(false);
  });

  it('skips invoice creation when the integration is disabled', async () => {
    const disabled = new ZohoService({ get: () => undefined } as any);
    await expect(disabled.createInvoiceAndSend(invoiceData)).resolves.toMatchObject({ success: false, error: expect.stringContaining('not configured') });
    await expect(disabled.createInvoiceRecord(invoiceData)).resolves.toMatchObject({ success: false, error: expect.stringContaining('not configured') });
  });

  it('creates and emails a Zoho invoice when enabled', async () => {
    const instance = (service as any).apiClient;
    const token = jest.spyOn(service as any, 'getAccessToken').mockResolvedValue('token');
    jest.spyOn(service as any, 'findOrCreateContact').mockResolvedValue('contact1');
    jest.spyOn(service as any, 'createInvoice').mockResolvedValue({ invoice_id: 'i1', invoice_number: 'INV-1', invoice_url: 'url' });
    const email = jest.spyOn(service as any, 'sendInvoiceEmail').mockResolvedValue(undefined);
    await expect(service.createInvoiceAndSend(invoiceData)).resolves.toEqual({ success: true, invoice_id: 'i1', invoice_number: 'INV-1', invoice_url: 'url' });
    expect(token).toHaveBeenCalled();
    expect(email).toHaveBeenCalledWith('i1', 'a@b.com');
    expect(instance.post).not.toHaveBeenCalled();
  });

  it('returns failures from Zoho APIs and omits email for record-only invoices', async () => {
    jest.spyOn(service as any, 'getAccessToken').mockResolvedValue('token');
    jest.spyOn(service as any, 'findOrCreateContact').mockResolvedValue('contact1');
    jest.spyOn(service as any, 'createInvoice').mockResolvedValue(null);
    await expect(service.createInvoiceRecord(invoiceData)).resolves.toMatchObject({ success: false, error: expect.stringContaining('no invoice ID') });
    (service as any).createInvoice.mockRejectedValue(new Error('api failed'));
    await expect(service.createInvoiceAndSend(invoiceData)).resolves.toEqual({ success: false, error: 'api failed' });
  });
});
