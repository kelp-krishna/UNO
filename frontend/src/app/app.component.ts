import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

/**
 * Root shell component hosting the active Angular route outlet.
 */
@Component({
  imports: [RouterOutlet],
  selector: 'app-root',
  templateUrl: './app.component.html',
})
export class App {
  protected readonly title = signal('UNO Multiplayer');
}
