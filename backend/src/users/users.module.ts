import { Module } from '@nestjs/common';
import { RoomsModule } from '../rooms/rooms.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [RoomsModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
