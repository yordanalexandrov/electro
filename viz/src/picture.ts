import type { PerspectiveCamera } from 'three';

/** The picture to save has this many pixels for one of the screen, each way. */
const PICTURE = 2;

/**
 * The view now, `PICTURE` times the screen. It is put together from pieces as big as the canvas, so that nothing is
 * resized for it and the memory of the video card is enough on any screen. `render` draws the view of `camera` in the
 * canvas; `fade` is for when what is drawn at its edge goes by what is around it.
 */
export function drawPicture(el: HTMLCanvasElement, camera: PerspectiveCamera, render: () => void, fade: boolean): HTMLCanvasElement {
  // looking at a piece changes it
  const { aspect } = camera;
  const scale = PICTURE * (window.devicePixelRatio || 1), out = document.createElement('canvas'), piece = document.createElement('canvas');
  out.width = Math.round(el.clientWidth * scale); out.height = Math.round(el.clientHeight * scale);
  const ctx = out.getContext('2d'), pen = piece.getContext('2d'); if (!ctx || !pen) throw new Error('no canvas for the picture');
  // the corners at the edge of a piece are darkened without what is beyond it, so the pieces overlap and each fades
  // into the one before: no line shows between them
  const w = el.width, h = el.height, edge = Math.floor(Math.min(w, h) / 6), dx = w - 2 * edge, dy = h - 2 * edge;
  piece.width = w; piece.height = h;
  const fadeIn = (x: number, y: number): void => {
    const g = pen.createLinearGradient(0, 0, x, y); g.addColorStop(0, 'transparent'); g.addColorStop(1, '#000');
    pen.globalCompositeOperation = 'destination-in'; pen.fillStyle = g; pen.fillRect(0, 0, w, h);
  };
  try {
    for (let y = 0; y < out.height; y += dy) for (let x = 0; x < out.width; x += dx) {
      camera.setViewOffset(out.width, out.height, x - edge, y - edge, w, h);
      render();
      pen.globalCompositeOperation = 'copy'; pen.drawImage(el, 0, 0);
      if (x && fade) fadeIn(2 * edge, 0);
      if (y && fade) fadeIn(0, 2 * edge);
      ctx.drawImage(piece, x - edge, y - edge);
    }
  } finally {
    camera.clearViewOffset(); camera.aspect = aspect; camera.updateProjectionMatrix();
    // before the browser shows the canvas again
    render();
  }
  return out;
}
