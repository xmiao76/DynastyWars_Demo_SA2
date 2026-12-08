import Phaser from 'phaser';
import { GameScene } from './scenes/GameScene';

function showBootError(msg: string): void {
  const el = document.getElementById('boot-error');
  if (el) {
    el.style.display = 'block';
    el.textContent = `Red Cliffs Ablaze failed to start:\n${msg}`;
  }
}

window.addEventListener('error', (e) => {
  if (!document.querySelector('canvas')) showBootError(String(e.message ?? e.error));
});

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-root',
  width: 960,
  height: 540,
  backgroundColor: '#0a0d14',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: { antialias: true, pixelArt: false },
  fps: { target: 60 },
  scene: [GameScene],
};

try {
  const game = new Phaser.Game(config);
  (window as unknown as { __game?: Phaser.Game }).__game = game;
} catch (err) {
  showBootError(String(err));
}
