import { Module } from '@nestjs/common';
import { RoomsModule } from '../rooms/rooms.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [RoomsModule],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}
