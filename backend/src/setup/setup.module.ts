import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { SetupController } from './setup.controller.js';
import { SetupService } from './setup.service.js';
import { SetupTokenHolder } from './setup-token.js';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [SetupController],
  providers: [SetupService, SetupTokenHolder],
})
export class SetupModule {}
