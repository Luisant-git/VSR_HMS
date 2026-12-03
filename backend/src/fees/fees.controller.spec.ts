import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { vi } from 'vitest';
import { FeesController } from './fees.controller';
import { FeesService } from './fees.service';
import { RazorpayPaymentService } from './razorpay-payment.service';

describe('FeesController', () => {
  let controller: FeesController;
  const findDeveloperLogs = vi.fn().mockResolvedValue({ items: [], total: 0 });

  beforeEach(async () => {
    findDeveloperLogs.mockClear();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FeesController],
      providers: [
        { provide: FeesService, useValue: {} },
        { provide: RazorpayPaymentService, useValue: { findDeveloperLogs } },
      ],
    }).compile();

    controller = module.get<FeesController>(FeesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('returns Razorpay logs with the date range inclusive of the selected end date', async () => {
    await controller.findRazorpayLogs(
      { user: { role: 'DEVELOPER' } },
      'ALL',
      '2026-12-01',
      '2026-12-03',
    );

    expect(findDeveloperLogs).toHaveBeenCalledWith({
      status: undefined,
      fromDate: new Date('2026-12-01T00:00:00.000Z'),
      toDate: new Date('2026-12-04T00:00:00.000Z'),
      page: 1,
      limit: 20,
    });
  });

  it('does not expose Razorpay logs to non-developer users', () => {
    expect(() =>
      controller.findRazorpayLogs({ user: { role: 'ADMIN' } }),
    ).toThrow(UnauthorizedException);
    expect(findDeveloperLogs).not.toHaveBeenCalled();
  });
});
