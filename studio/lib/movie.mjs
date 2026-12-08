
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

// BUILT-IN FONT - NO DOWNLOAD NEEDED

const glyphs = {
  A: [14,17,17,31,17,17,17],
  C: [14,17,16,16,16,17,14],
  E: [31,16,16,30,16,16,31],
  F: [31,16,16,30,16,16,16],
  G: [14,17,16,23,17,17,14],
  H: [17,17,17,31,17,17,17],
  I: [31,4,4,4,4,4,31],
  L: [16,16,16,16,16,16,31],
  N: [17,25,21,19,17,17,17],
  O: [14,17,17,17,17,17,14],
  P: [30,17,17,30,16,16,16],
  R: [30,17,17,30,20,18,17],
  S: [15,16,16,14,1,1,30],
  T: [31,4,4,4,4,4,4],
  U: [17,17,17,17,17,17,14],
  Y: [17,17,10,4,4,4,4],
  '(': [2,4,8,8,8,4,2],
  ')': [8,4,2,2,2,4,8],
  ' ': [0,0,0,0,0,0,0]
};

// CREATE PERMANENT WATERMARK

function watermark(satire) {
  const w = 704;
  const h = 512;

  const pixels = Buffer.alloc(w * h * 3);

  for (
    let i = 0;
    i < pixels.length;
    i += 3
  ) {
    pixels[i + 1] = 255;
  }

  function rect(x, y, width, height, rgb) {
    for (let yy = y; yy < y + height; yy++) {
      for (let xx = x; xx < x + width; xx++) {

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
      [12, 12, 12]
    );

    for (let i = 0; i < text.length; i++) {
      const glyph =
        glyphs[text[i]] || glyphs[' '];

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

  label(
    brand,
    w - brand.length * 18 - 14,
    14,
    3,
    [255, 215, 0]
  );

  if (satire) {
    label(
      'FICTIONAL POLITICAL SATIRE',
      14,
      h - 28,
      2,
      [255, 255, 255]
    );
  }

  return Buffer.concat([
    Buffer.from('P6\n704 512\n255\n'),
    pixels
  ]);
}

// FFMPEG VIDEO ENGINE

async function ffmpeg(args) {
  const bin =
    process.env.FFMPEG_PATH ||
    (await import('ffmpeg-static')).default;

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

  } catch (error) {
    console.error(
      'Movie render failed',
      error.stderr || error.message
    );

    throw fail(
      502,
      'Movie rendering failed or timed out. Try fewer scenes.'
    );
  }
}

// MOVIE RENDERING

export async function renderMovie(
  scenes,
  {
    music = false,
    satire = false
  } = {}
) {
  const dir = await mkdtemp(
    join(tmpdir(), 'trish-')
  );

  try {
    const files = [];

    const mark = join(
      dir,
      'watermark.ppm'
    );

    await writeFile(
      mark,
      watermark(satire)
    );

    for (let i = 0; i < scenes.length; i++) {

      const s = scenes[i];

      const isImage =
        s.mime.startsWith('image/');

      const input = join(
        dir,
        'source' + i +
        (isImage ? '.jpg' : '.mp4')
      );

      const audio = join(
        dir,
        'voice' + i + '.mp3'
      );

      const out = join(
        dir,
        'scene' + i + '.mp4'
      );

      await writeFile(input, s.data);

      if (s.audio) {
        await writeFile(audio, s.audio);
      }

      const args = isImage
        ? [
            '-loop', '1',
            '-framerate', '24',
            '-i', input
          ]
        : [
            '-stream_loop', '-1',
            '-i', input
          ];

      // AI VOICE

      if (s.audio) {
        args.push('-i', audio);

      } else {
        args.push(
          '-f', 'lavfi',
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=44100'
        );
      }

      // OPTIONAL BACKGROUND SOUND

      if (music) {
        args.push(
          '-f', 'lavfi',
          '-i',
          'sine=frequency=220:sample_rate=44100'
        );
      }

      const base =
        'scale=704:512:force_original_aspect_ratio=decrease,' +
        'pad=704:512:(ow-iw)/2:(oh-ih)/2,' +
        'setsar=1,fps=24';

      // ADD PERMANENT LOGO

      args.push('-i', mark);

      const index = music ? 3 : 2;

      const graph =
        '[0:v]' + base + '[base];' +
        '[' + index + ':v]' +
        'format=rgba,' +
        'colorkey=0x00ff00:0.15:0.0[logo];' +
        '[base][logo]overlay=0:0[v];' +
        '[1:a]aresample=44100,' +
        'aformat=channel_layouts=stereo,apad[a]' +
        (
          music
            ? ';[2:a]volume=0.035,afade=t=in:d=0.4[m];' +
              '[a][m]amix=inputs=2:duration=first:normalize=0[mix]'
            : ''
        );

      // RENDER SCENE

      await ffmpeg([
        ...args,

        '-filter_complex', graph,

        '-map', '[v]',

        '-map', music ? '[mix]' : '[a]',

        '-t', String(s.seconds),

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

    // MERGE ALL SCENES

    const manifest = join(
      dir,
      'list.txt'
    );

    await writeFile(
      manifest,
      files.map(
        file => "file '" + file + "'"
      ).join('\n')
    );

    const out = join(
      dir,
      'movie.mp4'
    );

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

    // DELETE TEMPORARY SERVER FILES

    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}
