import { Module } from '@nestjs/common';
import { UnoModule } from '../uno/uno.module';
import { RoomService } from './room.service';
import { RoomsController } from './rooms.controller';
import { RoomsGateway } from './rooms.gateway';

@Module({
  imports: [UnoModule],
  controllers: [RoomsController],
  providers: [RoomService, RoomsGateway],
  exports: [RoomService],
})
export class RoomsModule {}
