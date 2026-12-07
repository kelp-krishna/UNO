import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UserStats } from '@app/models/uno.models';
import { AuthService } from '@app/services/auth.service';

/**
 * Displays win/loss and win-rate summary statistics for the signed-in player.
 */
@Component({
  selector: 'app-stats',
  imports: [RouterLink],
  templateUrl: './stats.component.html',
  styleUrl: './stats.component.css',
})
export class StatsComponent implements OnInit {
  readonly authService = inject(AuthService);
  readonly error = signal<string | null>(null);
  readonly loading = signal(true);
  readonly stats = signal<UserStats | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const res = await this.authService.getStats();
      this.stats.set(res);
    } catch {
      this.error.set('Failed to load stats');
    } finally {
      this.loading.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.authService.logout();
  }
}
