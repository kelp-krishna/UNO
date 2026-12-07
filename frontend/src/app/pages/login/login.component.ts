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
import { extractHttpErrorMessage } from '@app/utils/error.util';

interface LoginFormControls {
  username: FormControl<string>;
  password: FormControl<string>;
}

/**
 * Authenticates existing UNO players and resumes active rooms if present.
 */
@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './login.component.html',
})
export class LoginComponent {
  readonly errorMessage = signal<string | null>(null);
  readonly form: FormGroup<LoginFormControls>;
  readonly loading = signal(false);

  private readonly authService = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  constructor() {
    this.form = this.fb.nonNullable.group({
      username: ['', [Validators.required]],
      password: ['', [Validators.required]],
    });
  }

  async onSubmit(): Promise<void> {
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.errorMessage.set(null);

    const { username, password } = this.form.getRawValue();
    try {
      const res = await this.authService.login(username, password);
      if (res.activeRoom) {
        const target =
          res.activeRoom.status === 'active'
            ? `/game/${res.activeRoom.roomCode}`
            : `/lobby/${res.activeRoom.roomCode}`;
        await this.router.navigateByUrl(target);
      } else {
        await this.router.navigate(['/home']);
      }
    } catch (err: unknown) {
      this.errorMessage.set(extractHttpErrorMessage(err, 'Login failed'));
    } finally {
      this.loading.set(false);
    }
  }
}
