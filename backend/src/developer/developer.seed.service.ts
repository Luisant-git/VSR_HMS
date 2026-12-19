import { Injectable, OnModuleInit } from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { retryDbOperation } from '../prisma.service';

@Injectable()
export class DeveloperSeedService implements OnModuleInit {
  constructor(private readonly usersService: UsersService) {}

  async onModuleInit() {
    await retryDbOperation('DeveloperSeedService.onModuleInit', async () => {
      const existing = await this.usersService.findByEmail('developer@gmail.com');
      if (!existing) {
        await this.usersService.create({
          email: 'developer@gmail.com',
          password: 'password123',
          name: 'Developer',
          role: 'DEVELOPER',
        });
      }
    });
  }
}
