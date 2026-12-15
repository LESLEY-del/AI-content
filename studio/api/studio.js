import {
  renderMovie,
  referenceFrame,
  audioDuration,
  estimatedCues,
  previewAudio,
  splitForLipSync,
  prepareClearVoice
} from '../lib/movie.mjs';

import {quickEdit} from '../lib/quick-edit.mjs';
import {renderTimedMovie} from '../lib/timed-movie.mjs';
import {lipSync} from '../lib/lipsync.mjs';
import {randomUUID} from 'node:crypto';

const fail = (status, message) =>
  Object.assign(new Error(message), {status});

const env = process.env;

const json = (res, status, value) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
};

async function request(url, options = {}) {
  const r = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(85000),
    redirect: 'error'
  });

  if (!r.ok) {
    throw fail(
      r.status === 429 ? 429 : r.status === 401 ? 401 : 502,
      'Service returned ' + r.status +
      '. Check configuration or free quota.'
    );
  }

  return r;
}

const HF_ORIGIN =
  'https://lightricks-ltx-video-distilled.hf.space';

async function hfVideo(
  prompt,
  seconds = 5,
  reference,
  aspectRatio
) {
  const [height, width] = ({
    '16:9': [448, 768],
    '16:9-hd': [448, 768],
    '9:16': [768, 448],
    '1:1': [512, 512]
  })[aspectRatio] || [512, 704];

  const signal = AbortSignal.timeout(180000);

  const headers = {
    Authorization: 'Bearer ' + env.HF_TOKEN,
    'Content-Type': 'application/json'
  };

  async function hf(path, options = {}) {
    const r = await fetch(
      HF_ORIGIN + path,
      {
        ...options,
        headers,
        signal,
        redirect: 'error'
      }
    );

    if (!r.ok) {
      throw fail(
        r.status === 429 ? 429 : 502,
        'Hugging Face returned ' + r.status +
        '. Check token, queue and free GPU quota.'
      );
    }

    return r;
  }

  let image = null;

  if (reference) {
    const match =
      /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/
        .exec(reference);

    if (!match || reference.length > 1340000) {
      throw fail(
        400,
        'Reference must be a JPEG image under 1 MB.'
      );
    }

    const bytes = Buffer.from(match[1], 'base64');

    if (
      bytes.length > 1000000 ||
      bytes[0] !== 255 ||
      bytes[1] !== 216
    ) {
      throw fail(
        400,
        'Invalid reference image or image too large.'
      );
    }

    const form = new FormData();

    form.append(
      'files',
      new Blob([bytes], {type: 'image/jpeg'}),
      'reference.jpg'
    );

    const upload = await fetch(
      HF_ORIGIN + '/gradio_api/upload',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + env.HF_TOKEN
        },
        body: form,
        signal,
        redirect: 'error'
      }
    );

    if (!upload.ok) {
      throw fail(
        502,
        'Reference upload failed at Hugging Face: ' +
        upload.status
      );
    }

    const paths = await upload.json();

    if (
      typeof paths?.[0] !== 'string' ||
      !paths[0].startsWith('/')
    ) {
      throw fail(
        502,
        'Invalid reference upload response.'
      );
    }

    image = {
      path: paths[0],
      meta: {_type: 'gradio.FileData'}
    };
  }

  const endpoint =
    '/gradio_api/call/' +
    (image ? 'image_to_video' : 'text_to_video');

  const job = await (
    await hf(endpoint, {
      method: 'POST',

      body: JSON.stringify({
        data: [
          prompt,

          /photorealistic live-action/i.test(prompt)
            ? 'cartoon, illustration, CGI, waxy skin, plastic faces, distorted hands, identity changes, blurry, jittery, unnatural motion'
            : 'blurry, distorted, jittery, unstable faces, unnatural motion',

          image,
          null,
          height,
          width,
          image ? 'image-to-video' : 'text-to-video',
          seconds,
          9,
          42,
          true,
          1,
          false
        ]
      })
    })
  ).json();

  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(job.event_id || '')) {
    throw fail(502, 'Video provider returned no job ID.');
  }

  const result = await hf(
    endpoint + '/' + job.event_id
  );

  const stream = await result.text();

  let output;

  for (const block of stream.split(/\r?\n\r?\n/)) {
    const event = block
      .match(/^event:\s*(.+)$/m)?.[1]?.trim();

    if (event === 'error') {
      throw fail(
        502,
        'Video generation failed at Hugging Face. Check the Space and free GPU quota.'
      );
    }

    if (event === 'complete') {
      const raw = block
        .split(/\r?\n/)
        .filter(l => l.startsWith('data:'))
        .map(l => l.slice(5).trimStart())
        .join('\n');

      output = JSON.parse(raw);
    }
  }

  const video = output?.[0]?.video || output?.[0];

  if (!video?.url && !video?.path) {
    throw fail(502, 'Video provider returned no video file.');
  }

  const url = new URL(
    video.url || '/gradio_api/file=' + video.path,
    HF_ORIGIN
  );

  if (
    url.origin !== HF_ORIGIN ||
    !/^\/(?:gradio_api\/)?file=/.test(url.pathname)
  ) {
    throw fail(502, 'Unexpected video file URL.');
  }

  const r = await hf(url.pathname + url.search);

  const reader = r.body.getReader();
  const chunks = [];

  let total = 0;

  for (;;) {
    const {done, value} = await reader.read();

    if (done) break;

    total += value.length;

    if (total > 25000000) {
      await reader.cancel();

      throw fail(
        413,
        'Video exceeds the 25 MB studio limit.'
      );
    }

    chunks.push(Buffer.from(value));
  }

  const data = Buffer.concat(chunks);

  if (
    data.length < 12 ||
    data.toString('ascii', 4, 8) !== 'ftyp'
  ) {
    throw fail(
      502,
      'Provider did not return a valid MP4.'
    );
  }

  return data;
}

export default async function handler(req, res) {
  try {
    const base =
      env.SUPABASE_URL?.replace(/\/$/, '');

    const key = env.SUPABASE_ANON_KEY;

    const action = new URL(
      req.url,
      'http://localhost'
    ).searchParams.get('action');

    // Configuration

    if (action === 'config') {
      return json(res, 200, {
        configured: !!(
          base && key && env.OWNER_EMAIL
        ),

        image: !!(
          env.CF_ACCOUNT_ID && env.CF_AI_TOKEN
        ),

        video: !!(
          env.HF_TOKEN || env.VIDEO_ENDPOINT
        ),

        reference: !!env.HF_TOKEN,

        movie: !!(
          env.CF_ACCOUNT_ID && env.CF_AI_TOKEN
        ),

        version: 'movie-v8',

        lipSyncConfigured: !!env.HF_TOKEN,

        missingVideo:
          env.HF_TOKEN || env.VIDEO_ENDPOINT
            ? []
            : ['HF_TOKEN']
      });
    }

    if (!base || !key || !env.OWNER_EMAIL) {
      throw fail(
        503,
        'Studio is not configured. Follow the setup guide.'
      );
    }

    let body = {};

    if (req.method === 'POST') {
      if (req.body && typeof req.body === 'object') {
        body = req.body;
      } else {
        let raw = '';

        if (typeof req.body === 'string') {
          raw = req.body;
        } else {
          for await (const chunk of req) {
            raw += chunk;

            if (raw.length > 1500000) {
              throw fail(413, 'Request too large');
            }
          }
        }

        try {
          body = JSON.parse(raw || '{}');
        } catch {
          throw fail(400, 'Invalid JSON');
        }
      }
    }

    if (
      body.aspectRatio !== undefined &&
      ![
        '16:9', '16:9-hd', '9:16', '1:1', 'original'
      ].includes(body.aspectRatio)
    ) {
      throw fail(400, 'Choose a valid output format.');
    }

    const authHeaders = {
      apikey: key,
      'Content-Type': 'application/json'
    };

    // Authentication

    if (
      action === 'login' &&
      req.method === 'POST'
    ) {
      if (
        String(body.email).toLowerCase() !==
        env.OWNER_EMAIL.toLowerCase()
      ) {
        throw fail(403, 'Private studio: owner only.');
      }

      const r = await request(
        base + '/auth/v1/token?grant_type=password',
        {
          method: 'POST',
          headers: authHeaders,

          body: JSON.stringify({
            email: body.email,
            password: body.password
          })
        }
      );

      const s = await r.json();

      return json(res, 200, {
        access_token: s.access_token,
        refresh_token: s.refresh_token
      });
    }

    if (
      action === 'refresh' &&
      req.method === 'POST'
    ) {
      const r = await request(
        base + '/auth/v1/token?grant_type=refresh_token',
        {
          method: 'POST',
          headers: authHeaders,

          body: JSON.stringify({
            refresh_token: body.refresh_token
          })
        }
      );

      const s = await r.json();

      if (
        s.user?.email?.toLowerCase() !==
        env.OWNER_EMAIL.toLowerCase()
      ) {
        throw fail(403, 'Owner only');
      }

      return json(res, 200, {
        access_token: s.access_token,
        refresh_token: s.refresh_token
      });
    }

    const token = req.headers.authorization;

    if (!token?.startsWith('Bearer ')) {
      throw fail(401, 'Please sign in.');
    }

    const h = {
      ...authHeaders,
      Authorization: token
    };

    const user = await (
      await request(
        base + '/auth/v1/user',
        {headers: h}
      )
    ).json();

    if (
      user.email?.toLowerCase() !==
      env.OWNER_EMAIL.toLowerCase()
    ) {
      throw fail(403, 'Owner only');
    }

    const table = base + '/rest/v1/projects';
    const storage = base + '/storage/v1';
    const own = 'user_id=eq.' + user.id;

    const getProjects = async () =>
      await (
        await request(
          table + '?' + own + '&order=created_at.desc',
          {headers: h}
        )
      ).json();

    const signed = async (p, download = false) => {
      const d = await (
        await request(
          storage + '/object/sign/studio/' + p.path,
          {
            method: 'POST',
            headers: h,

            body: JSON.stringify({
              expiresIn: 300
            })
          }
        )
      ).json();

      return storage + d.signedURL + (
        download
          ? '&download=' +
            encodeURIComponent(
              p.id + '.' + ({
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'video/mp4': 'mp4',
                'video/webm': 'webm'
              })[p.mime]
            )
          : ''
      );
    };

    if (
      action === 'list' &&
      req.method === 'GET'
    ) {
      return json(res, 200, await getProjects());
    }

    if (
      ['preview', 'download', 'delete'].includes(action) &&
      req.method === 'POST'
    ) {
      if (!/^[0-9a-f-]{36}$/i.test(body.id || '')) {
        throw fail(400, 'Invalid project');
      }

      const p = (
        await (
          await request(
            table + '?' + own + '&id=eq.' + body.id,
            {headers: h}
          )
        ).json()
      )[0];

      if (!p) {
        throw fail(404, 'Project not found');
      }

      if (action !== 'delete') {
        return json(res, 200, {
          url: await signed(
            p,
            action === 'download'
          )
        });
      }

      await request(
        storage + '/object/studio',
        {
          method: 'DELETE',
          headers: h,

          body: JSON.stringify({
            prefixes: [p.path]
          })
        }
      );

      await request(
        table + '?' + own + '&id=eq.' + p.id,
        {
          method: 'DELETE',
          headers: h
        }
      );

      return json(res, 200, {
        deleted: true
      });
    }

    // V13.1 — Synthetic voice enhancement

    const voice = async (text, speaker) => {
      if (!env.CF_ACCOUNT_ID || !env.CF_AI_TOKEN) {
        throw fail(
          503,
          'Cloudflare voice engine is not configured.'
        );
      }

      const response = await request(
        'https://api.cloudflare.com/client/v4/accounts/' +
        env.CF_ACCOUNT_ID +
        '/ai/run/@cf/deepgram/aura-1',
        {
          method: 'POST',

          headers: {
            Authorization: 'Bearer ' + env.CF_AI_TOKEN,
            'Content-Type': 'application/json'
          },

          body: JSON.stringify({
            text,

            speaker: [
              'angus',
              'orion',
              'asteria',
              'luna'
            ].includes(speaker)
              ? speaker
              : 'angus',

            encoding: 'mp3'
          })
        }
      );

      if (
        !response.headers
          .get('content-type')?.includes('audio/')
      ) {
        throw fail(
          502,
          'Voice provider did not return audio.'
        );
      }

      const audio = Buffer.from(
        await response.arrayBuffer()
      );

      if (
        !audio.length ||
        audio.length > 3000000
      ) {
        throw fail(
          502,
          'Voice provider returned an empty or oversized audio file.'
        );
      }

      // Normalize volume and slow speech to 85%.
      // Do this before measuring duration and subtitles.

      return await prepareClearVoice(audio);
    };

    const prepareVoice = async (
      text,
      speaker,
      seconds,
      effect,
      captionMode,
      subtitles,
      effectAt
    ) => {
      if (!text) {
        return {
          captionTiming: 'none'
        };
      }

      const audio = await voice(text, speaker);

      const duration = await audioDuration(audio);

      const voiceDelay =
        effect === 'bang' && effectAt <= 200
          ? 450
          : 0;

      if (
        duration + voiceDelay / 1000 >
        seconds - 0.10
      ) {
        throw fail(
          400,
          'Voice needs ' +
          (duration + voiceDelay / 1000).toFixed(1) +
          ' seconds. Choose a longer scene or shorten the dialogue. No video GPU was used for this attempt.'
        );
      }

      if (!subtitles) {
        return {
          audio,
          voiceDelay,
          captionTiming: 'off'
        };
      }

      if (captionMode === 'line') {
        return {
          audio,
          voiceDelay,
          subtitle: text,
          captionTiming: 'line'
        };
      }

      let cues = estimatedCues(text, duration);
      let captionTiming = 'estimated';

      if (captionMode !== 'estimated') {
        try {
          const r = await fetch(
            'https://api.cloudflare.com/client/v4/accounts/' +
            env.CF_ACCOUNT_ID +
            '/ai/run/@cf/openai/whisper',
            {
              method: 'POST',

              headers: {
                Authorization:
                  'Bearer ' + env.CF_AI_TOKEN,

                'Content-Type': 'application/json'
              },

              body: JSON.stringify({
                audio: Array.from(audio)
              }),

              signal: AbortSignal.timeout(25000),
              redirect: 'error'
            }
          );

          if (!r.ok) {
            throw Error('Speech timing unavailable');
          }

          const j = await r.json();
          const words = j.result?.words;

          const original = text
            .trim()
            .split(/\s+/)
            .filter(Boolean);

          const normalized = w =>
            w.toLowerCase().replace(/[^a-z0-9]/g, '');

          if (
            Array.isArray(words) &&
            words.length === original.length &&

            words.every((w, i) =>
              typeof w.word === 'string' &&
              normalized(w.word) ===
                normalized(original[i]) &&

              Number.isFinite(w.start) &&
              Number.isFinite(w.end) &&

              w.start >= 0 &&
              w.end > w.start &&
              w.end <= duration + 0.5 &&

              (
                i === 0 ||
                w.start >= words[i - 1].start
              )
            )
          ) {
            cues = words.map((w, i) => ({
              text: original[i],
              start: w.start,
              end: Math.min(duration, w.end)
            }));

            captionTiming = 'speech-recognized';
          }

        } catch {
          // Keep estimated captions if recognition fails.
        }
      }

      return {
        audio,
        voiceDelay,
        cues,
        captionTiming
      };
    };

    const effectMilliseconds = (
      value,
      seconds,
      effect
    ) => {
      const time =
        value === undefined || value === ''
          ? effect === 'bang' ? 0.08 : 1.8
          : Number(value);

      if (
        !Number.isFinite(time) ||
        time < 0 ||
        time >= seconds
      ) {
        throw fail(
          400,
          'Sound effect time must fall within the scene.'
        );
      }

      return Math.round(time * 1000);
    };

    // Audio preview

    if (
      action === 'audio_preview' &&
      req.method === 'POST'
    ) {
      const seconds = Number(body.seconds || 5);
      const effect = String(body.effect || '');

      if (![5, 8].includes(seconds)) {
        throw fail(400, 'Choose 5 or 8 seconds.');
      }

      const dialogue = String(
        body.dialogue || ''
      ).trim();

      if (
        dialogue.length > seconds * 12 ||
        dialogue.split(/\s+/).filter(Boolean).length >
          seconds * 2
      ) {
        throw fail(
          400,
          'Shorten dialogue or choose 8 seconds.'
        );
      }

      if (
        !dialogue &&
        !['bang', 'pen', 'laugh'].includes(effect)
      ) {
        throw fail(
          400,
          'Enter dialogue or select a sound effect.'
        );
      }

      const effectAt = effectMilliseconds(
        body.effectAt,
        seconds,
        effect
      );

      const speech = await prepareVoice(
        dialogue,
        body.speaker,
        seconds,
        effect,
        'line',
        false,
        effectAt
      );

      const audio = await previewAudio({
        ...speech,
        seconds,
        effect,
        effectAt
      });

      return json(res, 200, {
        audio:
          'data:audio/mpeg;base64,' +
          audio.toString('base64')
      });
    }

    // Retrieve private projects

    const ownedMedia = async id => {
      if (!/^[0-9a-f-]{36}$/i.test(id || '')) {
        throw fail(400, 'Choose a saved project.');
      }

      const p = (
        await (
          await request(
            table + '?' + own + '&id=eq.' + id,
            {headers: h}
          )
        ).json()
      )[0];

      if (!p) {
        throw fail(404, 'Scene project not found.');
      }

      if (
        ![
          'image/jpeg',
          'image/png',
          'video/mp4',
          'video/webm'
        ].includes(p.mime) ||

        Number(p.bytes) > 25000000
      ) {
        throw fail(
          400,
          'Unsupported or oversized scene.'
        );
      }

      const data = Buffer.from(
        await (
          await request(
            storage +
            '/object/authenticated/studio/' +
            p.path,

            {headers: h}
          )
        ).arrayBuffer()
      );

      if (
        !data.length ||
        data.length > 25000000
      ) {
        throw fail(
          413,
          'Source is empty or over 25 MB.'
        );
      }

      return {p, data};
    };

    if (
      action === 'reference_frame' &&
      req.method === 'POST'
    ) {
      const at = Number(body.at ?? 3);

      if (
        !Number.isFinite(at) ||
        at < 0 ||
        at > 60
      ) {
        throw fail(
          400,
          'Choose a timestamp between 0 and 60 seconds.'
        );
      }

      const {p, data} = await ownedMedia(body.id);

      const image = await referenceFrame(
        data,
        p.mime,
        at
      );

      return json(res, 200, {
        reference:
          'data:image/jpeg;base64,' +
          image.toString('base64')
      });
    }

    // Save projects

    const save = async (
      data,
      mime,
      kind,
      prompt,
      title,
      extra = {}
    ) => {
      if (
        !data.length ||
        data.length > 25000000
      ) {
        throw fail(
          413,
          'Generated file exceeds the 25 MB studio limit.'
        );
      }

      const id = randomUUID();

      const ext =
        mime === 'image/jpeg'
          ? 'jpg'
          : mime === 'video/mp4'
            ? 'mp4'
            : 'webm';

      const path =
        user.id + '/' + id + '.' + ext;

      await request(
        storage + '/object/studio/' + path,
        {
          method: 'POST',

          headers: {
            ...h,
            'Content-Type': mime
          },

          body: data
        }
      );

      const p = {
        id,

        user_id: user.id,

        title: String(
          title || prompt.slice(0, 60)
        ).slice(0, 100),

        prompt,
        kind,
        path,
        mime,

        bytes: data.length
      };

      try {
        await request(
          table,
          {
            method: 'POST',
            headers: h,
            body: JSON.stringify(p)
          }
        );

      } catch (e) {
        await request(
          storage + '/object/studio',
          {
            method: 'DELETE',
            headers: h,

            body: JSON.stringify({
              prefixes: [path]
            })
          }
        ).catch(() => {});

        throw e;
      }

      return json(res, 201, {
        ...p,
        ...extra
      });
    };

    // V12 Quick Video Editor

    if (
      action === 'quick_edit' &&
      req.method === 'POST'
    ) {
      const {p, data} = await ownedMedia(body.id);

      if (!p.mime?.startsWith('video/')) {
        throw fail(400, 'Choose a saved video.');
      }

      const intro = body.intro === true;

      const introText = intro
        ? String(body.introText || '').trim()
        : '';

      if (
        introText.length > 150 ||
        introText.split(/\s+/).filter(Boolean).length > 25
      ) {
        throw fail(
          400,
          'Keep the introduction under 150 characters and 25 words.'
        );
      }

      let introAudio;
      let introSeconds = 3;

      if (introText) {
        introAudio = await voice(
          introText,

          body.introVoice === 'luna'
            ? 'luna'
            : 'asteria'
        );

        const spoken = await audioDuration(introAudio);

        introSeconds = Math.max(
          3,
          Math.ceil((spoken + 0.8) * 24) / 24
        );

        if (introSeconds > 12) {
          throw fail(
            400,
            'Opening voice is too long. Shorten the POV line.'
          );
        }
      }

      let output;

      if (
        body.targetSeconds !== undefined &&
        body.targetSeconds !== null
      ) {
        const target = Number(body.targetSeconds);

        if (
          !Number.isInteger(target) ||
          target < 10 ||
          target > 60
        ) {
          throw fail(
            400,
            'Choose 10–60 whole seconds.'
          );
        }

        const extra = body.extraClips ?? [];

        if (
          !Array.isArray(extra) ||
          extra.length > 7 ||
          new Set([body.id, ...extra]).size !==
            extra.length + 1
        ) {
          throw fail(
            400,
            'Choose up to eight different saved videos.'
          );
        }

        const clips = [data];

        let total = data.length;

        for (const id of extra) {
          const media = await ownedMedia(id);

          if (!media.p.mime?.startsWith('video/')) {
            throw fail(
              400,
              'Choose saved videos only.'
            );
          }

          total += media.data.length;

          if (total > 80000000) {
            throw fail(
              413,
              'Selected clips exceed 80 MB combined.'
            );
          }

          clips.push(media.data);
        }

        output = await renderTimedMovie(
          clips,
          {
            preset: body.preset,
            aspectRatio: body.aspectRatio,
            targetSeconds: target,

            intro,
            introText,
            introAudio,
            introSeconds,

            stripOutro: body.stripOutro === true,
            satire: body.satire === true
          }
        );

      } else {
        output = await quickEdit(
          data,
          {
            preset: body.preset,
            aspectRatio: body.aspectRatio,
            start: body.start,
            end: body.end,

            intro,
            introText,
            introAudio,
            introSeconds
          }
        );
      }

      return await save(
        output,
        'video/mp4',
        'video',

        p.prompt || 'Edited existing video',
        p.title + ' - Edited'
      );
    }

    // Experimental lip sync

    if (
      action === 'lip_sync' &&
      req.method === 'POST'
    ) {
      if (!env.HF_TOKEN) {
        throw fail(
          503,
          'Hugging Face token is not configured.'
        );
      }

      if (
        body.consent !== true ||
        body.singleSpeaker !== true
      ) {
        throw fail(
          400,
          'Confirm the public upload and that one speaking face is clearly visible.'
        );
      }

      const seconds = Number(body.seconds);

      if (![5, 8].includes(seconds)) {
        throw fail(
          400,
          'Choose the original 5 or 8 second scene length, excluding its outro.'
        );
      }

      const {p, data} = await ownedMedia(body.id);

      if (
        p.kind !== 'video' ||
        p.mime !== 'video/mp4'
      ) {
        throw fail(
          400,
          'Choose a saved MP4 close-up with speech.'
        );
      }

      const tracks = await splitForLipSync(
        data,
        seconds
      );

      const synced = await lipSync(
        tracks.video,
        tracks.audio,
        env.HF_TOKEN
      );

      const result = await renderMovie(
        [
          {
            data: synced,
            mime: 'video/mp4',
            seconds,
            audio: tracks.audio
          }
        ],
        {
          satire: true,
          aspectRatio: body.aspectRatio
        }
      );

      return await save(
        result,

        'video/mp4',
        'video',

        'Experimental LatentSync result from ' + p.id,
        body.title || p.title + ' - Lip sync',

        {
          lipSync: 'provider-result-unverified'
        }
      );
    }

    // V13 Film Director assembly

    if (
      action === 'movie' &&
      req.method === 'POST'
    ) {
      if (!env.CF_ACCOUNT_ID || !env.CF_AI_TOKEN) {
        throw fail(
          503,
          'Cloudflare is not configured.'
        );
      }

      if (
        !Array.isArray(body.scenes) ||
        body.scenes.length < 1 ||
        body.scenes.length > 8
      ) {
        throw fail(400, 'Choose 1–8 scenes.');
      }

      if (
        body.scenes.reduce(
          (sum, s) => sum + Number(s.seconds),
          0
        ) > 60
      ) {
        throw fail(
          400,
          'Maximum total movie length is 60 seconds.'
        );
      }

      const scenes = await Promise.all(
        body.scenes.map(async s => {
          if (
            !/^[0-9a-f-]{36}$/i.test(s.id || '')
          ) {
            throw fail(
              400,
              'Choose a saved project.'
            );
          }

          const seconds = Number(s.seconds);

          if (
            !Number.isFinite(seconds) ||
            seconds < 1 ||
            seconds > 15 ||
            !Number.isInteger(seconds * 2)
          ) {
            throw fail(
              400,
              'Select 1–15 seconds in half-second steps.'
            );
          }

          const text = String(s.dialogue || '').trim();

          if (
            text.length > 180 ||
            text.length > seconds * 13 ||

            text.split(/\s+/).filter(Boolean).length >
              seconds * 2
          ) {
            throw fail(
              400,
              'Dialogue is too long for the selected scene duration.'
            );
          }

          const {p, data} = await ownedMedia(s.id);

          const startAt = Number(s.startAt ?? 0);

          if (
            !Number.isFinite(startAt) ||
            startAt < 0 ||
            startAt > 60
          ) {
            throw fail(
              400,
              'Scene start must be 0–60 seconds.'
            );
          }

          const effect = String(s.effect || '');

          const effectAt = effect
            ? effectMilliseconds(
                s.effectAt,
                seconds,
                effect
              )
            : 0;

          const speech = await prepareVoice(
            text,
            s.speaker,
            seconds,
            effect,
            body.captionMode,
            body.subtitles !== false,
            effectAt
          );

          return {
            data,
            mime: p.mime,
            seconds,

            ...speech,

            startAt,

            motion:
              s.motion === 'loop'
                ? 'loop'
                : 'freeze',

            effect,
            effectAt
          };
        })
      );

      const data = await renderMovie(
        scenes,
        {
          music: !!body.music,
          satire: !!body.satire,
          aspectRatio: body.aspectRatio,

          transition:
            body.transition === 'fade'
              ? 'fade'
              : 'cut'
        }
      );

      return await save(
        data,

        'video/mp4',
        'video',

        'Movie assembled from saved scenes',
        body.title || 'Young Tee movie',

        {
          captionTiming:
            scenes.some(
              s => s.captionTiming === 'estimated'
            )
              ? 'estimated'
              : scenes.some(
                  s =>
                    s.captionTiming === 'speech-recognized'
                )
                ? 'speech-recognized'
                : 'none'
        }
      );
    }

    // Generate images, cartoons and AI video

    if (
      action === 'generate' &&
      req.method === 'POST'
    ) {
      const kind = body.kind;

      const prompt = String(
        body.prompt || ''
      ).trim();

      if (
        !['image', 'cartoon', 'video'].includes(kind) ||
        !prompt ||
        prompt.length > 1500
      ) {
        throw fail(
          400,
          'Choose a mode and enter 1–1500 characters.'
        );
      }

      let data;
      let mime;
      let captionTiming;

      if (kind === 'video') {
        if (body.reference && !env.HF_TOKEN) {
          throw fail(
            503,
            'Reference animation requires Hugging Face.'
          );
        }

        if (env.HF_TOKEN) {
          const seconds = Number(body.seconds || 5);

          if (![5, 8].includes(seconds)) {
            throw fail(
              400,
              'Choose 5 or 8 seconds.'
            );
          }

          const dialogue = String(
            body.dialogue || ''
          ).trim();

          if (
            dialogue.length > seconds * 12 ||

            dialogue.split(/\s+/).filter(Boolean).length >
              seconds * 2
          ) {
            throw fail(
              400,
              'Shorten the dialogue or choose an 8-second clip.'
            );
          }

          const effect = String(body.effect || '');

          const effectAt = effectMilliseconds(
            body.effectAt,
            seconds,
            effect
          );

          // V13.1: process speech first.
          // Avoid spending video quota on dialogue
          // that does not fit inside the scene.

          const speech = await prepareVoice(
            dialogue,
            body.speaker,
            seconds,
            effect,
            body.captionMode,
            body.subtitles !== false,
            effectAt
          );

          captionTiming = speech.captionTiming;

          const clip = await hfVideo(
            prompt,
            seconds,
            body.reference,
            body.aspectRatio
          );

          data = await renderMovie(
            [
              {
                data: clip,
                mime: 'video/mp4',
                seconds,

                ...speech,

                effect,
                effectAt
              }
            ],
            {
              satire: !!body.satire,
              aspectRatio: body.aspectRatio
            }
          );

          mime = 'video/mp4';

        } else {
          if (!env.VIDEO_ENDPOINT) {
            throw fail(
              503,
              'Video engine is not connected. See setup guide.'
            );
          }

          if (
            body.aspectRatio &&
            body.aspectRatio !== 'original'
          ) {
            throw fail(
              400,
              'Aspect ratio selection requires the Hugging Face video engine.'
            );
          }

          const r = await request(
            env.VIDEO_ENDPOINT,
            {
              method: 'POST',

              headers: {
                'Content-Type': 'application/json',

                Authorization:
                  'Bearer ' + (env.VIDEO_TOKEN || '')
              },

              body: JSON.stringify({
                prompt
              })
            }
          );

          mime = r.headers
            .get('content-type')?.split(';')[0];

          if (
            !['video/mp4', 'video/webm'].includes(mime)
          ) {
            throw fail(
              502,
              'Video engine did not return a video.'
            );
          }

          data = Buffer.from(
            await r.arrayBuffer()
          );
        }

      } else {
        if (!env.CF_ACCOUNT_ID || !env.CF_AI_TOKEN) {
          throw fail(
            503,
            'Image engine is not connected.'
          );
        }

        const r = await request(
          'https://api.cloudflare.com/client/v4/accounts/' +
          env.CF_ACCOUNT_ID +
          '/ai/run/@cf/black-forest-labs/flux-1-schnell',
          {
            method: 'POST',

            headers: {
              Authorization:
                'Bearer ' + env.CF_AI_TOKEN,

              'Content-Type': 'application/json'
            },

            body: JSON.stringify({
              prompt:
                kind === 'cartoon'
                  ? 'Original colorful animated cartoon illustration, expressive characters, clean shapes, ' +
                    prompt
                  : prompt,

              steps: 4
            })
          }
        );

        const j = await r.json();

        if (!j.result?.image) {
          throw fail(
            502,
            'Image engine returned no image.'
          );
        }

        data = Buffer.from(
          j.result.image,
          'base64'
        );

        mime = 'image/jpeg';
      }

      return await save(
        data,
        mime,
        kind,
        prompt,
        body.title,

        {captionTiming}
      );
    }

    throw fail(404, 'Unknown action');

  } catch (e) {
    return json(
      res,
      e.status || 500,
      {
        error: e.status
          ? e.message
          : 'Request failed or timed out. Check service availability.'
      }
    );
  }
}
