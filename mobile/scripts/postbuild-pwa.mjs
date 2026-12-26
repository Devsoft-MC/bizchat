import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDirectory = path.join(projectRoot, 'public');
const outputDirectory = path.join(projectRoot, 'dist');
const indexPath = path.join(outputDirectory, 'index.html');

await mkdir(outputDirectory, { recursive: true });
await Promise.all([
  'manifest.webmanifest',
  'service-worker.js',
  'apple-touch-icon.png',
  'pwa-icon-192.png',
  'pwa-icon-512.png'
].map((fileName) => copyFile(path.join(publicDirectory, fileName), path.join(outputDirectory, fileName))));

const pwaMetadata = `
    <meta name="description" content="Company messaging, meetings, and calls in one workspace." />
    <meta name="theme-color" content="#FDF6E8" />
    <meta name="application-name" content="Nexochat" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Nexochat" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="format-detection" content="telephone=no" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />`;

let html = await readFile(indexPath, 'utf8');
if (!html.includes('rel="manifest"')) {
  html = html.replace('    <title>Nexochat</title>', `    <title>Nexochat</title>${pwaMetadata}`);
}
await writeFile(indexPath, html);
