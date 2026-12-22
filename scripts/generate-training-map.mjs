// Gera o mapa sintético da mesa de treino (#206): SVG desenhado aqui mesmo,
// sem imagens, fontes ou formas de terceiros. Rode com `node scripts/generate-training-map.mjs`.
import { statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const target = resolve(root, 'client/public/training/table-map.jpg');

const trees = [
  [80, 110, 58], [160, 70, 46], [120, 880, 64], [70, 700, 44], [230, 930, 52], [360, 860, 40],
  [1380, 100, 60], [1290, 190, 44], [1420, 760, 66], [1320, 880, 48], [1170, 930, 44],
  [1420, 380, 42], [1240, 60, 36], [40, 380, 38],
];

const rocks = [
  [970, 690, 42, 28], [1040, 740, 26, 18], [860, 820, 34, 22], [630, 790, 24, 16], [1150, 560, 30, 20],
];

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="1000" viewBox="0 0 1500 1000">
  <defs>
    <radialGradient id="clearing" cx="42%" cy="38%" r="72%">
      <stop offset="0" stop-color="#809a62"/>
      <stop offset="0.62" stop-color="#58744c"/>
      <stop offset="1" stop-color="#2b4535"/>
    </radialGradient>
    <linearGradient id="road" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#b29c72"/>
      <stop offset="0.5" stop-color="#c2ab7e"/>
      <stop offset="1" stop-color="#a58e66"/>
    </linearGradient>
    <radialGradient id="pond" cx="40%" cy="35%" r="75%">
      <stop offset="0" stop-color="#5b96ad"/>
      <stop offset="1" stop-color="#2d5a70"/>
    </radialGradient>
  </defs>
  <rect width="1500" height="1000" fill="#2b4535"/>
  <rect x="90" y="70" width="1320" height="860" rx="180" fill="url(#clearing)"/>
  <path d="M90 250 C360 190 610 300 860 250 C1080 205 1260 280 1410 230 L1410 350 C1240 390 1070 330 850 370 C600 415 350 310 90 370 Z" fill="url(#road)" opacity="0.94"/>
  <path d="M880 260 C960 390 920 560 1040 690 C1110 765 1200 780 1320 740 L1320 840 C1140 890 980 830 880 720 C740 565 790 365 760 280 Z" fill="url(#road)" opacity="0.78"/>
  <ellipse cx="1160" cy="820" rx="210" ry="105" fill="url(#pond)" stroke="#8a7c62" stroke-width="12"/>
  <ellipse cx="1120" cy="785" rx="95" ry="26" fill="#78b0c4" opacity="0.35"/>
  <g fill="#7a8078" stroke="#41463f" stroke-width="6">
    ${rocks.map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}"/>`).join('\n    ')}
  </g>
  <g stroke="#3b2c1e" stroke-width="10" stroke-linecap="round" opacity="0.75">
    <line x1="1020" y1="610" x2="1005" y2="655"/>
    <line x1="1070" y1="600" x2="1085" y2="650"/>
    <line x1="650" y1="150" x2="665" y2="190"/>
  </g>
  <g>
    ${trees.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#1f3526" stroke="#16271c" stroke-width="8"/><circle cx="${x - r * 0.25}" cy="${y - r * 0.25}" r="${r * 0.45}" fill="#3d6645" opacity="0.75"/>`).join('\n    ')}
  </g>
  <g fill="#d9cba8" opacity="0.45">
    <circle cx="320" cy="560" r="9"/><circle cx="560" cy="650" r="7"/><circle cx="720" cy="480" r="8"/>
    <circle cx="490" cy="180" r="6"/><circle cx="940" cy="430" r="8"/><circle cx="1210" cy="470" r="6"/>
  </g>
</svg>`;

const image = await sharp(Buffer.from(svg)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
writeFileSync(target, image);
console.log(`Wrote ${target} (${statSync(target).size} bytes).`);
