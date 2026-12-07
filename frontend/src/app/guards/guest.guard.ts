import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '@app/services/auth.service';

export const guestGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  if (!authService.initialized()) {
    await authService.hydrate();
  }

  if (authService.currentUser()) {
    const active = authService.activeRoom();
    if (active) {
      const targetUrl =
        active.status === 'active' ? `/game/${active.roomCode}` : `/lobby/${active.roomCode}`;
      return router.createUrlTree([targetUrl]);
    }
    return router.createUrlTree(['/home']);
  }

  return true;
};
