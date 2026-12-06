import { forwardRef, Module, type OnModuleInit } from '@nestjs/common';
import { LdapModule } from '../ldap/ldap.module';
import { UsersModule } from '../users/users.module';
import { getJwtExpiresInSeconds, getJwtSecret } from './auth.constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimiter } from './login-rate-limiter';
import {
  DrizzleRevokedTokensRepository,
  RevokedTokensRepository,
} from './revoked-tokens.repository';
import { TokenService } from './token.service';

@Module({
  imports: [LdapModule, forwardRef(() => UsersModule)],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    JwtAuthGuard,
    LoginRateLimiter,
    {
      provide: RevokedTokensRepository,
      useClass: DrizzleRevokedTokensRepository,
    },
  ],
  exports: [TokenService, JwtAuthGuard],
})
export class AuthModule implements OnModuleInit {
  onModuleInit(): void {
    getJwtSecret();
    getJwtExpiresInSeconds();
  }
}
