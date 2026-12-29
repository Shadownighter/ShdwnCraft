// Координаты в системе панорамы 476 × 32. Сначала дальние ели, затем ближние.
const pines = [
  [38, 15], [58, 19], [69, 14], [87, 12], [103, 9], [128, 8], [144, 7],
  [337, 7], [350, 9], [369, 10], [386, 15], [405, 14], [421, 18], [439, 15],
  [27, 22], [47, 19], [63, 24], [75, 17], [96, 12], [112, 10], [150, 7],
  [323, 6], [362, 12], [379, 16], [395, 22], [412, 17], [428, 24], [450, 20],
];
let branches: Path2D | undefined;
let hillside: Path2D | undefined;

export function drawPassForest(ctx: CanvasRenderingContext2D, time: number) {
  // Одна форма ветвей используется повторно. У каждого яруса свой изгиб и наклон.
  branches ??= new Path2D("M0 0L-3 4 -2 4 -6 7 -4 7 -9 10 -4 9 -5 10 0 8 4 10 3 9 9 10 5 7 6 7 2 4 3 4Z");
  hillside ??= new Path2D("M-6 23L26 24 42 23 64 25 79 25 96 28 110 29 126 29 142 31 166 32H-6Z M306 32L339 30 354 30 378 27 392 25 407 26 431 23 446 24 482 22V32Z");
  const pan = Math.sin(time * .23);
  ctx.setTransform(ctx.canvas.width / 476, 0, 0, ctx.canvas.height / 32, 0, 0);
  ctx.clearRect(0, 0, 476, 32);
  for (const [index, [x, height]] of pines.entries()) {
    const near = index >= 14;
    const base = 33 - Math.max(0, Math.abs(x - 238) - 85) * .062;
    const trunk = x + pan * (near ? 5 : 2);
    const wind = time * 1.65 - x * .055;
    const gust = .075 * Math.sin(wind) + .032 * Math.sin(wind * 1.73 + index);
    ctx.fillStyle = near ? "#05111a" : "#102331";
    ctx.fillRect(trunk - height * .026, base - height * .44, height * .052, height * .49);
    for (let layer = 0; layer < 6; layer++) {
      const level = 1 - layer * .121;
      const bend = gust * height * level * level;
      const flutter = Math.sin(time * 3.2 - x + layer * .8) * .044;
      ctx.save();
      ctx.translate(trunk + bend, base - level * height);
      ctx.rotate(gust * level + flutter);
      ctx.scale(height * (.008 + layer * .0028), height * .023);
      ctx.fill(branches);
      ctx.restore();
    }
  }

  ctx.save();
  ctx.translate(pan * 5, 0);
  ctx.fillStyle = "#05111a";
  ctx.fill(hillside);
  ctx.restore();

  // Несколько мелких листьев в просветах между деревьями.
  for (let i = 0; i < 6; i++) {
    const t = (time / (4.5 + i * .35) + i * .37) % 1;
    ctx.save();
    ctx.translate((i % 2 ? 340 : 66) + 53 * t + (i % 3) * 12, 13 + t * 15 + Math.sin(t * 9 + i) * 2);
    ctx.rotate(t * 8 + i);
    ctx.fillStyle = i % 3 ? "#9ec5d9" : "#d4a9be";
    ctx.globalAlpha = Math.sin(Math.PI * t) * .72;
    ctx.beginPath();
    ctx.ellipse(0, 0, 1.12, .28 + Math.abs(Math.cos(t * 12)) * .26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
