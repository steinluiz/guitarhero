import { RenderContainer, type Renderer } from "pixi.js";
import { COLORS, itemAt, POWER } from "./layout.ts";

const fills = new Map<number, string>(
  [...COLORS, POWER].map((color) => [color, `#${color.toString(16).padStart(6, "0")}`]),
);

// Pixi v8.23 has no Canvas MeshPipe. Consume the same four projected
// vertices as the GPU mesh, at the same position in the display list.
export class CanvasRibbon extends RenderContainer {
  readonly vertices = new Float32Array(8);
  held = false;

  override render(renderer: Renderer) {
    if (!("canvasContext" in renderer)) return;
    const system = renderer.canvasContext,
      ctx = system.activeContext;
    const v = this.vertices;
    ctx.save();
    system.setContextTransform(this.worldTransform);
    ctx.globalCompositeOperation = "source-over";
    const color = fills.get(this.tint) ?? "white";
    const top = itemAt(v, 1),
      bottom = itemAt(v, 5);
    const far = (itemAt(v, 0) + itemAt(v, 2)) / 2;
    const near = (itemAt(v, 4) + itemAt(v, 6)) / 2;
    const farWidth = itemAt(v, 2) - far,
      nearWidth = itemAt(v, 4) - near;
    for (let band = 0; band < 5; band++) {
      const ratio = itemAt(widths, band);
      ctx.globalAlpha = this.groupAlpha * itemAt(this.held ? lit : dim, band);
      ctx.fillStyle = band >= 3 ? "white" : color;
      ctx.beginPath();
      ctx.moveTo(far - farWidth * ratio, top);
      ctx.lineTo(far + farWidth * ratio, top);
      ctx.lineTo(near + nearWidth * ratio, bottom);
      ctx.lineTo(near - nearWidth * ratio, bottom);
      ctx.fill();
    }
    ctx.restore();
  }
}

const widths = [1, 0.75, 0.49, 0.25, 0.1];
const lit = [0.12, 0.29, 1, 0.48, 1];
const dim = [0.08, 0.17, 0.9, 0.13, 0.26];
