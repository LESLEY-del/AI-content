import {
  mkdtemp,
  writeFile,
  readFile,
  rm
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

const glyphs = {
  A: [14,17,17,31,17,17,17],
  B: [30,17,17,30,17,17,30],
  C: [14,17,16,16,16,17,14],
  D: [30,17,17,17,17,17,30],
  E: [31,16,16,30,16,16,31],
  F: [31,16,16,30,16,16,16],
  G: [14,17,16,23,17,17,14],
  H: [17,17,17,31,17,17,17],
  I: [31,4,4,4,4,4,31],
  J: [7,2,2,2,18,18,12],
  K: [17,18,20,24,20,18,17],
  L: [16,16,16,16,16,16,31],
  M: [17,27,21,21,17,17,17],
  N: [17,25,21,19,17,17,17],
  O: [14,17,17,17,17,17,14],
  P: [30,17,17,30,16,16,16],
  Q: [14,17,17,17,21,18,13],
  R: [30,17,17,30,20,18,17],
  S: [15,16,16,14,1,1,30],
  T: [31,4,4,4,4,4,4],
  U: [17,17,17,17,17,17,14],
  V: [17,17,17,17,17,10,4],
  W: [17,17,17,21,21,21,10],
  X: [17,17,10,4,10,17,17],
  Y: [17,17,10,4,4,4,4],
  Z: [31,1,2,4,8,16,31],

  '0': [14,17,19,21,25,17,14],
  '1': [4,12,4,4,4,4,14],
  '2': [14,17,1,2,4,8,31],
  '3': [30,1,1,14,1,1,30],
  '4': [2,6,10,18,31,2,2],
  '5': [31,16,16,30,1,1,30],
  '6': [14,16,16,30,17,17,14],
  '7': [31,1,2,4,8,8,8],
  '8': [14,17,17,14,17,17,14],
  '9': [14,17,17,15,1,1,14],

  '(': [2,4,8,8,8,4,2],
  ')': [8,4,2,2,2,4,8],
  '.': [0,0,0,0,0,12,12],
  ',': [0,0,0,0,0,4,8],
  '!': [4,4,4,4,4,0,4],
  '?': [14,17,1,2,4,0,4],
  "'": [4,4,8,0,0,0,0],
  ':': [0,4,4,0,4,4,0],
  '-': [0,0,0,31,0,0,0],
  ' ': [0,0,0,0,0,0,0]
};

export function outputSize(ratio) {
  const sizes = {
    '16:9': [768,432],
    '9:16': [432,768],
    '1:1': [512,512],
    original: [704,512]
  };

  return Object.hasOwn(sizes, ratio)
    ? sizes[ratio]
    : sizes.original;
}

function watermark(satire, subtitle, w, h) {
  const pixels = Buffer.alloc(w * h * 3);

  for (let i = 0; i < pixels.length; i += 3) {
    pixels[i + 1] = 255;
  }

  function rect(x, y, width, height, rgb) {
    for (let yy = y; yy < y + height; yy++) {
      for (let xx = x; xx < x + width; xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) {
          continue;
        }

        const i = (yy * w + xx) * 3;

        pixels[i] = rgb[0];
        pixels[i + 1] = rgb[1];
        pixels[i + 2] = rgb[2];
      }
    }
  }

  function label(text, x, y, scale, color) {
    rect(
      x - 5,
      y - 5,
      text.length * 6 * scale + 10,
      7 * scale + 10,
      [12,12,12]
    );

    for (let i = 0; i < text.length; i++) {
      const glyph = glyphs[text[i]] || glyphs[' '];

      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (glyph[row] & (1 << (4 - col))) {
            rect(
              x + i * 6 * scale + col * scale,
              y + row * scale,
              scale,
              scale,
              color
            );
          }
        }
      }
    }
  }

  const brand = 'YOUNG TEE (TRISH)';
  const brandScale = w < 500 ? 2 : 3;

  label(
    brand,
    w - brand.length * 6 * brandScale - 14,
    14,
    brandScale,
    [255,215,0]
  );

  if (satire) {
    label(
      'FICTIONAL POLITICAL SATIRE',
      14,
      h - 28,
      2,
      [255,255,255]
    );
  }

  if (subtitle) {
    const clean = subtitle
      .toUpperCase()
      .replace(/[‘’]/g, "'")
      .replace(/[^A-Z0-9 .,!?'():-]/g, ' ');

    const maxChars = Math.floor((w - 32) / 12);

    const lines = [];
    let line = '';

    for (
      const word of clean.match(
        new RegExp('\\S{1,' + maxChars + '}', 'g')
      ) || []
    ) {
      if (
        line &&
        line.length + word.length + 1 > maxChars
      ) {
        lines.push(line);
        line = '';
      }

      line += (line ? ' ' : '') + word;
    }

    if (line) lines.push(line);

    const start = h - 48 - lines.length * 24;

    lines.forEach((l, i) => {
      label(
        l,
        Math.round((w - l.length * 12) / 2),
        start + i * 24,
        2,
        [255,255,255]
      );
    });
  }

  return Buffer.concat([
    Buffer.from('P6\n' + w + ' ' + h + '\n255\n'),
    pixels
  ]);
}

function soundEffect(kind) {
  const rate = 44100;
  const n = rate * 2;

  const b = Buffer.alloc(44 + n * 2);

  b.write('RIFF', 0);
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);

  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;

    if (kind === 'bang') {
      v = (
        Math.sin(2 * Math.PI * 65 * t) * 0.7 +
        (Math.random() * 2 - 1) * 0.3
      ) * Math.exp(-t * 17);
    }

    if (kind === 'pen') {
      v = (
        Math.sin(2 * Math.PI * 1600 * t) * 0.4 +
        Math.sin(2 * Math.PI * 2900 * t) * 0.25
      ) * Math.exp(-t * 33);
    }

    if (kind === 'laugh') {
      const a = t % 0.29;

      v = (
        Math.sin(
          2 * Math.PI *
          (180 + 40 * Math.sin(t * 9)) * t
        ) +
        0.4 * Math.sin(2 * Math.PI * 520 * t)
      ) *
      Math.sin(Math.PI * Math.min(1, a / 0.24)) *
      Math.exp(-t * 1.5) *
      0.35;
    }

    b.writeInt16LE(
      Math.round(
        Math.max(-1, Math.min(1, v)) * 32767
      ),
      44 + i * 2
    );
  }

  return b;
}

async function ffmpegBin() {
  return process.env.FFMPEG_PATH ||
    (await import('ffmpeg-static')).default;
}

async function hasAudio(input, startAt = 0) {
  const bin = await ffmpegBin();

  try {
    await run(
      bin,
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-ss', String(startAt),
        '-i', input,
        '-map', '0:a:0',
        '-t', '0.1',
        '-f', 'null',
        '-'
      ],
      {
        timeout: 10000,
        maxBuffer: 1024 * 1024
      }
    );

    return true;
  } catch {
    return false;
  }
}

async function ffmpeg(args) {
  const bin = await ffmpegBin();

  if (!bin) {
    throw fail(503, 'Movie renderer not installed.');
  }

  try {
    await run(
      bin,
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-y',
        '-threads', '2',
        '-filter_threads', '1',
        '-filter_complex_threads', '1',
        ...args
      ],
      {
        timeout: 75000,
        maxBuffer: 1024 * 1024
      }
    );
  } catch (e) {
    console.error(
      'Movie render failed',
      e.stderr || e.message
    );

    throw fail(
      502,
      'Movie rendering failed or timed out. Try fewer scenes.'
    );
  }
}

// V6: Extract a reference image from existing media.
export async function referenceFrame(data, mime, at = 3) {
  const dir = await mkdtemp(
    join(tmpdir(), 'trish-ref-')
  );

  try {
    const input = join(
      dir,
      mime.startsWith('image/')
        ? 'source.img'
        : 'source.mp4'
    );

    const output = join(dir, 'frame.jpg');

    await writeFile(input, data);

    await ffmpeg([
      ...(
        mime.startsWith('video/')
          ? ['-ss', String(at)]
          : []
      ),

      '-i', input,
      '-frames:v', '1',

      '-vf',
      'scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2',

      '-q:v', '3',
      output
    ]);

    const image = await readFile(output).catch(() => {
      throw fail(
        400,
        'No frame at that time. Choose an earlier timestamp.'
      );
    });

    if (image.length > 1000000) {
      throw fail(413, 'Extracted reference is too large.');
    }

    return image;

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

export async function renderMovie(
  scenes,
  {
    music = false,
    satire = false,
    aspectRatio = 'original'
  } = {}
) {
  const [w, h] = outputSize(aspectRatio);

  const dir = await mkdtemp(
    join(tmpdir(), 'trish-')
  );

  try {
    const files = [];

    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];

      const input = join(
        dir,
        'source' + i +
        (s.mime.startsWith('image/') ? '.jpg' : '.mp4')
      );

      const audio = join(dir, 'voice' + i + '.mp3');
      const out = join(dir, 'scene' + i + '.mp4');
      const mark = join(dir, 'watermark' + i + '.ppm');

      await writeFile(
        mark,
        watermark(satire, s.subtitle, w, h)
      );

      await writeFile(input, s.data);

      if (s.audio) {
        await writeFile(audio, s.audio);
      }

      const sourceAudio =
        !s.audio &&
        s.mime.startsWith('video/') &&
        await hasAudio(input, s.startAt || 0);

      const duration = s.seconds;

      const args = s.mime.startsWith('image/')
        ? [
            '-loop', '1',
            '-framerate', '24',
            '-i', input
          ]
        : [
            ...(
              s.startAt
                ? ['-ss', String(s.startAt)]
                : []
            ),

            ...(
              s.motion === 'loop'
                ? ['-stream_loop', '-1']
                : []
            ),

            '-i', input
          ];

      if (s.audio) {
        args.push('-i', audio);
      } else {
        args.push(
          '-f', 'lavfi',
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=44100'
        );
      }

      if (music) {
        args.push(
          '-f', 'lavfi',
          '-i',
          'sine=frequency=220:sample_rate=44100'
        );
      }

      const base =
        'scale=' + w + ':' + h +
        ':force_original_aspect_ratio=decrease' +
        ':force_divisible_by=2' +

        ',pad=' + w + ':' + h +
        ':(ow-iw)/2:(oh-ih)/2' +

        ',setsar=1,fps=24' +

        (
          s.mime.startsWith('video/') &&
          s.motion !== 'loop'
            ? ',tpad=stop_mode=clone:stop_duration=' + duration
            : ''
        );

      let effectIndex;

      if (['bang', 'pen', 'laugh'].includes(s.effect)) {
        const effectFile = join(
          dir,
          'effect' + i + '.wav'
        );

        await writeFile(
          effectFile,
          soundEffect(s.effect)
        );

        effectIndex = music ? 3 : 2;

        args.push('-i', effectFile);
      }

      args.push('-i', mark);

      const index =
        (music ? 3 : 2) +
        (effectIndex === undefined ? 0 : 1);

      let graph =
        '[0:v]' + base + '[base];' +

        '[' + index + ':v]' +
        'format=rgba,colorkey=0x00ff00:0.15:0.0[logo];' +

        '[base][logo]overlay=0:0[v];' +

        '[' + (sourceAudio ? '0' : '1') + ':a]' +
        'aresample=44100,' +
        'aformat=channel_layouts=stereo,apad[a]' +

        (
          music
            ? ';[2:a]volume=0.035,afade=t=in:d=0.4[m];' +
              '[a][m]amix=inputs=2:duration=first:normalize=0[mix]'
            : ''
        );

      let outputAudio = music ? '[mix]' : '[a]';

      if (effectIndex !== undefined) {
        graph +=
          ';[' + effectIndex + ':a]' +
          'aresample=44100,' +
          'aformat=channel_layouts=stereo,' +
          'volume=0.45,' +

          'adelay=' +
          (s.effect === 'bang' ? 100 : 1800) +
          ':all=1[fx];' +

          outputAudio +
          '[fx]amix=inputs=2:duration=first:normalize=0,' +
          'alimiter=limit=0.95[final]';

        outputAudio = '[final]';
      }

      await ffmpeg([
        ...args,

        '-filter_complex', graph,

        '-map', '[v]',
        '-map', outputAudio,

        '-t', String(duration),

        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '26',
        '-pix_fmt', 'yuv420p',

        '-c:a', 'aac',
        '-b:a', '96k',

        '-movflags', '+faststart',

        out
      ]);

      files.push(out);
    }

    const manifest = join(dir, 'list.txt');

    await writeFile(
      manifest,
      files.map(f => "file '" + f + "'").join('\n')
    );

    const out = join(dir, 'movie.mp4');

    await ffmpeg([
      '-f', 'concat',
      '-safe', '0',
      '-i', manifest,
      '-c', 'copy',
      '-movflags', '+faststart',
      out
    ]);

    const result = await readFile(out);

    if (result.length > 25000000) {
      throw fail(
        413,
        'Movie exceeds 25 MB. Use shorter scenes.'
      );
    }

    return result;

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}
