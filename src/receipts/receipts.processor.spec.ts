jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => () => undefined,
  WorkerHost: class {},
}));

import { ReceiptEventsProcessor } from './receipts.processor';
import {
  PACKAGE_RECEIPT_GENERATION_JOB,
  RECEIPT_GENERATION_JOB,
} from '../queues/queues.constants';

describe('ReceiptEventsProcessor', () => {
  let receipts: any;
  let processor: ReceiptEventsProcessor;

  beforeEach(() => {
    receipts = {
      generateAndStoreBooking: jest.fn().mockResolvedValue('AVAILABLE'),
      generateAndStorePackage: jest.fn().mockResolvedValue('AVAILABLE'),
    };
    processor = new ReceiptEventsProcessor(receipts);
  });

  it('hands a booking receipt job to the receipt service', async () => {
    await processor.process({
      name: RECEIPT_GENERATION_JOB,
      data: { bookingId: 'b1' },
    } as any);

    expect(receipts.generateAndStoreBooking).toHaveBeenCalledWith('b1');
    expect(receipts.generateAndStorePackage).not.toHaveBeenCalled();
  });

  it('hands a package receipt job to the receipt service', async () => {
    await processor.process({
      name: PACKAGE_RECEIPT_GENERATION_JOB,
      data: { packageBookingId: 'p1' },
    } as any);

    expect(receipts.generateAndStorePackage).toHaveBeenCalledWith('p1');
  });

  it('ignores other job names and jobs without an id', async () => {
    await processor.process({
      name: 'some-other-job',
      data: { bookingId: 'b1' },
    } as any);
    await processor.process({
      name: RECEIPT_GENERATION_JOB,
      data: {},
    } as any);

    expect(receipts.generateAndStoreBooking).not.toHaveBeenCalled();
    expect(receipts.generateAndStorePackage).not.toHaveBeenCalled();
  });
});
