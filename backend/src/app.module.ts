import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './db/database.module';
import { RoomsModule } from './rooms/rooms.module';
import { UnoModule } from './uno/uno.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    JwtModule.register({
      global: true,
      secret: process.env.JWT_SECRET,
      signOptions: { expiresIn: '7d' },
    }),
    DatabaseModule,
    UnoModule,
    RoomsModule,
    AuthModule,
    UsersModule,
  ],
})
export class AppModule {}
