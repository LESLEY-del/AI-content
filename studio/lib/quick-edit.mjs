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

export async function quickEdit(data, options = {}) {

  if (
    !Buffer.isBuffer(data) ||
    !data.length ||
    data.length > 25000000
  ) {
    throw fail(
      400,
      'Choose a video smaller than 25 MB.'
    );
  }

  const preset = options.preset ?? 'cinema';

  const ratio = options.aspectRatio ?? 'original';

  const start = Number(options.start ?? 0);

  const end = options.end == null
    ? null
    : Number(options.end);

  if (![
    'cinema',
    'clean',
    'audio',
    'original'
  ].includes(preset)) {

    throw fail(400, 'Invalid editing preset.');

  }

  if (![
    'original',
    '16:9',
    '9:16',
    '1:1'
  ].includes(ratio)) {

    throw fail(400, 'Invalid output format.');

  }

  if (
    !Number.isFinite(start) ||
    start < 0 ||
    start >= 63 ||

    (
      end !== null &&
      (
        !Number.isFinite(end) ||
        end <= start ||
        end > 63
      )
    )
  ) {

    throw fail(
      400,
      'Choose a valid trim between 0 and 63 seconds.'
    );

  }

  const dir = await mkdtemp(
    join(tmpdir(), 'trish-edit-')
  );

  try {

    const input = join(dir, 'source.mp4');

    const output = join(dir, 'edited.mp4');

    await writeFile(input, data);

    const bin =
      process.env.FFMPEG_PATH ||
      (await import('ffmpeg-static')).default;

    if (!bin) {

      throw fail(
        503,
        'Movie renderer not available.'
      );

    }

    let info = '';

    try {

      await run(
        bin,
        ['-hide_banner', '-i', input],
        {
          timeout: 10000,
          maxBuffer: 1024 * 1024
        }
      );

    } catch (e) {

      info = String(e.stderr || '');

    }

    const m = info.match(
      /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/
    );

    if (!m || !info.includes('Video:')) {

      throw fail(
        400,
        'Could not read the source video.'
      );

    }

    const duration =
      Number(m[1]) * 3600 +
      Number(m[2]) * 60 +
      Number(m[3]);

    if (start >= duration || duration <= 0) {

      throw fail(
        400,
        'Trim starts after the video ends.'
      );

    }

    if (
      end === null &&
      duration - start > 63.05
    ) {

      throw fail(
        400,
        'Choose an end time. Maximum selected footage is 63 seconds.'
      );

    }

    const seconds = Math.min(
      end ?? duration,
      duration,
      start + 63
    ) - start;

    if (seconds < 0.25) {

      throw fail(
        400,
        'Select at least 0.25 seconds.'
      );

    }

    const filters = [];

    const dimensions = {

      '16:9': [768, 432],

      '9:16': [432, 768],

      '1:1': [512, 512]

    };

    // Preserve original framing, subtitles and logo.

    if (ratio === 'original') {

      filters.push(
        "scale='min(iw,1280)':'min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2"
      );

    } else {

      const [w, h] = dimensions[ratio];

      filters.push(

        'scale=' + w + ':' + h +
        ':force_original_aspect_ratio=decrease:force_divisible_by=2',

        'pad=' + w + ':' + h +
        ':(ow-iw)/2:(oh-ih)/2'

      );

    }

    // Cinematic colour and gentle sharpening.

    if (preset === 'cinema') {

      filters.push(

        'eq=contrast=1.06:brightness=0.015:saturation=1.06',

        'unsharp=5:5:0.35:5:5:0'

      );

    }

    // Reduce image noise.

    if (preset === 'clean') {

      filters.push(

        'hqdn3d=0.8:0.8:2:2',

        'unsharp=5:5:0.25:5:5:0'

      );

    }

    filters.push(

      'setsar=1',

      'fps=24',

      'format=yuv420p'

    );

    const args = [

      '-hide_banner',

      '-loglevel', 'error',

      '-y',

      '-threads', '2',

      '-filter_threads', '1',

      '-ss', String(start),

      '-i', input,

      '-t', String(seconds),

      '-map', '0:v:0',

      '-map', '0:a:0?',

      '-vf', filters.join(',')

    ];

    // Improve existing audio levels.

    if (
      info.includes('Audio:') &&
      preset !== 'original'
    ) {

      args.push(

        '-af',

        'dynaudnorm=f=250:g=9:p=0.90,alimiter=limit=0.95'

      );

    }

    args.push(

      '-c:v', 'libx264',

      '-preset', 'ultrafast',

      '-crf', '24',

      '-threads', '2',

      '-c:a', 'aac',

      '-b:a', '128k',

      '-movflags', '+faststart',

      output

    );

    try {

      await run(bin, args, {

        timeout: 75000,

        maxBuffer: 1024 * 1024

      });

    } catch (e) {

      console.error(

        'Quick edit failed',

        e.stderr || e.message

      );

      throw fail(

        502,

        'Video edit failed or timed out. Try a shorter section.'

      );

    }

    const result = await readFile(output);

    if (
      !result.length ||
      result.length > 25000000
    ) {

      throw fail(

        413,

        'Edited file exceeds 25 MB. Try trimming it.'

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
