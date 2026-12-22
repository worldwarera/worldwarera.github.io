// src/ 를 합쳐 어디서든 열리는 index.html 하나로 만든다.
import { build } from 'esbuild'; import { readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2022', charset: 'utf8', loader: { '.wav': 'binary', '.mp3': 'binary' } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync('src/shell.html', 'utf8').replace('__FONT__', () => readFileSync('src/title-font.css', 'utf8') + readFileSync('src/text-font.css', 'utf8')).replace('__SCRIPT__', () => js);
writeFileSync('index.html', html); console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
