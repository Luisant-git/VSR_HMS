import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const startupLogger = new Logger('DatabaseStartup');

/**
 * Retries a startup database operation when PostgreSQL is briefly restarting
 * (e.g., during unattended-upgrades or system boot).
 */
export async function retryDbOperation<T>(
  operationName: string,
  operation: () => Promise<T>,
  maxAttempts = 10,
  delayMs = 2000,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts) break;
      const message = error instanceof Error ? error.message : String(error);
      startupLogger.warn(
        `${operationName} failed (attempt ${attempt}/${maxAttempts}): ${message}. Retrying in ${delayMs}ms...`,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await retryDbOperation('PrismaService.$connect', () => this.$connect());
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
