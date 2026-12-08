
import {
  mkdtemp,
  writeFile,
  readFile,
  rm
} from 'node:fs/promises';

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

const font = fileURLToPath(
  new URL(
    '../assets/DejaVuSans-Bold.ttf',
    import.meta.url
  )
);

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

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

export async function renderMovie(
  scenes,
  { music = false, satire = false } = {}
) {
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

      await writeFile(input, s.data);

      if (s.audio) {
        await writeFile(audio, s.audio);
      }

      const args = s.mime.startsWith('image/')
        ? [
            '-loop', '1',
            '-framerate', '24',
            '-i', input
          ]
        : [
            '-stream_loop', '-1',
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
          '-i', 'sine=frequency=220:sample_rate=44100'
        );
      }

      const base =
        'scale=704:512:force_original_aspect_ratio=decrease,' +
        'pad=704:512:(ow-iw)/2:(oh-ih)/2,' +
        'setsar=1,fps=24';

      const logo =
        'drawtext=fontfile=' + font +
        ":text='YOUNG TEE (TRISH)'" +
        ':fontsize=22' +
        ':fontcolor=gold' +
        ':box=1' +
        ':boxcolor=black@0.65' +
        ':boxborderw=6' +
        ':x=w-tw-14:y=14';

      const label = satire
        ? ',drawtext=fontfile=' + font +
          ":text='FICTIONAL POLITICAL SATIRE'" +
          ':fontsize=16:fontcolor=white' +
          ':box=1:boxcolor=black@0.7' +
          ':boxborderw=4:x=12:y=h-th-12'
        : '';

      const graph =
        '[0:v]' + base + ',' + logo + label + '[v];' +
        '[1:a]aresample=44100,' +
        'aformat=channel_layouts=stereo,apad[a]' +
        (
          music
            ? ';[2:a]volume=0.035,afade=t=in:d=0.4[m];' +
              '[a][m]amix=inputs=2:duration=first:normalize=0[mix]'
            : ''
        );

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

    const manifest = join(dir, 'list.txt');

    await writeFile(
      manifest,
      files.map(file => "file '" + file + "'").join('\n')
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
