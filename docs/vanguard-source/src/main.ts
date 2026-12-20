import './style.css';
import { Game } from './Game';

function showFatal(message: string): void {
  let el = document.getElementById('fatal-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal-overlay';
    document.body.appendChild(el);
  }
  el.className = 'fatal-overlay';
  el.innerHTML = `
    <div class="fatal-card">
      <div class="fatal-title">PROJECT VANGUARD // SYSTEM FAULT</div>
      <div class="fatal-msg"></div>
      <div class="fatal-hint">WebGL2 is required. Update your graphics driver or enable hardware acceleration.</div>
      <button class="btn primary" id="fatal-reload">RELOAD SYSTEM</button>
    </div>`;
  const msg = el.querySelector('.fatal-msg');
  if (msg) msg.textContent = message;
  el.querySelector('#fatal-reload')?.addEventListener('click', () => window.location.reload());
}

function boot(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root') as HTMLElement | null;
  if (!canvas || !uiRoot) {
    showFatal('Missing #game-canvas or #ui-root in index.html.');
    return;
  }
  let game: Game;
  try {
    game = new Game(canvas, uiRoot);
  } catch (err) {
    console.error('[Vanguard] boot failure', err);
    showFatal(err instanceof Error ? err.message : String(err));
    return;
  }

  // Web Audio unlock must happen inside a real user gesture.
  window.addEventListener('pointerdown', () => game.unlockAudio(), true);
  window.addEventListener('keydown', () => game.unlockAudio(), true);
  canvas.addEventListener('click', () => {
    game.unlockAudio();
    game.handleCanvasClick();
  });
  window.addEventListener('error', (e) => {
    console.error('[Vanguard] runtime error', e.error ?? e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[Vanguard] unhandled rejection', e.reason);
  });
  (window as unknown as { __vanguard?: Game }).__vanguard = game;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
