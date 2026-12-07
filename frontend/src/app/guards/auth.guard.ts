import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '@app/services/auth.service';

export const authGuard: CanActivateFn = async (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.initialized()) {
    await authService.hydrate();
  }

  if (!authService.currentUser()) {
    return router.createUrlTree(['/login']);
  }

  const active = authService.activeRoom();
  if (active) {
    const targetUrl =
      active.status === 'active' ? `/game/${active.roomCode}` : `/lobby/${active.roomCode}`;
    authService.clearActiveRoom();
    if (!state.url.startsWith(targetUrl)) {
      return router.createUrlTree([targetUrl]);
    }
  }

  return true;
};
