import { Component, inject, signal } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@app/services/auth.service';
import { SocketService } from '@app/services/socket.service';
import { extractHttpErrorMessage } from '@app/utils/error.util';

interface JoinRoomFormControls {
  roomCode: FormControl<string>;
}

/**
 * Landing page after login allowing players to create or join a UNO room.
 */
@Component({
  selector: 'app-home',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
})
export class HomeComponent {
  readonly authService = inject(AuthService);
  readonly creating = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly joinForm: FormGroup<JoinRoomFormControls>;
  readonly joining = signal(false);

  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);
  private readonly socketService = inject(SocketService);

  constructor() {
    this.joinForm = this.fb.nonNullable.group({
      roomCode: ['', [Validators.required, Validators.minLength(6), Validators.maxLength(6)]],
    });
  }

  async createRoom(): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    this.errorMessage.set(null);

    try {
      const { roomCode } = await this.authService.createRoom();
      await this.router.navigate(['/lobby', roomCode]);
    } catch (err: unknown) {
      this.errorMessage.set(extractHttpErrorMessage(err, 'Could not create room'));
    } finally {
      this.creating.set(false);
    }
  }

  async joinRoom(): Promise<void> {
    if (this.joinForm.invalid || this.joining()) return;
    this.joining.set(true);
    this.errorMessage.set(null);

    const code = this.joinForm.getRawValue().roomCode.trim().toUpperCase();
    try {
      const ack = await this.socketService.joinRoom(code);
      if (!ack.ok) {
        this.errorMessage.set(ack.message || 'Could not join room');
        return;
      }

      if (ack.status === 'active' || ack.status === 'finished') {
        await this.router.navigate(['/game', code]);
      } else {
        await this.router.navigate(['/lobby', code]);
      }
    } finally {
      this.joining.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.authService.logout();
  }
}
