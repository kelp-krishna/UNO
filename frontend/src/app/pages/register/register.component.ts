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

interface RegisterFormControls {
  username: FormControl<string>;
  password: FormControl<string>;
}

/**
 * Registers new UNO player accounts and navigates to the home lobby screen.
 */
@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './register.component.html',
})
export class RegisterComponent {
  readonly errorMessage = signal<string | null>(null);
  readonly form: FormGroup<RegisterFormControls>;
  readonly loading = signal(false);

  private readonly authService = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly router = inject(Router);

  constructor() {
    this.form = this.fb.nonNullable.group({
      username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(30)]],
      password: ['', [Validators.required, Validators.minLength(6)]],
    });
  }

  async onSubmit(): Promise<void> {
    if (this.form.invalid || this.loading()) return;
    this.loading.set(true);
    this.errorMessage.set(null);

    const { username, password } = this.form.getRawValue();
    try {
      await this.authService.register(username, password);
      await this.router.navigate(['/home']);
    } catch (err: unknown) {
      this.errorMessage.set(extractHttpErrorMessage(err, 'Registration failed'));
    } finally {
      this.loading.set(false);
    }
  }
}
