import { Routes } from '@angular/router';
import { authGuard } from '@app/guards/auth.guard';
import { guestGuard } from '@app/guards/guest.guard';

export const routes: Routes = [
  {
    path: 'login',
    title: 'UNO - Login',
    canActivate: [guestGuard],
    loadComponent: () => import('@app/pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    title: 'UNO - Register',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('@app/pages/register/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'home',
    title: 'UNO - Home',
    canActivate: [authGuard],
    loadComponent: () => import('@app/pages/home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'lobby/:roomCode',
    title: 'UNO - Room Lobby',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@app/pages/room-lobby/room-lobby.component').then((m) => m.RoomLobbyComponent),
  },
  {
    path: 'game/:roomCode',
    title: 'UNO - Game Table',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@app/pages/game-board/game-board.component').then((m) => m.GameBoardComponent),
  },
  {
    path: 'history',
    title: 'UNO - Match History',
    canActivate: [authGuard],
    loadComponent: () =>
      import('@app/pages/game-history/game-history.component').then((m) => m.GameHistoryComponent),
  },
  {
    path: 'stats',
    title: 'UNO - Player Stats',
    canActivate: [authGuard],
    loadComponent: () => import('@app/pages/stats/stats.component').then((m) => m.StatsComponent),
  },
  { path: '', redirectTo: 'home', pathMatch: 'full' },
  { path: '**', redirectTo: 'home' },
];
