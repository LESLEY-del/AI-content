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

const run = promisify(execFile);

const fail = (status,message) =>
  Object.assign(new Error(message),{status});

const logo = fileURLToPath(
  new URL('../assets/trish-logo.png',import.meta.url)
);

const font = fileURLToPath(
  new URL('../assets/DejaVuSans-Bold.ttf',import.meta.url)
);

const FPS = 24;

const sec = frames =>
  (frames/FPS).toFixed(6);

export function planDuration(
  lengths,
  target,
  introSeconds,
  stripOutro
) {

  if (
    !Number.isInteger(target) ||
    target<10 ||
    target>60
  ) {
    throw fail(
      400,
      'Choose a total duration of 10–60 whole seconds.'
    );
  }

  if (
    !Number.isFinite(introSeconds) ||
    introSeconds<0 ||
    introSeconds>12
  ) {
    throw fail(400,'Invalid opening duration.');
  }

  const opening = Math.ceil(
    introSeconds*FPS-1e-6
  );

  const ending = 3*FPS;

  const needed =
    target*FPS-opening-ending;

  if (needed<FPS) {
    throw fail(
      400,
      'The narration is too long for this duration. Shorten it or choose a longer movie.'
    );
  }

  const available = lengths.map(d=>

    Math.max(
      0,
      Math.floor(
        (d-(stripOutro?3:0))*FPS+0.01
      )
    )

  );

  const totalAvailable = available.reduce(
    (a,b)=>a+b,
    0
  );

  if (totalAvailable<needed) {
    throw fail(
      400,
      'Not enough original footage. Need '+
      (needed/FPS).toFixed(1)+
      ' seconds of scenes; selected '+
      (totalAvailable/FPS).toFixed(1)+
      '. Add more saved clips or choose a shorter duration.'
    );
  }

  if (available.some(frames=>frames<6)) {
    throw fail(
      400,
      'A selected clip has less than 0.25 seconds of usable footage. Check the outro setting.'
    );
  }

  if (needed<available.length*6) {
    throw fail(
      400,
      'Choose fewer clips or a longer duration.'
    );
  }

  let remaining = needed;

  const takes = available.map(()=>0);

  // Share the available scene duration across all clips.

  while (remaining>0) {

    const active = available
      .map((cap,i)=>i)
      .filter(i=>takes[i]<available[i]);

    const share = Math.max(
      1,
      Math.floor(remaining/active.length)
    );

    for (const i of active) {

      const take = Math.min(
        share,
        available[i]-takes[i],
        remaining
      );

      takes[i]+=take;

      remaining-=take;

      if (!remaining) break;

    }

  }

  return {
    opening,
    ending,
    takes,
    targetFrames:target*FPS
  };

}

async function probe(bin,file) {

  let info='';

  try {

    await run(
      bin,
      ['-hide_banner','-i',file],
      {
        timeout:10000,
        maxBuffer:1024*1024
      }
    );

  } catch(e) {

    info=String(e.stderr||'');

  }

  const m = info.match(
    /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/
  );

  const line = info
    .split(/\r?\n/)
    .find(l=>l.includes('Video:'))||'';

  const size = line.match(
    /\b(\d{2,4})x(\d{2,4})\b/
  );

  if (!m||!size) {
    throw fail(
      400,
      'A selected video could not be read.'
    );
  }

  return {

    duration:
      Number(m[1])*3600+
      Number(m[2])*60+
      Number(m[3]),

    w:Number(size[1]),

    h:Number(size[2]),

    audio:info.includes('Audio:')

  };

}

function wrap(text,limit) {

  const lines=[];

  let row='';

  for (
    const word of text
      .split(/\s+/)
      .filter(Boolean)
  ) {

    const chunks = Array.from(
      word.match(
        new RegExp('.{1,'+limit+'}','gu')
      )||[]
    );

    for (const chunk of chunks) {

      if (
        row &&
        row.length+chunk.length+1>limit
      ) {

        lines.push(row);

        row='';

      }

      row+=(row?' ':'')+chunk;

    }

  }

  if (row) lines.push(row);

  return lines.join('\n');

}

export async function renderTimedMovie(
  clips,
  options={}
) {

  if (

    !Array.isArray(clips) ||

    clips.length<1 ||

    clips.length>8 ||

    clips.some(c=>

      !Buffer.isBuffer(c) ||

      !c.length ||

      c.length>25000000

    )

  ) {

    throw fail(
      400,
      'Choose 1–8 saved videos, each under 25 MB.'
    );

  }

  if (
    clips.reduce(
      (sum,c)=>sum+c.length,
      0
    )>80000000
  ) {

    throw fail(
      413,
      'Selected videos exceed the 80 MB combined processing limit.'
    );

  }

  const preset =
    options.preset??'cinema';

  const ratio =
    options.aspectRatio??'original';

  const target =
    Number(options.targetSeconds);

  const intro =
    options.intro===true;

  const text = intro

    ? String(options.introText||'').trim()

    : '';

  const voice = intro

    ? options.introAudio

    : undefined;

  if (

    ![
      'cinema',
      'clean',
      'audio',
      'original'
    ].includes(preset)

    ||

    ![
      'original',
      '16:9',
      '9:16',
      '1:1'
    ].includes(ratio)

  ) {

    throw fail(
      400,
      'Invalid preset or aspect ratio.'
    );

  }

  if (

    text &&

    (
      !Buffer.isBuffer(voice) ||

      !voice.length ||

      voice.length>3000000
    )

  ) {

    throw fail(
      400,
      'Narration audio is missing.'
    );

  }

  const dir = await mkdtemp(
    join(tmpdir(),'trish-duration-')
  );

  try {

    const bin =
      process.env.FFMPEG_PATH ||
      (await import('ffmpeg-static')).default;

    if (!bin) {
      throw fail(
        503,
        'Movie renderer not available.'
      );
    }

    const files=[];

    const info=[];

    for (
      let i=0;
      i<clips.length;
      i++
    ) {

      const file = join(
        dir,
        'clip-'+i+'.mp4'
      );

      await writeFile(file,clips[i]);

      files.push(file);

      info.push(
        await probe(bin,file)
      );

    }

    const plan = planDuration(

      info.map(x=>x.duration),

      target,

      intro
        ? Number(options.introSeconds??3)
        : 0,

      options.stripOutro===true

    );

    const dims = {

      '16:9':[768,432],

      '9:16':[432,768],

      '1:1':[512,512]

    };

    const scale = Math.min(

      1,

      1280/Math.max(
        info[0].w,
        info[0].h
      )

    );

    const even = n=>
      Math.max(
        2,
        Math.floor(n*scale/2)*2
      );

    const [w,h] = dims[ratio]||

      [
        even(info[0].w),
        even(info[0].h)
      ];

    const args = [

      '-hide_banner',

      '-loglevel','error',

      '-y',

      '-filter_complex_threads','1'

    ];

    const graph=[];

    const parts=[];

    let idx=0;

    let n=0;

    const addInput = (...input)=>{

      args.push(...input);

      return idx++;

    };

    // PREPARE EACH SAVED VIDEO

    for (let i=0;i<files.length;i++) {

      if (!plan.takes[i]) continue;

      const d = sec(plan.takes[i]);

      const at = addInput(
        '-threads','1',
        '-i',files[i]
      );

      const vf = [

        'scale='+w+':'+h+
        ':force_original_aspect_ratio=decrease:force_divisible_by=2',

        'pad='+w+':'+h+
        ':(ow-iw)/2:(oh-ih)/2',

        'setsar=1',

        'fps=24'

      ];

      if (preset==='cinema') {

        vf.push(

          'eq=contrast=1.06:brightness=0.015:saturation=1.06',

          'unsharp=5:5:0.35:5:5:0'

        );

      }

      if (preset==='clean') {

        vf.push(

          'hqdn3d=0.8:0.8:2:2',

          'unsharp=5:5:0.25:5:5:0'

        );

      }

      vf.push(

        'tpad=stop_mode=clone:stop_duration=1',

        'trim=duration='+d,

        'setpts=PTS-STARTPTS',

        'format=yuv420p'

      );

      graph.push(

        '['+at+':v:0]'+

        vf.join(',')+

        '[v'+n+']'

      );

      let af = info[i].audio

        ? '['+at+':a:0]'

        : 'anullsrc=channel_layout=stereo:sample_rate=48000,';

      af+=

        'aresample=48000,'+

        'aformat=sample_fmts=fltp:channel_layouts=stereo,'+

        'asetpts=PTS-STARTPTS';

      if (
        info[i].audio &&
        preset!=='original'
      ) {

        af+=

          ',dynaudnorm=f=250:g=9:p=0.90,'+

          'alimiter=limit=0.95';

      }

      graph.push(

        af+

        ',apad,atrim=duration='+d+

        '[a'+n+']'

      );

      parts.push(
        '[v'+n+'][a'+n+']'
      );

      n++;

    }

    // CREATE BRANDED INTRO OR OUTRO

    const card = async(frames,opening)=>{

      const d=sec(frames);

      const at=addInput(

        '-loop','1',

        '-framerate','24',

        '-i',logo

      );

      const label =
        opening?'open':'end';

      const logoSize = Math.max(

        16,

        Math.floor(

          Math.min(w,h)*

          (opening&&text?0.52:0.78)

        )

      );

      graph.push(

        'color=c=0x11091b:s='+

        w+'x'+h+

        ':r=24:d='+d+

        '[bg'+label+']'

      );

      graph.push(

        '['+at+':v]format=rgba,scale='+

        logoSize+':'+logoSize+

        ':force_original_aspect_ratio=decrease'+

        '[logo'+label+']'

      );

      let v =

        '[bg'+label+'][logo'+label+']'+

        'overlay=(W-w)/2:'+

        (
          opening&&text

            ? '(H*0.56-h)/2'

            : '(H-h)/2'
        )+

        ':shortest=1';

      if (opening&&text) {

        const caption = join(
          dir,
          'caption.txt'
        );

        const fs = Math.max(

          10,

          Math.min(

            34,

            Math.floor(Math.min(w,h)*0.045)

          )

        );

        await writeFile(

          caption,

          wrap(

            text,

            Math.max(
              12,
              Math.floor(
                (w-24)/(fs*0.8)
              )
            )

          )

        );

        v+=

          ',drawtext=fontfile='+font+

          ':textfile='+caption+

          ':expansion=none'+

          ':fontsize='+fs+

          ':fontcolor=white'+

          ':line_spacing=4'+

          ':x=(w-tw)/2'+

          ':y=h-th-12';

      }

      if (options.satire===true) {

        v+=

          ',drawtext=fontfile='+font+

          ':text=AI-GENERATED FICTIONAL SATIRE'+

          ':fontsize='+

          Math.max(
            10,
            Math.round(Math.min(w,h)*0.033)
          )+

          ':fontcolor=white'+

          ':x=(w-tw)/2:y=8';

      }

      graph.push(

        v+

        ',format=yuv420p'+

        ',trim=duration='+d+

        ',setpts=PTS-STARTPTS'+

        '[v'+label+']'

      );

      let a =

        'anullsrc=channel_layout=stereo:sample_rate=48000,';

      if (opening&&voice) {

        const vf = join(
          dir,
          'voice.mp3'
        );

        await writeFile(vf,voice);

        const ai=addInput('-i',vf);

        a='['+ai+':a:0]';

      }

      a+=

        'aresample=48000,'+

        'aformat=sample_fmts=fltp:channel_layouts=stereo,'+

        'asetpts=PTS-STARTPTS';

      if (opening&&voice) {

        a+=',adelay=300:all=1';

      }

      graph.push(

        a+

        ',apad,atrim=duration='+d+

        '[a'+label+']'

      );

      return '[v'+label+'][a'+label+']';

    };

    if (plan.opening) {

      parts.unshift(

        await card(
          plan.opening,
          true
        )

      );

    }

    parts.push(

      await card(
        plan.ending,
        false
      )

    );

    // ASSEMBLE FINAL MOVIE AT EXACT TARGET DURATION

    graph.push(

      parts.join('')+

      'concat=n='+parts.length+

      ':v=1:a=1[v][a]'

    );

    const out=join(
      dir,
      'finished.mp4'
    );

    args.push(

      '-filter_complex',graph.join(';'),

      '-map','[v]',

      '-map','[a]',

      '-t',String(target),

      '-c:v','libx264',

      '-preset','ultrafast',

      '-crf','24',

      '-threads','2',

      '-c:a','aac',

      '-b:a','128k',

      '-ar','48000',

      '-ac','2',

      '-movflags','+faststart',

      out

    );

    try {

      await run(bin,args,{

        timeout:110000,

        maxBuffer:1024*1024

      });

    } catch(e) {

      console.error(
        'Timed movie render failed',
        e.stderr||e.message
      );

      throw fail(
        502,
        'Could not render timed movie. Try a shorter duration or fewer clips.'
      );

    }

    const result =
      await readFile(out);

    if (
      !result.length ||
      result.length>25000000
    ) {

      throw fail(
        413,
        'Finished movie exceeds 25 MB. Use a shorter duration.'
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
