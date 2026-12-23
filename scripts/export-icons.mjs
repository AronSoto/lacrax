// Writes the app icons and wordmarks from assets/: node scripts/export-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openEdge } from './lib/browser.mjs';

const path = (file) => fileURLToPath(new URL(`../${file}`, import.meta.url));
const svg = (file) => readFileSync(path(`assets/${file}`), 'utf8');
const save = (file, data) => writeFileSync(path(file), data);

const edge = await openEdge(9445);
const transparent = { color: { r: 0, g: 0, b: 0, a: 0 } };
await edge.send('Emulation.setDefaultBackgroundColorOverride', transparent);

async function draw(html, width, height) {
  const size = { width, height, deviceScaleFactor: 1 };
  await edge.send('Emulation.setDeviceMetricsOverride', { ...size, mobile: false });
  const reset = `*{margin:0}body{width:${width}px;height:${height}px;overflow:hidden}svg{display:block}`;
  const page = `<style>${reset}</style>${html}`;
  await edge.run(`document.documentElement.innerHTML = ${JSON.stringify(page)};
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 60)));`);
  return edge.screenshot({ clip: { x: 0, y: 0, width, height, scale: 1 } });
}
const icon = (px) => {
  const sized = svg('icon.svg').replace('<svg ', `<svg width="${px}" height="${px}" `);
  return draw(sized, px, px);
};

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const images = [];
for (const px of sizes) images.push(await icon(px));
save('src-tauri/icons/32x32.png', images[sizes.indexOf(32)]);
save('src-tauri/icons/128x128.png', images[sizes.indexOf(128)]);
save('src-tauri/icons/128x128@2x.png', images[sizes.indexOf(256)]);
save('src-tauri/icons/icon.png', await icon(512));

// An .ico file: a header, one 16 byte entry per image, then the images
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (const [i, px] of sizes.entries()) {
  const entry = 6 + 16 * i;
  header[entry] = header[entry + 1] = px % 256;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(images[i].length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += images[i].length;
}
save('src-tauri/icons/icon.ico', Buffer.concat([header, ...images]));

const FONT = 'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2';
const font = readFileSync(path(FONT)).toString('base64');
// The mark is as tall as the L and stands on the same line
const wordmark = (logo, color) => {
  const css = `@font-face{font-family:G;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
    div{display:flex;align-items:baseline;gap:52px;padding:18px 20px;
    font:680 218px/156px G;letter-spacing:-.02em;color:${color}}`;
  const mark = svg(logo)
    .replace('viewBox="0 0 120 120"', 'viewBox="11 11 98 98"')
    .replace('<svg ', '<svg width="155" height="155" style="flex:none" ');
  return draw(`<style>${css}</style><div>${mark}Lacrax</div>`, 954, 192);
};
save('assets/wordmark-on-light.png', await wordmark('logo-on-light.svg', '#1a1c22'));
save('assets/wordmark-on-dark.png', await wordmark('logo.svg', '#f5f5f3'));

// What GitHub shows when the link is shared. It is uploaded by hand, in the settings of the repo
const card = `<style>@font-face{font-family:G;font-weight:100 900;src:url(data:font/woff2;base64,${font})}
  div{display:flex;align-items:center;justify-content:space-between;height:640px;padding:0 104px;
  background:#151619;color:#f5f5f3;font-family:G}
  b{display:block;font:680 150px/1 G;letter-spacing:-.018em;margin-left:-8px}
  p{margin-top:34px;font:400 38px/1.35 G;color:#a6a9b0}</style>
  <div><section><b>Lacrax</b><p>The agent does the work.<br>You place the last piece.</p></section>
  ${svg('logo.svg').replace('viewBox="0 0 120 120"', 'viewBox="11 11 98 98"').replace('<svg ', '<svg width="340" height="340" ')}</div>`;
save('assets/social-preview.png', await draw(card, 1280, 640));
await edge.close();
console.log('icons written');
