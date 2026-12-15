import {
  mkdtemp,
  writeFile,
  readFile,
  rm
} from 'node:fs/promises';

import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const logoPath = fileURLToPath(
  new URL('../assets/trish-logo.png', import.meta.url)
);

const fontPath = fileURLToPath(
  new URL('../assets/DejaVuSans-Bold.ttf', import.meta.url)
);

const run = promisify(execFile);

const fail = (status, message) =>
  Object.assign(new Error(message), {status});

export async function quickEdit(data, options = {}) {

  if (
    !Buffer.isBuffer(data) ||
    !data.length ||
    data.length > 25000000
  ) {
    throw fail(400, 'Choose a video smaller than 25 MB.');
  }

  const preset = options.preset ?? 'cinema';
  const ratio = options.aspectRatio ?? 'original';
  const start = Number(options.start ?? 0);
  const end = options.end == null
    ? null
    : Number(options.end);

  if (!['cinema','clean','audio','original'].includes(preset)) {
    throw fail(400, 'Invalid editing preset.');
  }

  if (!['original','16:9','9:16','1:1'].includes(ratio)) {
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

  const intro = options.intro === true;
  const introText = String(options.introText || '').trim();
  const introAudio = options.introAudio;
  const introSeconds = Number(options.introSeconds ?? 3);

  if (
    intro &&
    (
      !Number.isFinite(introSeconds) ||
      introSeconds < 3 ||
      introSeconds > 12 ||
      (
        introText &&
        (
          !Buffer.isBuffer(introAudio) ||
          !introAudio.length ||
          introAudio.length > 3000000
        )
      )
    )
  ) {
    throw fail(400, 'Invalid intro narration.');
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
      throw fail(503, 'Movie renderer not available.');
    }

    async function probe(file) {

      try {

        await run(
          bin,
          ['-hide_banner', '-i', file],
          {
            timeout:10000,
            maxBuffer:1024*1024
          }
        );

      } catch(e) {

        return String(e.stderr || '');

      }

      return '';

    }

    const info = await probe(input);

    const m = info.match(
      /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/
    );

    if (!m || !info.includes('Video:')) {
      throw fail(400, 'Could not read the source video.');
    }

    const duration =
      Number(m[1])*3600 +
      Number(m[2])*60 +
      Number(m[3]);

    if (start >= duration || duration <= 0) {

      throw fail(
        400,
        'Trim starts after the video ends.'
      );

    }

    if (end === null && duration-start > 63.05) {

      throw fail(
        400,
        'Choose an end time: the selected section must be 63 seconds or less.'
      );

    }

    const seconds = Math.min(
      end ?? duration,
      duration,
      start+63
    )-start;

    if (seconds < 0.25) {
      throw fail(400, 'Select at least 0.25 seconds.');
    }

    // VIDEO ENHANCEMENT

    const filters = [];

    const dimensions = {
      '16:9':[768,432],
      '9:16':[432,768],
      '1:1':[512,512]
    };

    if (ratio === 'original') {

      filters.push(
        "scale='min(iw,1280)':'min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2"
      );

    } else {

      const [w,h] = dimensions[ratio];

      filters.push(
        'scale='+w+':'+h+
        ':force_original_aspect_ratio=decrease:force_divisible_by=2',

        'pad='+w+':'+h+
        ':(ow-iw)/2:(oh-ih)/2'
      );

    }

    if (preset === 'cinema') {

      filters.push(
        'eq=contrast=1.06:brightness=0.015:saturation=1.06',
        'unsharp=5:5:0.35:5:5:0'
      );

    }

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
      '-loglevel','error',
      '-y',
      '-threads','2',
      '-filter_threads','1',
      '-ss',String(start),
      '-i',input
    ];

    const hasAudio = info.includes('Audio:');

    if (intro && !hasAudio) {

      args.push(
        '-f','lavfi',
        '-i','anullsrc=channel_layout=stereo:sample_rate=48000'
      );

    }

    args.push(
      '-t',String(seconds),
      '-map','0:v:0',
      '-map',
      intro && !hasAudio
        ? '1:a:0'
        : '0:a:0?',
      '-vf',filters.join(',')
    );

    const audioFilters = [];

    if (hasAudio && preset !== 'original') {

      audioFilters.push(
        'dynaudnorm=f=250:g=9:p=0.90',
        'alimiter=limit=0.95'
      );

    }

    if (intro) {
      audioFilters.push('apad');
    }

    if (audioFilters.length) {

      args.push(
        '-af',
        audioFilters.join(',')
      );

    }

    const codec = [
      '-c:v','libx264',
      '-preset','ultrafast',
      '-crf','24',
      '-threads','2',
      '-c:a','aac',
      '-b:a','128k',
      '-ar','48000',
      '-ac','2',
      '-movflags','+faststart'
    ];

    args.push(...codec,output);

    try {

      await run(bin,args,{
        timeout:75000,
        maxBuffer:1024*1024
      });

    } catch(e) {

      console.error(
        'Quick edit failed',
        e.stderr || e.message
      );

      throw fail(
        502,
        'Video edit failed or timed out. Try a shorter section.'
      );

    }

    // V11 LOGO INTRO AND FEMALE NARRATION

    let final = output;

    if (intro) {

      const editedInfo = await probe(output);

      const videoLine = editedInfo
        .split(/\r?\n/)
        .find(line=>line.includes('Video:')) || '';

      const size = videoLine.match(
        /\b(\d{2,4})x(\d{2,4})\b/
      );

      if (!size) {

        throw fail(
          502,
          'Could not identify the edited video size.'
        );

      }

      const w = Number(size[1]);
      const h = Number(size[2]);

      const opening = join(dir,'intro.mp4');
      const caption = join(dir,'intro.txt');

      const fontSize = Math.max(
        10,
        Math.min(
          34,
          Math.floor(Math.min(w,h)*0.045)
        )
      );

      const chars = Math.max(
        12,
        Math.floor((w-24)/(fontSize*0.80))
      );

      const lines = [];

      let row = '';

      for (const word of introText
        .split(/\s+/)
        .filter(Boolean)
      ) {

        if (
          row &&
          row.length+word.length+1>chars
        ) {

          lines.push(row);
          row='';

        }

        row+=(row?' ':'')+word;

      }

      if (row) {
        lines.push(row);
      }

      await writeFile(
        caption,
        lines.join('\n')
      );

      const logoSize = Math.max(
        16,
        Math.floor(
          Math.min(w,h)*(introText?0.52:0.78)
        )
      );

      const introArgs = [
        '-hide_banner',
        '-loglevel','error',
        '-y',
        '-threads','2',
        '-filter_complex_threads','1',
        '-f','lavfi',
        '-i','color=c=0x11091b:s='+w+'x'+h+':r=24',
        '-i',logoPath
      ];

      if (introAudio) {

        const voiceFile =
          join(dir,'voice.mp3');

        await writeFile(
          voiceFile,
          introAudio
        );

        introArgs.push(
          '-i',
          voiceFile
        );

      } else {

        introArgs.push(
          '-f','lavfi',
          '-i','anullsrc=channel_layout=stereo:sample_rate=48000'
        );

      }

      let graph =

        '[1:v]format=rgba,scale='+
        logoSize+':'+logoSize+
        ':force_original_aspect_ratio=decrease[logo];'+

        '[0:v][logo]overlay=(W-w)/2:'+

        (
          introText
            ? '(H*0.56-h)/2'
            : '(H-h)/2'
        );

      if (introText) {

        graph+=

          ',drawtext=fontfile='+fontPath+

          ':textfile='+caption+

          ':expansion=none'+

          ':fontsize='+fontSize+

          ':fontcolor=white'+

          ':line_spacing=4'+

          ':x=(w-tw)/2'+

          ':y=h-th-12';

      }

      graph+=

        ',format=yuv420p[v];'+

        '[2:a]aresample=48000,'+

        'aformat=channel_layouts=stereo'+

        (
          introAudio
            ? ',adelay=300:all=1'
            : ''
        )+

        ',apad[a]';

      introArgs.push(
        '-filter_complex',graph,
        '-map','[v]',
        '-map','[a]',
        '-t',String(introSeconds),
        ...codec,
        opening
      );

      try {

        await run(bin,introArgs,{
          timeout:40000,
          maxBuffer:1024*1024
        });

        const manifest =
          join(dir,'concat.txt');

        await writeFile(
          manifest,
          "file '"+opening+"'\n"+
          "file '"+output+"'\n"
        );

        final = join(dir,'final.mp4');

        await run(
          bin,
          [
            '-hide_banner',
            '-loglevel','error',
            '-y',
            '-f','concat',
            '-safe','0',
            '-i',manifest,
            '-c','copy',
            '-movflags','+faststart',
            final
          ],
          {
            timeout:20000,
            maxBuffer:1024*1024
          }
        );

      } catch(e) {

        console.error(
          'Intro render failed',
          e.stderr || e.message
        );

        throw fail(
          502,
          'Could not render logo intro. Check the logo and font files or try a shorter video.'
        );

      }

    }

    const result = await readFile(final);

    if (!result.length || result.length>25000000) {

      throw fail(
        413,
        'Edited file exceeds 25 MB. Try trimming it.'
      );

    }

    return result;

  } finally {

    await rm(dir,{
      recursive:true,
      force:true
    });

  }

}
