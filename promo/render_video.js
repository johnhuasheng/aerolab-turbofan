// ============================================================================
// AEROLAB CF-X1000 · Headless Chrome WebGL -> FFmpeg 1080p 60FPS Video Pipe
// Renders 2,400 deterministic frames at 1920x1080 and muxes with 48kHz audio!
// ============================================================================
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const outMp4 = path.join(rootDir, 'AEROLAB-CFX1000-宣传大片.mp4');
const wavPath = path.join(__dirname, 'promo_audio.wav');

const FFMPEG_BIN = 'C:\\Users\\HJK\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0-full_build\\bin\\ffmpeg.exe';
const CHROME_BIN = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

// Assemble self-contained renderer HTML in memory
const threeCode = fs.readFileSync(path.join(rootDir, 'three.min.js'), 'utf8');
const shdCode   = fs.readFileSync(path.join(rootDir, 'src_pro', 'shaders.js'), 'utf8');
const cadCode   = fs.readFileSync(path.join(rootDir, 'src_pro', 'cad.js'), 'utf8');
const asmCode   = fs.readFileSync(path.join(rootDir, 'src_pro', 'assembly.js'), 'utf8');
const dirCode   = fs.readFileSync(path.join(__dirname, 'promo_director.js'), 'utf8');

const htmlPage = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"><title>AEROLAB Promo Renderer</title>
<style>*{margin:0;padding:0}html,body{width:1920px;height:1080px;overflow:hidden;background:#000}</style>
</head><body>
<script>${threeCode}\n</script>
<script>${shdCode}\n</script>
<script>${cadCode}\n</script>
<script>${asmCode}\n</script>
<script>${dirCode}\n</script>
</body></html>`;

// Spawn FFmpeg H.264 1080p 60fps encoder reading MJPEG frames from stdin
const ffArgs = [
  '-y',
  '-f', 'image2pipe',
  '-vcodec', 'mjpeg',
  '-framerate', '60',
  '-i', '-',
  '-i', wavPath,
  '-map', '0:v:0',
  '-map', '1:a:0',
  '-c:v', 'libx264',
  '-preset', 'medium',
  '-crf', '18',
  '-pix_fmt', 'yuv420p',
  '-movflags', '+faststart',
  '-c:a', 'aac',
  '-b:a', '320k',
  '-shortest',
  outMp4
];

const ffmpeg = spawn(FFMPEG_BIN, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
let ffErr = '';
ffmpeg.stderr.on('data', d => { ffErr = (ffErr + d.toString()).slice(-2000); });

let chromeProc = null;
let startTime = Date.now();

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlPage);
    return;
  }
  if (req.method === 'POST' && req.url.startsWith('/batch')) {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      const fNum = Number(new URL(req.url, 'http://localhost').searchParams.get('f') || 0);
      let off = 0, lastOk = true;
      while (off + 4 <= buf.length) {
        const len = buf.readUInt32LE(off);
        off += 4;
        const jpg = buf.subarray(off, off + len);
        off += len;
        lastOk = ffmpeg.stdin.write(jpg);
      }
      if (fNum % 200 === 0 || fNum >= 2390) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        console.log(`Rendered frames ${fNum + 10} / 2400 (${(((fNum + 10) / 2400) * 100).toFixed(0)}%) in ${elapsed}s`);
      }
      if (lastOk) res.end('ok');
      else ffmpeg.stdin.once('drain', () => res.end('ok'));
    });
    return;
  }
  if (req.method === 'POST' && req.url === '/done') {
    res.end('done');
    console.log('All 2,400 frames received! Finalizing MP4 encode...');
    ffmpeg.stdin.end();
    return;
  }
  if (req.method === 'POST' && req.url.startsWith('/error')) {
    const msg = new URL(req.url, 'http://localhost').searchParams.get('msg');
    console.error('Browser Render Error:', msg);
    res.end('err');
    cleanup(1);
    return;
  }
  res.writeHead(404);
  res.end();
});

function cleanup(code) {
  try { if (chromeProc) chromeProc.kill(); } catch (_) {}
  try { server.close(); } catch (_) {}
  process.exit(code);
}

ffmpeg.on('close', code => {
  if (code !== 0) {
    console.error('FFmpeg exited with code', code, ffErr);
    cleanup(code || 1);
  } else {
    const st = fs.statSync(outMp4);
    console.log('SUCCESS! Output MP4:', outMp4, 'Size:', (st.size / 1048576).toFixed(2) + ' MB');
    cleanup(0);
  }
});

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}/`;
  console.log('Render pipe listening on', url);
  startTime = Date.now();
  const userDataDir = path.join(process.env.TEMP || __dirname, 'aerolab_chrome_render_' + Date.now());
  chromeProc = spawn(CHROME_BIN, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-vsync',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-angle=d3d11',
    '--window-size=1920,1080',
    '--no-first-run',
    '--no-default-browser-check',
    '--user-data-dir=' + userDataDir,
    url
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  chromeProc.stderr.on('data', d => {
    const s = d.toString();
    if (s.includes('ERROR:') && !s.includes('gpu_channel_manager')) console.log('[chrome]', s.trim());
  });
});
