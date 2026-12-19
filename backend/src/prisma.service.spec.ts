import { describe, it, expect, vi } from 'vitest';
import { retryDbOperation } from './prisma.service';

describe('retryDbOperation', () => {
  it('returns immediately when the operation succeeds on the first try', async () => {
    const op = vi.fn().mockResolvedValue('ok');
    const result = await retryDbOperation('testOp', op, 3, 1);
    expect(result).toBe('ok');
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('retries transient failures and succeeds once the database recovers', async () => {
    const op = vi
      .fn()
      .mockRejectedValueOnce(new Error('FATAL: the database system is shutting down'))
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValue('connected');

    const result = await retryDbOperation('testOp', op, 4, 1);
    expect(result).toBe('connected');
    expect(op).toHaveBeenCalledTimes(3);
  });

  it('rethrows the last error after exhausting maxAttempts', async () => {
    const finalError = new Error('still down');
    const op = vi.fn().mockRejectedValue(finalError);

    await expect(retryDbOperation('testOp', op, 3, 1)).rejects.toThrow('still down');
    expect(op).toHaveBeenCalledTimes(3);
  });
});
