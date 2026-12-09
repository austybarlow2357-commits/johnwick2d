import { clamp, damp } from './math.js';

/**
 * Camera that frames a room. If the room fits on screen it is centred (pure
 * top-down "the room is a stage"); if it does not fit, the camera follows the
 * player with a dead zone. On top of that: shake, punch-in zoom, and slow-mo
 * zoom. Everything else is cosmetic.
 */
export class Camera {
  cx = 0;
  cy = 0;
  baseZoom = 1;
  zoom = 1;

  private roomW = 0;
  private roomH = 0;
  private viewW = 0;
  private viewH = 0;

  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;
  private shakeTime = 0;
  private punch = 0;
  private zoomBias = 0;
  shakeEnabled = true;

  resize(viewW: number, viewH: number) {
    this.viewW = viewW;
    this.viewH = viewH;
    this.recomputeZoom();
  }

  setRoom(w: number, h: number) {
    this.roomW = w;
    this.roomH = h;
    this.recomputeZoom();
  }

  private recomputeZoom() {
    if (!this.viewW) return;
    // Characters must read at ~45px. If the room is bigger than the screen we
    // pan and follow instead of shrinking the whole stage.
    const targetZoom = 1.45;
    const minVisibleW = 780;
    const minVisibleH = 540;
    const z = Math.min(targetZoom, this.viewW / minVisibleW, this.viewH / minVisibleH);
    this.baseZoom = clamp(z, 0.8, 2.2);
    if (!this.roomW) return;
    this.cx = this.roomW / 2;
    this.cy = this.roomH / 2;
  }

  addShake(mag: number) {
    if (!this.shakeEnabled) return;
    this.shakeMag = Math.min(26, this.shakeMag + mag);
    this.shakeTime = 0;
  }

  addPunch(amt: number) {
    this.punch = Math.min(0.22, this.punch + amt);
  }

  /** Extra zoom from bullet time (negative pulls in). */
  setZoomBias(v: number) {
    this.zoomBias = v;
  }

  update(dt: number, target: { x: number; y: number } | null) {
    this.punch = damp(this.punch, 0, 9, dt);
    this.zoom = this.baseZoom * (1 + this.punch + this.zoomBias);

    if (target) {
      // How much of the room is visible at this zoom.
      const visW = this.viewW / this.zoom;
      const visH = this.viewH / this.zoom;
      const marginX = Math.min(220, visW * 0.22);
      const marginY = Math.min(180, visH * 0.22);
      let tx = this.roomW / 2;
      let ty = this.roomH / 2;
      if (visW < this.roomW) {
        tx = clamp(target.x, visW / 2 - marginX * 0, this.roomW - visW / 2);
        // soft deadzone: only move when outside the middle band
        const lo = visW / 2 - marginX;
        const hi = this.roomW - visW / 2 + marginX;
        tx = clamp(target.x, Math.min(lo, hi), Math.max(lo, hi));
        tx = clamp(tx, visW / 2, Math.max(visW / 2, this.roomW - visW / 2));
      }
      if (visH < this.roomH) {
        const lo = visH / 2 - marginY;
        const hi = this.roomH - visH / 2 + marginY;
        ty = clamp(target.y, Math.min(lo, hi), Math.max(lo, hi));
        ty = clamp(ty, visH / 2, Math.max(visH / 2, this.roomH - visH / 2));
      }
      this.cx = damp(this.cx, tx, 12, dt);
      this.cy = damp(this.cy, ty, 12, dt);
    }

    // Shake: decaying random offset.
    this.shakeTime += dt;
    if (this.shakeMag > 0.05) {
      const t = this.shakeTime * 60;
      this.shakeX = (Math.sin(t * 12.9898) * 0.6 + Math.sin(t * 7.233) * 0.4) * this.shakeMag;
      this.shakeY = (Math.cos(t * 11.377) * 0.6 + Math.cos(t * 5.711) * 0.4) * this.shakeMag;
      this.shakeMag = damp(this.shakeMag, 0, 11, dt);
    } else {
      this.shakeMag = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  /** Applies the world transform to a 2D context. Caller must save/restore. */
  apply(ctx: CanvasRenderingContext2D, dpr: number) {
    ctx.setTransform(
      dpr * this.zoom, 0, 0, dpr * this.zoom,
      dpr * (this.viewW / 2 - this.cx * this.zoom + this.shakeX),
      dpr * (this.viewH / 2 - this.cy * this.zoom + this.shakeY),
    );
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - this.viewW / 2 - this.shakeX) / this.zoom + this.cx,
      y: (sy - this.viewH / 2 - this.shakeY) / this.zoom + this.cy,
    };
  }

  worldToScreen(wx: number, wy: number): { x: number; y: number } {
    return {
      x: (wx - this.cx) * this.zoom + this.viewW / 2 + this.shakeX,
      y: (wy - this.cy) * this.zoom + this.viewH / 2 + this.shakeY,
    };
  }

  get viewWidthWorld() {
    return this.viewW / this.zoom;
  }
  get viewHeightWorld() {
    return this.viewH / this.zoom;
  }

  /** Visible world rect, for clipping big offscreen canvases. */
  visibleRect(pad = 0) {
    const w = this.viewW / this.zoom;
    const h = this.viewH / this.zoom;
    return { x: this.cx - w / 2 - pad, y: this.cy - h / 2 - pad, w: w + pad * 2, h: h + pad * 2 };
  }
}