import { ConflictException, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { type AuthenticatedRequest, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RoomService } from './room.service';

@Controller('api/rooms')
export class RoomsController {
  constructor(private readonly roomService: RoomService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  createRoom(@Req() req: AuthenticatedRequest): { roomCode: string } {
    const existing = this.roomService.findActiveRoomByUserId(req.user.id);
    if (existing) {
      throw new ConflictException(`Already in active room ${existing.roomCode}`);
    }

    const room = this.roomService.createRoom(req.user.id, req.user.username);
    return { roomCode: room.roomCode };
  }
}
