import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DatabaseModule } from '../../database/database.module';
import { RedisModule } from '../../redis/redis.module';
import { OutboxModule } from '../outbox/outbox.module';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { AuthController } from './auth.controller';
import { AuthHooksService } from './auth-hooks.service';
import { AuthService } from './auth.service';
import { FirebaseAdminService } from './firebase-admin.service';
import { FirebaseAuthGuard } from './guards/firebase-auth.guard';
import { InternalOrFirebaseGuard } from './guards/internal-or-firebase.guard';
import { InternalTokenGuard } from './guards/internal-token.guard';
import { RolesGuard } from './guards/roles.guard';
import { User, UserSchema } from './schemas/user.schema';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    OutboxModule,
    MongooseModule.forFeature([{ name: User.name, schema: UserSchema }]),
  ],
  controllers: [AuthController, AdminUsersController],
  providers: [
    AuthService,
    AdminUsersService,
    AuthHooksService,
    FirebaseAdminService,
    FirebaseAuthGuard,
    RolesGuard,
    InternalTokenGuard,
    InternalOrFirebaseGuard,
  ],
  exports: [
    DatabaseModule,
    RedisModule,
    AuthService,
    AuthHooksService,
    FirebaseAdminService,
    FirebaseAuthGuard,
    RolesGuard,
    InternalTokenGuard,
    InternalOrFirebaseGuard,
    MongooseModule,
  ],
})
export class AuthModule {}
