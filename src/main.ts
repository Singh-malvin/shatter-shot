/**
 * Application entry point for Shatter Shot.
 */

import { GameEngine } from './core/GameEngine';

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui-root');

  if (!canvas || !uiRoot) {
    throw new Error('Missing #renderCanvas or #ui-root element in index.html');
  }

  const game = new GameEngine(canvas, uiRoot);
  try {
    await game.start();
  } catch (err) {
    console.error('[ShatterShot] Failed to boot game engine:', err);
    uiRoot.innerHTML = `
      <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#f8fafc;padding:24px;text-align:center;">
        <div>
          <h2 style="color:#ff6b35;margin-bottom:8px;">Could not initialize Shatter Shot</h2>
          <p style="color:#cbd5e1;font-size:14px;">${err instanceof Error ? err.message : String(err)}</p>
        </div>
      </div>
    `;
  }
}

void bootstrap();
