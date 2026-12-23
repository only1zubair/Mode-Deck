export interface ShareCardOptions {
  title: string;
  subtitle: string;
  stats: Array<{ label: string; value: string }>;
  shareUrl: string;
  eyebrow?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}...`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

export function renderShareCardDataUrl(options: ShareCardOptions): string {
  const width = 1200;
  const height = 630;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Base dark obsidian backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#07090F');
  bgGrad.addColorStop(0.55, '#0B1221');
  bgGrad.addColorStop(1, '#080B12');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient blue/indigo light pools
  const glow1 = ctx.createRadialGradient(220, 120, 20, 220, 120, 520);
  glow1.addColorStop(0, 'rgba(0, 113, 227, 0.34)');
  glow1.addColorStop(1, 'rgba(0, 113, 227, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(1020, 520, 20, 1020, 520, 460);
  glow2.addColorStop(0, 'rgba(41, 151, 255, 0.22)');
  glow2.addColorStop(1, 'rgba(41, 151, 255, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // Fine dot grid
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  for (let gx = 40; gx < width; gx += 40) {
    for (let gy = 40; gy < height; gy += 40) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Main liquid-glass card frame
  const cardX = 56;
  const cardY = 56;
  const cardW = width - 112;
  const cardH = height - 112;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Brand mark (layered squares) + wordmark
  const brandX = cardX + 52;
  const brandY = cardY + 50;
  drawRoundedRect(ctx, brandX, brandY, 44, 44, 12);
  const logoGrad = ctx.createLinearGradient(brandX, brandY, brandX + 44, brandY + 44);
  logoGrad.addColorStop(0, '#0A84FF');
  logoGrad.addColorStop(1, '#0056B3');
  ctx.fillStyle = logoGrad;
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  // Top diamond layer
  ctx.beginPath();
  ctx.moveTo(brandX + 22, brandY + 11);
  ctx.lineTo(brandX + 34, brandY + 17.5);
  ctx.lineTo(brandX + 22, brandY + 24);
  ctx.lineTo(brandX + 10, brandY + 17.5);
  ctx.closePath();
  ctx.stroke();
  // Bottom layer chevron
  ctx.beginPath();
  ctx.moveTo(brandX + 10, brandY + 25.5);
  ctx.lineTo(brandX + 22, brandY + 32);
  ctx.lineTo(brandX + 34, brandY + 25.5);
  ctx.stroke();

  ctx.fillStyle = '#F5F5F7';
  ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('ModelDeck', brandX + 58, brandY + 31);

  if (options.eyebrow) {
    ctx.fillStyle = 'rgba(41, 151, 255, 0.95)';
    ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const eyebrowText = options.eyebrow.toUpperCase();
    const ew = ctx.measureText(eyebrowText).width;
    ctx.fillText(eyebrowText, cardX + cardW - 52 - ew, brandY + 28);
  }

  // Primary title
  const maxContentW = cardW - 104;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 54px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const safeTitle = truncateText(ctx, options.title, maxContentW);
  ctx.fillText(safeTitle, brandX, cardY + 204);

  // Subtitle
  ctx.fillStyle = '#A1A1A6';
  ctx.font = '400 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const safeSubtitle = truncateText(ctx, options.subtitle, maxContentW);
  ctx.fillText(safeSubtitle, brandX, cardY + 254);

  // Stat row
  const stats = options.stats.slice(0, 4);
  if (stats.length > 0) {
    const gap = 20;
    const statW = (maxContentW - gap * (stats.length - 1)) / stats.length;
    const statY = cardY + 310;
    const statH = 114;

    stats.forEach((stat, idx) => {
      const sx = brandX + idx * (statW + gap);
      drawRoundedRect(ctx, sx, statY, statW, statH, 20);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#8E8E93';
      ctx.font = '500 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, stat.label.toUpperCase(), statW - 36), sx + 22, statY + 38);

      ctx.fillStyle = '#F5F5F7';
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(truncateText(ctx, stat.value, statW - 36), sx + 22, statY + 84);
    });
  }

  // Bottom hairline + share URL footer
  const footLineY = cardY + cardH - 66;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(brandX, footLineY);
  ctx.lineTo(cardX + cardW - 52, footLineY);
  ctx.stroke();

  let displayUrl = options.shareUrl;
  try {
    const parsed = new URL(options.shareUrl);
    displayUrl = `${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    // keep raw string
  }

  ctx.fillStyle = '#8E8E93';
  ctx.font = '500 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(truncateText(ctx, displayUrl, maxContentW - 220), brandX, footLineY + 40);

  ctx.fillStyle = '#2997FF';
  ctx.font = '600 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const cta = 'Inspect & Benchmark Free →';
  const cw = ctx.measureText(cta).width;
  ctx.fillText(cta, cardX + cardW - 52 - cw, footLineY + 40);

  return canvas.toDataURL('image/png');
}

export function downloadShareCardPng(dataUrl: string, filename: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase() || 'modeldeck-card.png';
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = safeName.endsWith('.png') ? safeName : `${safeName}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function copyShareCardImage(dataUrl: string): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
