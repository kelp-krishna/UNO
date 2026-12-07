import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GameHistoryItem } from '@app/models/uno.models';
import { AuthService } from '@app/services/auth.service';

const PAGE_SIZE_OPTIONS: readonly number[] = [5, 10, 20, 50, 100];

/**
 * Displays paginated match history for the signed-in player.
 */
@Component({
  selector: 'app-game-history',
  imports: [RouterLink, DatePipe],
  templateUrl: './game-history.component.html',
  styleUrl: './game-history.component.css',
})
export class GameHistoryComponent implements OnInit {
  readonly authService = inject(AuthService);
  readonly error = signal<string | null>(null);
  readonly history = signal<GameHistoryItem[]>([]);
  readonly limit = signal(20);
  readonly loading = signal(true);
  readonly page = signal(1);
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly total = signal(0);

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));

  async ngOnInit(): Promise<void> {
    await this.loadHistory();
  }

  async goToPage(nextPage: number): Promise<void> {
    if (nextPage < 1 || nextPage > this.totalPages() || nextPage === this.page()) {
      return;
    }
    this.page.set(nextPage);
    await this.loadHistory();
  }

  async logout(): Promise<void> {
    await this.authService.logout();
  }

  async onPageSizeChange(event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const nextLimit = Number.parseInt(select.value, 10);
    if (!Number.isFinite(nextLimit) || nextLimit === this.limit()) {
      return;
    }
    this.limit.set(nextLimit);
    this.page.set(1);
    await this.loadHistory();
  }

  private async loadHistory(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.authService.getHistory(this.page(), this.limit());
      this.history.set(res.items);
      this.total.set(res.total);
    } catch {
      this.error.set('Failed to load match history');
    } finally {
      this.loading.set(false);
    }
  }
}
