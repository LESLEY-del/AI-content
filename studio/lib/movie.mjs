import {
  mkdtemp,
  writeFile,
  readFile,
  rm
} from 'node:fs/promises';

import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const logoPath = fileURLToPath(
  new URL('../assets/trish-logo.png', import.meta.url)
);

const fontPath = fileURLToPath(
  new URL('../assets/DejaVuSans-Bold.ttf', import.meta.url)
);

const run = promisify(execFile);

const fail = (status, message) =>
  Object.assign(new Error(message), {status});

export function outputSize(ratio) {
  const sizes = {
    '16:9': [768, 432],
    '16:9-hd': [1280, 720],
    '9:16': [432, 768],
    '1:1': [512, 512],
    original: [704, 512]
  };

  return Object.hasOwn(sizes, ratio)
    ? sizes[ratio]
    : sizes.original;
}

// Subtitle formatting

function wrapCaption(text, w, h) {
  const size = Math.max(
    15,
    Math.round(Math.min(w, h) * 0.044)
  );

  const max = Math.max(
    14,
    Math.floor((w - 44) / (size * 0.64))
  );

  const words = String(text).trim().split(/\s+/);
  const lines = [];

  let line = '';

  for (const word of words) {
    if (
      line &&
      line.length + word.length + 1 > max
    ) {
      lines.push(line);
      line = '';
    }

    line += (line ? ' ' : '') + word;
  }

  if (line) lines.push(line);

  return {
    text: lines.join('\n'),
    size
  };
}

async function captionFilters(
  dir,
  i,
  s,
  satire,
  w,
  h
) {
  const filters = [];

  const size = Math.max(
    14,
    Math.round(Math.min(w, h) * 0.033)
  );

  if (satire) {
    filters.push(
      "drawtext=fontfile=" + fontPath +
      ":text='AI-GENERATED FICTIONAL SATIRE'" +
      ":fontsize=" + size +
      ":fontcolor=white" +
      ":box=1:boxcolor=black@0.78" +
      ":boxborderw=6:x=14:y=14"
    );
  }

  const cues =
    Array.isArray(s.cues) && s.cues.length
      ? s.cues.slice(0, 36)
      : s.subtitle
        ? [{
            text: s.subtitle,
            start: 0,
            end: s.seconds
          }]
        : [];

  for (const [j, cue] of cues.entries()) {
    const delay =
      Array.isArray(s.cues) && s.cues.length
        ? (Number(s.voiceDelay) || 0) / 1000
        : 0;

    const from = Math.max(
      0,
      Number(cue.start) + delay
    );

    const to = Math.min(
      s.seconds,
      Number(cue.end) + delay
    );

    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      to <= from ||
      !cue.text
    ) continue;

    const c = wrapCaption(cue.text, w, h);

    const path = join(
      dir,
      'caption-' + i + '-' + j + '.txt'
    );

    await writeFile(path, c.text);

    filters.push(
      "drawtext=fontfile=" + fontPath +
      ":textfile=" + path +
      ":expansion=none" +
      ":fontsize=" + c.size +
      ":fontcolor=white" +
      ":borderw=2:bordercolor=black" +
      ":box=1:boxcolor=black@0.62" +
      ":boxborderw=9:line_spacing=5" +
      ":x=(w-tw)/2" +
      ":y=h-th-" + Math.round(h * 0.065) +
      ":enable='between(t," +
      from.toFixed(3) + "," +
      to.toFixed(3) + ")'"
    );
  }

  return filters.length
    ? ',' + filters.join(',')
    : '';
}

// Sound effects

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
      const hit = (at, decay, freq, amp) =>
        t >= at
          ? amp *
            Math.sin(2 * Math.PI * freq * (t - at)) *
            Math.exp(-(t - at) * decay)
          : 0;

      const attack =
        (Math.random() * 2 - 1) *
        Math.exp(-t * 75);

      const rattle =
        t > 0.07
          ? (Math.random() * 2 - 1) *
            Math.exp(-(t - 0.07) * 24)
          : 0;

      v =
        0.52 * attack +
        hit(0, 16, 110, 0.72) +
        hit(0, 24, 245, 0.32) +
        hit(0, 32, 540, 0.24) +
        hit(0.024, 45, 920, 0.18) +
        0.14 * rattle +
        hit(0.083, 30, 320, 0.15);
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
      Math.sin(
        Math.PI * Math.min(1, a / 0.24)
      ) *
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

// FFmpeg connection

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

// V13.2 — CLEARER VOICE WITH NATURAL SPEAKING SPEED

export async function prepareClearVoice(data) {
  if (
    !Buffer.isBuffer(data) ||
    !data.length ||
    data.length > 3000000
  ) {
    throw fail(400, 'Invalid voice audio.');
  }

  const dir = await mkdtemp(
    join(tmpdir(), 'trish-clear-voice-')
  );

  try {
    const input = join(dir, 'input.mp3');
    const out = join(dir, 'clear.mp3');

    await writeFile(input, data);

    await ffmpeg([
      '-i', input,
      '-vn',

      '-af',

      'atempo=0.92,' +
      'highpass=f=80,' +
      'acompressor=threshold=0.08:ratio=3:attack=8:release=120:makeup=2,' +
      'loudnorm=I=-16:TP=-1.5:LRA=7,' +
      'aresample=44100',

      '-ac', '2',
      '-c:a', 'libmp3lame',
      '-b:a', '128k',
      out
    ]);

    const result = await readFile(out);

    if (
      !result.length ||
      result.length > 3000000
    ) {
      throw fail(
        502,
        'Processed voice is empty or too large.'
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

// Measure actual speech duration

export async function audioDuration(data) {
  const dir = await mkdtemp(
    join(tmpdir(), 'trish-audio-')
  );

  try {
    const file = join(dir, 'voice.mp3');

    await writeFile(file, data);

    const bin = await ffmpegBin();

    const {stdout} = await run(
      bin,
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-i', file,
        '-map', '0:a:0',
        '-progress', 'pipe:1',
        '-nostats',
        '-f', 'null',
        '-'
      ],
      {
        timeout: 15000,
        maxBuffer: 1024 * 1024
      }
    );

    const times = [
      ...stdout.matchAll(/out_time_us=(\d+)/g)
    ].map(m => Number(m[1]) / 1000000);

    const duration = Math.max(0, ...times);

    if (!duration || !Number.isFinite(duration)) {
      throw Error('Invalid audio duration');
    }

    return duration;

  } catch {
    throw fail(
      502,
      'Could not measure the voice audio. Try again before generating video.'
    );

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

export function estimatedCues(text, duration) {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return words.map((word, i) => ({
    text: word,
    start: i * duration / words.length,
    end: (i + 1) * duration / words.length
  }));
}

// Audio preview

export async function previewAudio({
  audio,
  seconds,
  effect,
  effectAt,
  voiceDelay = 0
}) {
  const dir = await mkdtemp(
    join(tmpdir(), 'trish-audio-preview-')
  );

  try {
    const args = [];
    const out = join(dir, 'preview.mp3');

    if (audio) {
      const file = join(dir, 'voice.mp3');

      await writeFile(file, audio);

      args.push('-i', file);

    } else {
      args.push(
        '-f', 'lavfi',
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100'
      );
    }

    let graph =
      '[0:a]aresample=44100,aformat=channel_layouts=stereo' +
      (
        audio
          ? ',volume=1.0,adelay=' +
            voiceDelay + ':all=1'
          : ''
      ) +
      ',apad[a]';

    let output = '[a]';

    if (['bang', 'pen', 'laugh'].includes(effect)) {
      const file = join(dir, 'effect.wav');

      await writeFile(file, soundEffect(effect));

      args.push('-i', file);

      const delay = Math.max(
        0,
        Math.min(seconds * 1000 - 100, effectAt)
      );

      // Keep sound effects below the speaking voice.

      const effectVolume = audio
        ? (effect === 'bang' ? 0.55 : 0.35)
        : (effect === 'bang' ? 1.5 : 0.9);

      graph +=
        ';[1:a]aresample=44100,' +
        'aformat=channel_layouts=stereo,' +
        'volume=' + effectVolume +
        ',adelay=' + Math.round(delay) +
        ':all=1[fx];' +
        '[a][fx]amix=inputs=2:duration=first:normalize=0,' +
        'alimiter=limit=0.95:level=false[final]';

      output = '[final]';
    }

    await ffmpeg([
      ...args,
      '-filter_complex', graph,
      '-map', output,
      '-t', String(seconds),
      '-c:a', 'libmp3lame',
      '-b:a', '96k',
      out
    ]);

    return await readFile(out);

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

// Extract reference frame

export async function referenceFrame(
  data,
  mime,
  at = 3
) {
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
      throw fail(
        413,
        'Extracted reference is too large.'
      );
    }

    return image;

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}

// Movie renderer

export async function renderMovie(
  scenes,
  {
    music = false,
    satire = false,
    aspectRatio = 'original',
    transition = 'cut',
    outro = true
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
        (
          s.mime.startsWith('image/')
            ? '.jpg'
            : '.mp4'
        )
      );

      const audio = join(dir, 'voice' + i + '.mp3');
      const out = join(dir, 'scene' + i + '.mp4');

      await writeFile(input, s.data);

      if (s.audio) {
        await writeFile(audio, s.audio);
      }

      const sourceAudio =
        !s.audio &&
        s.mime.startsWith('video/') &&
        await hasAudio(input, s.startAt || 0);

      const duration = s.seconds;

      const voiceDelay = s.audio
        ? Math.max(
            0,
            Math.round(Number(s.voiceDelay) || 0)
          )
        : 0;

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

      let base =
        'scale=' + w + ':' + h +
        ':force_original_aspect_ratio=decrease' +
        ':force_divisible_by=2,' +

        'pad=' + w + ':' + h +
        ':(ow-iw)/2:(oh-ih)/2,' +

        'setsar=1,fps=24' +

        (
          s.mime.startsWith('video/') &&
          s.motion !== 'loop'
            ? ',tpad=stop_mode=clone:stop_duration=' +
              duration
            : ''
        );

      if (
        transition === 'fade' &&
        scenes.length > 1
      ) {
        base +=
          ',fade=t=in:st=0:d=0.25,' +

          'fade=t=out:st=' +
          Math.max(0, duration - 0.25) +
          ':d=0.25';
      }

      let effectIndex;

      if (
        ['bang', 'pen', 'laugh'].includes(s.effect)
      ) {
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

      const index =
        (music ? 3 : 2) +
        (effectIndex === undefined ? 0 : 1);

      args.push('-i', logoPath);

      const logoSize = Math.round(
        Math.min(w, h) * 0.25
      );

      const captions = await captionFilters(
        dir,
        i,
        s,
        satire,
        w,
        h
      );

      const videoGraph =
        '[0:v]' + base + '[base];' +

        '[' + index + ':v]' +
        'format=rgba,scale=' + logoSize +
        ':-1[brand];' +

        '[base][brand]overlay=W-w-14:14' +
        captions + '[v]';

      // Preserve improved dialogue volume.

      let graph =
        videoGraph +

        ';[' + (sourceAudio ? '0' : '1') + ':a]' +

        'aresample=44100,' +
        'aformat=channel_layouts=stereo' +

        (
          s.audio
            ? ',volume=1.0,adelay=' +
              voiceDelay + ':all=1'
            : ''
        ) +

        ',apad[a]' +

        (
          music
            ? ';[2:a]volume=0.025,' +
              'afade=t=in:d=0.4[m];' +
              '[a][m]amix=inputs=2:duration=first:normalize=0[mix]'
            : ''
        );

      let outputAudio = music ? '[mix]' : '[a]';

      if (effectIndex !== undefined) {
        const delay = Math.max(
          0,
          Math.min(
            duration * 1000 - 100,
            Number(
              s.effectAt ??
              (s.effect === 'bang' ? 80 : 1800)
            )
          )
        );

        const effectVolume = s.audio
          ? (s.effect === 'bang' ? 0.55 : 0.35)
          : (s.effect === 'bang' ? 1.5 : 0.9);

        graph +=

          ';[' + effectIndex + ':a]' +

          'aresample=44100,' +
          'aformat=channel_layouts=stereo,' +

          'volume=' + effectVolume +

          ',adelay=' + Math.round(delay) +
          ':all=1[fx];' +

          outputAudio +

          '[fx]amix=inputs=2:duration=first:normalize=0,' +
          'alimiter=limit=0.95:level=false[final]';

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

    // Original 3-second Trish logo outro

    if (outro) {
      const end = join(dir, 'outro.mp4');

      const logoSize = Math.round(
        Math.min(w, h) * 0.78
      );

      const filter =
        '[0:v]format=yuv420p[bg];' +

        '[1:v]format=rgba,scale=' +
        logoSize + ':-1[brand];' +

        '[bg][brand]overlay=(W-w)/2:(H-h)/2,' +

        'fade=t=in:st=0:d=0.35,' +
        'fade=t=out:st=2.65:d=0.35' +

        (
          satire
            ? ",drawtext=fontfile=" +
              fontPath +

              ":text='AI-GENERATED FICTIONAL SATIRE'" +

              ":fontsize=" +
              Math.max(
                14,
                Math.round(Math.min(w, h) * 0.033)
              ) +

              ":fontcolor=white:x=(w-tw)/2:y=h-th-12"

            : ''
        ) +

        '[v]';

      await ffmpeg([
        '-f', 'lavfi',

        '-i',
        'color=c=0x13091f:s=' +
        w + 'x' + h + ':r=24',

        '-i', logoPath,

        '-f', 'lavfi',

        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=44100',

        '-filter_complex', filter,

        '-map', '[v]',
        '-map', '2:a',

        '-t', '3',

        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-crf', '26',
        '-pix_fmt', 'yuv420p',

        '-c:a', 'aac',
        '-b:a', '96k',

        '-movflags', '+faststart',

        end
      ]);

      files.push(end);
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

// Experimental lip synchronization

export async function splitForLipSync(
  data,
  seconds
) {
  const dir = await mkdtemp(
    join(tmpdir(), 'trish-lipsync-')
  );

  try {
    const source = join(dir, 'source.mp4');
    const video = join(dir, 'video.mp4');
    const audio = join(dir, 'audio.wav');

    await writeFile(source, data);

    if (!await hasAudio(source)) {
      throw fail(
        400,
        'Choose a video with a clear spoken dialogue track.'
      );
    }

    await ffmpeg([
      '-i', source,
      '-map', '0:v:0',
      '-an',
      '-t', String(seconds),
      '-vf', 'fps=25',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '23',
      '-pix_fmt', 'yuv420p',
      video
    ]);

    await ffmpeg([
      '-i', source,
      '-map', '0:a:0',
      '-t', String(seconds),
      '-ac', '1',
      '-ar', '16000',
      '-c:a', 'pcm_s16le',
      audio
    ]);

    return {
      video: await readFile(video),
      audio: await readFile(audio)
    };

  } finally {
    await rm(dir, {
      recursive: true,
      force: true
    });
  }
}
