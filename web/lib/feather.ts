// Satellite images are shown flat, with soft edges that melt into the basemap.

export const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });

/** An alpha mask: solid in the middle, fading out over `soft` of the short side. */
export function featherMask(width: number, height: number, soft = 0.09): HTMLCanvasElement {
  const mask = document.createElement("canvas");
  mask.width = width;
  mask.height = height;
  const context = mask.getContext("2d")!;
  const blur = Math.min(width, height) * soft;
  // a shadow of an off-canvas shape gives a soft edge in every browser
  context.shadowColor = "#000";
  context.shadowBlur = blur;
  context.shadowOffsetX = width * 2;
  context.beginPath();
  context.roundRect(blur * 0.75 - width * 2, blur * 0.75, width - blur * 1.5, height - blur * 1.5, blur);
  context.fill();
  return mask;
}
