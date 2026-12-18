#!/usr/bin/env node
/**
 * Contrast check for the palette layer in lib/client.js.
 *
 * Reads every palette preset (Dendro plus Sumeru, Dream and Gold) and the
 * palette-driven CSS variables for the selection highlight and translucent
 * chat panes straight from the Client half. Checks them against the host text
 * colours and a white wallpaper using the WCAG 2.x relative-luminance formula.
 *
 * Run: node test/contrast.mjs
 */
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

/** Host values the layer sits beside (ui-theme's design-platform palette). */
const HOST = {
  light: {
    labelPrimary: '#0f1115',
    labelSecondary: '#61666b',
    labelPrimaryForeground: '#ffffff'
  },
  dark: {
    labelPrimary: '#f5f7fa',
    labelSecondary: '#cfd3d6',
    labelPrimaryForeground: '#0f1115'
  }
};

function channel(value) {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const normalized = hex.replace('#', '');
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => char + char)
          .join('')
      : normalized;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(`not a hex colour: ${hex}`);
  const r = channel(Number.parseInt(full.slice(0, 2), 16));
  const g = channel(Number.parseInt(full.slice(2, 4), 16));
  const b = channel(Number.parseInt(full.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground, background) {
  const a = luminance(foreground);
  const b = luminance(background);
  const [light, dark] = a > b ? [a, b] : [b, a];
  return (light + 0.05) / (dark + 0.05);
}

function tokenPairs(block) {
  const result = {};
  const tokenPattern = /'(--dsw-[a-z0-9-]+)':\s*\{\s*light:\s*'([^']+)',\s*dark:\s*'([^']+)'\s*\}/g;
  for (let match = tokenPattern.exec(block); match !== null; match = tokenPattern.exec(block)) {
    result[match[1]] = { light: match[2], dark: match[3] };
  }
  return result;
}

// Base tokens and each preset's complete token layer.
const baseStart = source.indexOf('    const TOKENS = {');
const baseEnd = source.indexOf('\n    };', baseStart);
const baseTokens = tokenPairs(source.slice(baseStart, baseEnd));
const presetsStart = source.indexOf('    const PALETTE_PRESETS = {');
const presetsEnd = source.indexOf('\n    };', presetsStart);
const presetsBlock = source.slice(presetsStart, presetsEnd);
const presets = { dendro: {} };
const presetPattern = /\n      (sumeru|dream|gold): \{([\s\S]*?)\n      \}/g;
for (let match = presetPattern.exec(presetsBlock); match !== null; match = presetPattern.exec(presetsBlock)) {
  presets[match[1]] = tokenPairs(match[2]);
}
const PALETTES = ['dendro', 'sumeru', 'dream', 'gold'];
for (const id of PALETTES) {
  if (presets[id] === undefined) throw new Error(`missing palette preset: ${id}`);
}
const REQUIRED = [
  '--dsw-alias-brand-primary',
  '--dsw-alias-button-primary-hover',
  '--dsw-alias-button-primary-dimmed',
  '--dsw-alias-state-success-primary',
  '--dsw-alias-bg-base',
  '--dsw-specific-sidebar-fill'
];
const SURFACE_TOKENS = [
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2'
];

function pair(tokens, token, mode) {
  const value = tokens[token]?.[mode];
  if (!value) throw new Error(`missing token ${token} (${mode}) in lib/client.js`);
  return value;
}

// Palette-driven CSS variables (selection, translucent panes).
function cssVariables(block) {
  const result = {};
  const pattern = /(--dsh-nahida-[a-z0-9-]+):([^;]+);/g;
  for (let match = pattern.exec(block); match !== null; match = pattern.exec(block)) {
    result[match[1]] = match[2].trim();
  }
  return result;
}
function cssBlockAfter(marker) {
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`missing CSS block: ${marker}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  return cssVariables(source.slice(open + 1, close));
}
const baseStyleVars = cssBlockAfter(':root{');
const styleVars = { dendro: baseStyleVars };
for (const id of ['sumeru', 'dream', 'gold']) {
  styleVars[id] = { ...baseStyleVars, ...cssBlockAfter(`:root[data-dsh-nahida-palette='${id}']`) };
}

function rgba(value) {
  const match = /^rgba?\(\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)(?:\s*,\s*([0-9.]+))?\s*\)$/.exec(value);
  if (match === null) throw new Error(`not an rgb(a) colour: ${value}`);
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: match[4] === undefined ? 1 : Number(match[4]) };
}
function hexOverWhite(value) {
  const color = rgba(value);
  const hex = [color.r, color.g, color.b]
    .map((part) => Math.round(part * color.a + 255 * (1 - color.a)))
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('');
  return `#${hex}`;
}

const cases = [];
for (const id of PALETTES) {
  const tokens = { ...baseTokens, ...presets[id] };
  for (const token of REQUIRED) {
    for (const mode of ['light', 'dark']) {
      if (!tokens[token]?.[mode]) throw new Error(`palette ${id} is missing ${token} (${mode})`);
    }
  }
  if (id !== 'dendro') {
    for (const token of SURFACE_TOKENS) {
      for (const mode of ['light', 'dark']) {
        if (!tokens[token]?.[mode]) throw new Error(`palette ${id} is missing ${token} (${mode})`);
      }
    }
  }
  const lightBase = pair(tokens, '--dsw-alias-bg-base', 'light');
  const darkBase = pair(tokens, '--dsw-alias-bg-base', 'dark');
  const lightSidebar = pair(tokens, '--dsw-specific-sidebar-fill', 'light');
  const darkSidebar = pair(tokens, '--dsw-specific-sidebar-fill', 'dark');
  cases.push([`${id}: primary button light`, pair(tokens, '--dsw-alias-brand-primary', 'light'), HOST.light.labelPrimaryForeground]);
  cases.push([`${id}: primary button dark`, pair(tokens, '--dsw-alias-brand-primary', 'dark'), HOST.dark.labelPrimaryForeground]);
  cases.push([`${id}: canvas text light`, HOST.light.labelPrimary, lightBase]);
  cases.push([`${id}: canvas text dark`, HOST.dark.labelPrimary, darkBase]);
  cases.push([`${id}: secondary text light`, HOST.light.labelSecondary, lightBase]);
  cases.push([`${id}: secondary text dark`, HOST.dark.labelSecondary, darkBase]);
  cases.push([`${id}: sidebar text light`, HOST.light.labelPrimary, lightSidebar]);
  cases.push([`${id}: sidebar text dark`, HOST.dark.labelPrimary, darkSidebar]);
  for (const token of ['--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay']) {
    if (!tokens[token]) continue;
    const label = token.replace('--dsw-alias-bg-', '');
    cases.push([`${id}: ${label} text light`, HOST.light.labelPrimary, pair(tokens, token, 'light')]);
    cases.push([`${id}: ${label} text dark`, HOST.dark.labelPrimary, pair(tokens, token, 'dark')]);
  }

  const vars = styleVars[id];
  const selectionBg = vars['--dsh-nahida-selection-bg'];
  const selectionFg = vars['--dsh-nahida-selection-fg'];
  if (!selectionBg || !selectionFg) throw new Error(`palette ${id} is missing selection CSS variables`);
  cases.push([`${id}: selection highlight`, selectionFg, selectionBg]);

  const paneBackdrop = hexOverWhite(vars['--dsh-nahida-pane-fill']);
  for (const key of ['pane-ink', 'pane-ink-2']) {
    const ink = vars[`--dsh-nahida-${key}`];
    if (!ink) throw new Error(`palette ${id} is missing --dsh-nahida-${key}`);
    cases.push([`${id}: ${key} over pane`, ink, paneBackdrop]);
  }
}

const MINIMUM = 4.5; // WCAG AA for normal text
let failed = 0;
for (const [name, foreground, background] of cases) {
  const ratio = contrast(foreground, background);
  const ok = ratio >= MINIMUM;
  if (!ok) failed += 1;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(38)} ${ratio.toFixed(2)}:1  (${foreground} on ${background})`);
}

console.log('');
if (failed > 0) {
  console.error(`FAILED — ${failed} contrast case(s) below ${MINIMUM}:1`);
  process.exitCode = 1;
} else {
  console.log(`PASS — all ${cases.length} contrast cases are >= ${MINIMUM}:1.`);
}
