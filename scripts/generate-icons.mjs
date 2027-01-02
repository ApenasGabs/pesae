import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT_DIR = process.cwd();
const FAVICON_SVG_PATH = path.join(ROOT_DIR, 'public/favicon.svg');
const BRAND_BG_HEX = '#0F172A';

const readFaviconSvgInner = () => {
  const raw = fs.readFileSync(FAVICON_SVG_PATH, 'utf8');
  const match = /<svg\b[^>]*>([\s\S]*?)<\/svg>/i.exec(raw);
  if (!match) {
    throw new Error(`Invalid SVG structure in ${FAVICON_SVG_PATH}`);
  }
  return match[1].trim();
};

/**
 * Builds a deterministic wrapper SVG centered on a target canvas using public/favicon.svg.
 */
export const buildIconSvg = ({
  width,
  height,
  innerSvg,
  iconScale = 1,
  background = 'none',
  clipMode = 'none'
}) => {
  const baseSize = Math.min(width, height) * iconScale;
  const scale = baseSize / 512;
  const offsetX = (width - 512 * scale) / 2;
  const offsetY = (height - 512 * scale) / 2;

  let clipDefs = '';
  let clipAttr = '';
  if (clipMode === 'rounded') {
    const radius = Math.round(Math.min(width, height) * 0.22);
    clipDefs = `<clipPath id="pesaeIconClip"><rect x="0" y="0" width="${width}" height="${height}" rx="${radius}" ry="${radius}"/></clipPath>`;
    clipAttr = ' clip-path="url(#pesaeIconClip)"';
  } else if (clipMode === 'circle') {
    const r = Math.min(width, height) / 2;
    clipDefs = `<clipPath id="pesaeIconClip"><circle cx="${width / 2}" cy="${height / 2}" r="${r}"/></clipPath>`;
    clipAttr = ' clip-path="url(#pesaeIconClip)"';
  }

  const bgRect =
    background && background !== 'none'
      ? `<rect x="0" y="0" width="${width}" height="${height}" fill="${background}"/>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
  ${clipDefs ? `<defs>${clipDefs}</defs>` : ''}
  <g${clipAttr}>
    ${bgRect}
    <g transform="translate(${offsetX.toFixed(3)}, ${offsetY.toFixed(3)}) scale(${scale.toFixed(6)})">
      ${innerSvg}
    </g>
  </g>
</svg>`;
};

const renderWithBrowserless = async ({ svg, width, height, omitBackground }) => {
  const baseUrl = (process.env.BROWSERLESS_URL || '').trim().replace(/\/$/, '');
  if (!baseUrl) return null;

  const token = (process.env.BROWSERLESS_TOKEN || '').trim();
  const endpoint = token
    ? `${baseUrl}/screenshot?token=${encodeURIComponent(token)}`
    : `${baseUrl}/screenshot`;

  const html = `<!doctype html><html><body style="margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent;">${svg}</body></html>`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      html,
      options: {
        type: 'png',
        omitBackground
      },
      viewport: {
        width,
        height,
        deviceScaleFactor: 1
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Browserless screenshot failed (${response.status}): ${errorText}`);
  }

  return Buffer.from(await response.arrayBuffer());
};

const renderWithSharp = async ({ svg, width, height }) => {
  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default;
    return await sharp(Buffer.from(svg, 'utf8')).resize(width, height).png().toBuffer();
  } catch {
    return null;
  }
};

const renderWithResvg = async ({ svg, width }) => {
  try {
    const { Resvg } = await import('@resvg/resvg-js');
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width }
    });
    return Buffer.from(resvg.render().asPng());
  } catch {
    return null;
  }
};

const renderWithCliTool = ({ svg, width, height }) => {
  const tmpDir = fs.mkdtempSync(path.join(ROOT_DIR, '.tmp-icon-render-'));
  const svgFile = path.join(tmpDir, 'icon.svg');
  const pngFile = path.join(tmpDir, 'icon.png');
  fs.writeFileSync(svgFile, svg, 'utf8');

  try {
    const tools = [
      ['rsvg-convert', ['-w', String(width), '-h', String(height), '-o', pngFile, svgFile]],
      ['inkscape', [svgFile, '--export-type=png', `--export-width=${width}`, `--export-height=${height}`, `--export-filename=${pngFile}`]],
      ['magick', ['-background', 'none', svgFile, '-resize', `${width}x${height}`, pngFile]]
    ];

    for (const [cmd, args] of tools) {
      try {
        execFileSync(cmd, args, { stdio: 'ignore' });
        if (fs.existsSync(pngFile)) {
          return fs.readFileSync(pngFile);
        }
      } catch {
        // Try next available CLI renderer
      }
    }
    return null;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
};

const renderSvgToPng = async ({ svg, width, height, omitBackground = false }) => {
  const fromBrowserless = await renderWithBrowserless({ svg, width, height, omitBackground });
  if (fromBrowserless) return fromBrowserless;

  const fromSharp = await renderWithSharp({ svg, width, height });
  if (fromSharp) return fromSharp;

  const fromResvg = await renderWithResvg({ svg, width });
  if (fromResvg) return fromResvg;

  const fromCli = renderWithCliTool({ svg, width, height });
  if (fromCli) return fromCli;

  throw new Error(
    'No SVG-to-PNG renderer available. Set BROWSERLESS_URL (and optional BROWSERLESS_TOKEN), or install sharp / @resvg/resvg-js / rsvg-convert / inkscape.'
  );
};

/**
 * Packages multiple PNG images into a standard multi-resolution .ico file.
 */
export const createIcoFromPngs = (entries) => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  const imageBuffers = [];
  let offset = 6 + entries.length * 16;

  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // palette colors
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);

    dirEntries.push(entry);
    imageBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...imageBuffers]);
};

const writePng = async (relativePath, options) => {
  const svg = buildIconSvg(options);
  const png = await renderSvgToPng({
    svg,
    width: options.width,
    height: options.height,
    omitBackground: options.background === 'none' || options.clipMode !== 'none'
  });

  const outPath = path.join(ROOT_DIR, relativePath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
  return png;
};

const main = async () => {
  const innerSvg = readFaviconSvgInner();

  // 1. PWA & Web icons
  await writePng('public/pwa-192x192.png', {
    width: 192,
    height: 192,
    innerSvg,
    iconScale: 1,
    background: BRAND_BG_HEX
  });
  await writePng('public/pwa-512x512.png', {
    width: 512,
    height: 512,
    innerSvg,
    iconScale: 1,
    background: BRAND_BG_HEX
  });
  await writePng('public/pwa-maskable-512x512.png', {
    width: 512,
    height: 512,
    innerSvg,
    iconScale: 0.78, // Keeps scale body (~63.4%) safely inside the 66% maskable safe-zone
    background: BRAND_BG_HEX
  });
  await writePng('public/apple-touch-icon.png', {
    width: 180,
    height: 180,
    innerSvg,
    iconScale: 0.92,
    background: BRAND_BG_HEX
  });

  // Multi-size favicon.ico (16, 32, 48)
  const icoEntries = [];
  for (const size of [16, 32, 48]) {
    const svg = buildIconSvg({
      width: size,
      height: size,
      innerSvg,
      iconScale: 1,
      background: BRAND_BG_HEX,
      clipMode: 'rounded'
    });
    const png = await renderSvgToPng({ svg, width: size, height: size, omitBackground: true });
    icoEntries.push({ size, png });
  }
  fs.writeFileSync(path.join(ROOT_DIR, 'public/favicon.ico'), createIcoFromPngs(icoEntries));

  // 2. Android mipmaps (adaptive foreground + legacy launcher & round icons)
  const mipmaps = [
    { density: 'mdpi', launcher: 48, foreground: 108 },
    { density: 'hdpi', launcher: 72, foreground: 162 },
    { density: 'xhdpi', launcher: 96, foreground: 216 },
    { density: 'xxhdpi', launcher: 144, foreground: 324 },
    { density: 'xxxhdpi', launcher: 192, foreground: 432 }
  ];

  for (const { density, launcher, foreground } of mipmaps) {
    await writePng(`android/app/src/main/res/mipmap-${density}/ic_launcher.png`, {
      width: launcher,
      height: launcher,
      innerSvg,
      iconScale: 0.88,
      background: BRAND_BG_HEX,
      clipMode: 'rounded'
    });
    await writePng(`android/app/src/main/res/mipmap-${density}/ic_launcher_round.png`, {
      width: launcher,
      height: launcher,
      innerSvg,
      iconScale: 0.78,
      background: BRAND_BG_HEX,
      clipMode: 'circle'
    });
    await writePng(`android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`, {
      width: foreground,
      height: foreground,
      innerSvg,
      iconScale: 0.76, // 0.76 * 0.8125 = 61.75% inside 66% adaptive icon safe-zone
      background: 'none'
    });
  }

  // 3. Android adaptive icon background color (#0F172A)
  const bgColorXml = `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BRAND_BG_HEX}</color>\n</resources>\n`;
  fs.writeFileSync(
    path.join(ROOT_DIR, 'android/app/src/main/res/values/ic_launcher_background.xml'),
    bgColorXml,
    'utf8'
  );

  // 4. Android splash screens (all densities)
  const splashes = [
    ['android/app/src/main/res/drawable/splash.png', 480, 320],
    ['android/app/src/main/res/drawable-land-mdpi/splash.png', 480, 320],
    ['android/app/src/main/res/drawable-land-hdpi/splash.png', 800, 480],
    ['android/app/src/main/res/drawable-land-xhdpi/splash.png', 1280, 720],
    ['android/app/src/main/res/drawable-land-xxhdpi/splash.png', 1600, 960],
    ['android/app/src/main/res/drawable-land-xxxhdpi/splash.png', 1920, 1280],
    ['android/app/src/main/res/drawable-port-mdpi/splash.png', 320, 480],
    ['android/app/src/main/res/drawable-port-hdpi/splash.png', 480, 800],
    ['android/app/src/main/res/drawable-port-xhdpi/splash.png', 720, 1280],
    ['android/app/src/main/res/drawable-port-xxhdpi/splash.png', 960, 1600],
    ['android/app/src/main/res/drawable-port-xxxhdpi/splash.png', 1280, 1920]
  ];

  for (const [relPath, width, height] of splashes) {
    await writePng(relPath, {
      width,
      height,
      innerSvg,
      iconScale: 0.36,
      background: BRAND_BG_HEX
    });
  }

  console.log('Ícones PWA, favicon.ico e assets Android gerados com sucesso a partir de public/favicon.svg!');
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
