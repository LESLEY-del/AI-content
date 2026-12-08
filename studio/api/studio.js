
import { randomUUID } from 'node:crypto';

const env = process.env;

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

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

// HUGGING FACE VIDEO ENGINE

const HF_ORIGIN =
  'https://lightricks-ltx-video-distilled.hf.space';

async function hfVideo(prompt) {
  const signal = AbortSignal.timeout(230000);

  const headers = {
    Authorization: 'Bearer ' + env.HF_TOKEN,
    'Content-Type': 'application/json'
  };

  async function hf(path, options = {}) {
    const r = await fetch(HF_ORIGIN + path, {
      ...options,
      headers,
      signal,
      redirect: 'error'
    });

    if (!r.ok) {
      throw fail(
        r.status === 429 ? 429 : 502,
        'Hugging Face returned ' + r.status +
        '. Check token, queue and free GPU quota.'
      );
    }

    return r;
  }

  const endpoint = '/gradio_api/call/text_to_video';

  const job = await (
    await hf(endpoint, {
      method: 'POST',
      body: JSON.stringify({
        data: [
          prompt,
          'blurry, distorted, jittery',
          null,
          null,
          512,
          704,
          'text-to-video',
          2,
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

  const result = await hf(endpoint + '/' + job.event_id);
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
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart())
        .join('\n');

      output = JSON.parse(raw);
    }
  }

  const video = output?.[0]?.video || output?.[0];

  if (!video?.url && !video?.path) {
    throw fail(502, 'Video provider returned no video file.');
  }

  const url = new URL(
    video.url || ('/gradio_api/file=' + video.path),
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
    const { done, value } = await reader.read();

    if (done) break;

    total += value.length;

    if (total > 25000000) {
      await reader.cancel();
      throw fail(413, 'Video exceeds the 25 MB studio limit.');
    }

    chunks.push(Buffer.from(value));
  }

  const data = Buffer.concat(chunks);

  if (
    data.length < 12 ||
    data.toString('ascii', 4, 8) !== 'ftyp'
  ) {
    throw fail(502, 'Provider did not return a valid MP4.');
  }

  return data;
}

// MAIN STUDIO API

export default async function handler(req, res) {
  try {
    const base = env.SUPABASE_URL?.replace(/\/$/, '');
    const key = env.SUPABASE_ANON_KEY;

    const action = new URL(
      req.url,
      'http://localhost'
    ).searchParams.get('action');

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
        )
      });
    }

    if (!base || !key || !env.OWNER_EMAIL) {
      throw fail(503, 'Studio is not configured.');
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

            if (raw.length > 16000) {
              throw fail(413, 'Request too large.');
            }
          }
        }

        try {
          body = JSON.parse(raw || '{}');
        } catch {
          throw fail(400, 'Invalid JSON.');
        }
      }
    }

    const authHeaders = {
      apikey: key,
      'Content-Type': 'application/json'
    };

    // LOGIN

    if (action === 'login' && req.method === 'POST') {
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

    // REFRESH SESSION

    if (action === 'refresh' && req.method === 'POST') {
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
        throw fail(403, 'Owner only.');
      }

      return json(res, 200, {
        access_token: s.access_token,
        refresh_token: s.refresh_token
      });
    }

    // VERIFY PRIVATE USER

    const token = req.headers.authorization;

    if (!token?.startsWith('Bearer ')) {
      throw fail(401, 'Please sign in.');
    }

    const h = {
      ...authHeaders,
      Authorization: token
    };

    const user = await (
      await request(base + '/auth/v1/user', {
        headers: h
      })
    ).json();

    if (
      user.email?.toLowerCase() !==
      env.OWNER_EMAIL.toLowerCase()
    ) {
      throw fail(403, 'Owner only.');
    }

    const table = base + '/rest/v1/projects';
    const storage = base + '/storage/v1';
    const own = 'user_id=eq.' + user.id;

    const getProjects = async () =>
      await (
        await request(
          table + '?' + own + '&order=created_at.desc',
          { headers: h }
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

      const extensions = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'video/mp4': 'mp4',
        'video/webm': 'webm'
      };

      return storage + d.signedURL +
        (
          download
            ? '&download=' + encodeURIComponent(
                p.id + '.' + extensions[p.mime]
              )
            : ''
        );
    };

    // PROJECT LIBRARY

    if (action === 'list' && req.method === 'GET') {
      return json(res, 200, await getProjects());
    }

    // PREVIEW, DOWNLOAD AND DELETE

    if (
      ['preview', 'download', 'delete'].includes(action) &&
      req.method === 'POST'
    ) {
      if (!/^[0-9a-f-]{36}$/i.test(body.id || '')) {
        throw fail(400, 'Invalid project.');
      }

      const p = (
        await (
          await request(
            table + '?' + own + '&id=eq.' + body.id,
            { headers: h }
          )
        ).json()
      )[0];

      if (!p) {
        throw fail(404, 'Project not found.');
      }

      if (action !== 'delete') {
        return json(res, 200, {
          url: await signed(p, action === 'download')
        });
      }

      await request(storage + '/object/studio', {
        method: 'DELETE',
        headers: h,
        body: JSON.stringify({
          prefixes: [p.path]
        })
      });

      await request(
        table + '?' + own + '&id=eq.' + p.id,
        {
          method: 'DELETE',
          headers: h
        }
      );

      return json(res, 200, { deleted: true });
    }

    // GENERATE MEDIA

    if (action === 'generate' && req.method === 'POST') {
      const kind = body.kind;
      const prompt = String(body.prompt || '').trim();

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

      if (kind === 'video') {

        // HUGGING FACE VIDEO

        if (env.HF_TOKEN) {
          data = await hfVideo(prompt);
          mime = 'video/mp4';
        } else {

          // OPTIONAL CUSTOM VIDEO PROVIDER

          if (!env.VIDEO_ENDPOINT) {
            throw fail(503, 'Video engine is not connected.');
          }

          const r = await request(env.VIDEO_ENDPOINT, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + (env.VIDEO_TOKEN || '')
            },
            body: JSON.stringify({ prompt })
          });

          mime = r.headers
            .get('content-type')?.split(';')[0];

          if (!['video/mp4', 'video/webm'].includes(mime)) {
            throw fail(502, 'Video engine did not return a video.');
          }

          data = Buffer.from(await r.arrayBuffer());
        }

      } else {

        // CLOUDFLARE IMAGE AND CARTOON GENERATION

        if (!env.CF_ACCOUNT_ID || !env.CF_AI_TOKEN) {
          throw fail(503, 'Image engine is not connected.');
        }

        const r = await request(
          'https://api.cloudflare.com/client/v4/accounts/' +
          env.CF_ACCOUNT_ID +
          '/ai/run/@cf/black-forest-labs/flux-1-schnell',
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer ' + env.CF_AI_TOKEN,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              prompt: kind === 'cartoon'
                ? 'Original colorful animated cartoon illustration, expressive characters, clean shapes, ' + prompt
                : prompt,
              steps: 4
            })
          }
        );

        const j = await r.json();

        if (!j.result?.image) {
          throw fail(502, 'Image engine returned no image.');
        }

        data = Buffer.from(j.result.image, 'base64');
        mime = 'image/jpeg';
      }

      // SAVE GENERATED MEDIA

      if (!data.length || data.length > 25000000) {
        throw fail(413, 'Generated file exceeds the 25 MB studio limit.');
      }

      const id = randomUUID();

      const ext = mime === 'image/jpeg'
        ? 'jpg'
        : mime === 'video/mp4'
          ? 'mp4'
          : 'webm';

      const path = user.id + '/' + id + '.' + ext;

      await request(storage + '/object/studio/' + path, {
        method: 'POST',
        headers: {
          ...h,
          'Content-Type': mime
        },
        body: data
      });

      const p = {
        id,
        user_id: user.id,
        title: String(
          body.title || prompt.slice(0, 60)
        ).slice(0, 100),
        prompt,
        kind,
        path,
        mime,
        bytes: data.length
      };

      try {
        await request(table, {
          method: 'POST',
          headers: h,
          body: JSON.stringify(p)
        });
      } catch (e) {
        await request(storage + '/object/studio', {
          method: 'DELETE',
          headers: h,
          body: JSON.stringify({
            prefixes: [path]
          })
        }).catch(() => {});

        throw e;
      }

      return json(res, 201, p);
    }

    throw fail(404, 'Unknown action.');

  } catch (e) {
    return json(res, e.status || 500, {
      error: e.status
        ? e.message
        : 'Request failed or timed out. Check service availability.'
    });
  }
}
