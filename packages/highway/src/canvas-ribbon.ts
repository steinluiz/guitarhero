import { RenderContainer, type Renderer } from "pixi.js";
import { COLORS, itemAt } from "./layout.ts";

const fills = new Map<number, string>(
  COLORS.map((color) => [color, `#${color.toString(16).padStart(6, "0")}`]),
);

// Pixi v8.23 has no Canvas MeshPipe. Consume the same four projected
// vertices as the GPU mesh, at the same position in the display list.
export class CanvasRibbon extends RenderContainer {
  readonly vertices = new Float32Array(8);

  override render(renderer: Renderer) {
    if (!("canvasContext" in renderer)) return;
    const system = renderer.canvasContext,
      ctx = system.activeContext;
    const v = this.vertices;
    ctx.save();
    system.setContextTransform(this.worldTransform);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = this.groupAlpha;
    ctx.fillStyle = fills.get(this.tint) ?? "white";
    ctx.beginPath();
    ctx.moveTo(itemAt(v, 0), itemAt(v, 1));
    for (let i = 2; i < v.length; i += 2)
      ctx.lineTo(itemAt(v, i), itemAt(v, i + 1));
    ctx.fill();
    ctx.restore();
  }
}
