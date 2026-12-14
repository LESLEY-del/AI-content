
import { renderMovie } from '../lib/movie.mjs';
import { randomUUID } from 'node:crypto';

const env = process.env;

const fail = (status, message) =>
  Object.assign(
    new Error(message),
    { status }
  );

const json = (res, status, value) => {

  res.statusCode = status;

  res.setHeader(
    'Content-Type',
    'application/json'
  );

  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  res.end(JSON.stringify(value));
};

async function request(url, options = {}) {

  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(85000),
    redirect: 'error'
  });

  if (!response.ok) {

    throw fail(
      response.status === 429
        ? 429
        : response.status === 401
          ? 401
          : 502,

      'Service returned ' +
      response.status +
      '. Check configuration or free quota.'
    );
  }

  return response;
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
    '16:9': [448,768],
    '9:16': [768,448],
    '1:1': [512,512]
  })[aspectRatio] || [512,704];

  const signal =
    AbortSignal.timeout(180000);

  const headers = {
    Authorization: 'Bearer ' + env.HF_TOKEN,
    'Content-Type': 'application/json'
  };

  async function hf(path, options = {}) {

    const response = await fetch(
      HF_ORIGIN + path,
      {
        ...options,
        headers,
        signal,
        redirect: 'error'
      }
    );

    if (!response.ok) {

      throw fail(
        response.status === 429 ? 429 : 502,

        'Hugging Face returned ' +
        response.status +
        '. Check token, queue and free GPU quota.'
      );
    }

    return response;
  }

  let image = null;

  if (reference) {

    const match =
      /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/
        .exec(reference);

    if (
      !match ||
      reference.length > 1340000
    ) {

      throw fail(
        400,
        'Reference must be a JPEG image under 1 MB.'
      );
    }

    const bytes = Buffer.from(
      match[1],
      'base64'
    );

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
      new Blob(
        [bytes],
        { type: 'image/jpeg' }
      ),
      'reference.jpg'
    );

    const upload = await fetch(
      HF_ORIGIN + '/gradio_api/upload',
      {
        method: 'POST',

        headers: {
          Authorization:
            'Bearer ' + env.HF_TOKEN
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

      meta: {
        _type: 'gradio.FileData'
      }
    };
  }

  const endpoint =
    '/gradio_api/call/' +
    (
      image
        ? 'image_to_video'
        : 'text_to_video'
    );

  const job = await (
    await hf(endpoint, {
      method: 'POST',

      body: JSON.stringify({
        data: [
          prompt,
          'blurry, distorted, jittery',
          image,
          null,
          height,
          width,

          image
            ? 'image-to-video'
            : 'text-to-video',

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

  if (
    !/^[a-zA-Z0-9_-]{1,100}$/
      .test(job.event_id || '')
  ) {

    throw fail(
      502,
      'Video provider returned no job ID.'
    );
  }

  const result = await hf(
    endpoint + '/' + job.event_id
  );

  const stream = await result.text();

  let output;

  for (
    const block of stream.split(/\r?\n\r?\n/)
  ) {

    const event =
      block.match(/^event:\s*(.+)$/m)?.[1]?.trim();

    if (event === 'error') {

      throw fail(
        502,
        'Video generation failed at Hugging Face. Check the Space and free GPU quota.'
      );
    }

    if (event === 'complete') {

      const raw = block
        .split(/\r?\n/)
        .filter(line =>
          line.startsWith('data:')
        )
        .map(line =>
          line.slice(5).trimStart()
        )
        .join('\n');

      output = JSON.parse(raw);
    }
  }

  const video =
    output?.[0]?.video || output?.[0];

  if (!video?.url && !video?.path) {

    throw fail(
      502,
      'Video provider returned no video file.'
    );
  }

  const url = new URL(
    video.url ||
    (
      '/gradio_api/file=' + video.path
    ),
    HF_ORIGIN
  );

  if (
    url.origin !== HF_ORIGIN ||
    !/^\/(?:gradio_api\/)?file=/
      .test(url.pathname)
  ) {

    throw fail(
      502,
      'Unexpected video file URL.'
    );
  }

  const response = await hf(
    url.pathname + url.search
  );

  const reader =
    response.body.getReader();

  const chunks = [];
  let total = 0;

  for (;;) {

    const { done, value } =
      await reader.read();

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

    const key =
      env.SUPABASE_ANON_KEY;

    const action = new URL(
      req.url,
      'http://localhost'
    ).searchParams.get('action');

    // Studio configuration

    if (action === 'config') {

      return json(res, 200, {

        configured: !!(
          base &&
          key &&
          env.OWNER_EMAIL
        ),

        image: !!(
          env.CF_ACCOUNT_ID &&
          env.CF_AI_TOKEN
        ),

        video: !!(
          env.HF_TOKEN ||
          env.VIDEO_ENDPOINT
        ),

        reference: !!env.HF_TOKEN,

        movie: !!(
          env.CF_ACCOUNT_ID &&
          env.CF_AI_TOKEN
        ),

        version: 'movie-v5',

        missingVideo:
          env.HF_TOKEN || env.VIDEO_ENDPOINT
            ? []
            : ['HF_TOKEN']
      });
    }

    if (
      !base ||
      !key ||
      !env.OWNER_EMAIL
    ) {

      throw fail(
        503,
        'Studio is not configured. Check environment variables.'
      );
    }

    let body = {};

    if (req.method === 'POST') {

      if (
        req.body &&
        typeof req.body === 'object'
      ) {

        body = req.body;

      } else {

        let raw = '';

        if (typeof req.body === 'string') {

          raw = req.body;

        } else {

          for await (const chunk of req) {

            raw += chunk;

            if (raw.length > 1500000) {

              throw fail(
                413,
                'Request too large.'
              );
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

    if (
      body.aspectRatio !== undefined &&
      ![
        '16:9',
        '9:16',
        '1:1',
        'original'
      ].includes(body.aspectRatio)
    ) {

      throw fail(
        400,
        'Choose a valid output format.'
      );
    }

    const authHeaders = {
      apikey: key,
      'Content-Type': 'application/json'
    };

    // Private owner login

    if (
      action === 'login' &&
      req.method === 'POST'
    ) {

      if (
        String(body.email).toLowerCase() !==
        env.OWNER_EMAIL.toLowerCase()
      ) {

        throw fail(
          403,
          'Private studio: owner only.'
        );
      }

      const response = await request(
        base +
        '/auth/v1/token?grant_type=password',
        {
          method: 'POST',
          headers: authHeaders,

          body: JSON.stringify({
            email: body.email,
            password: body.password
          })
        }
      );

      const session = await response.json();

      return json(res, 200, {

        access_token:
          session.access_token,

        refresh_token:
          session.refresh_token
      });
    }

    // Refresh session

    if (
      action === 'refresh' &&
      req.method === 'POST'
    ) {

      const response = await request(
        base +
        '/auth/v1/token?grant_type=refresh_token',
        {
          method: 'POST',
          headers: authHeaders,

          body: JSON.stringify({
            refresh_token:
              body.refresh_token
          })
        }
      );

      const session = await response.json();

      if (
        session.user?.email?.toLowerCase() !==
        env.OWNER_EMAIL.toLowerCase()
      ) {

        throw fail(403, 'Owner only.');
      }

      return json(res, 200, {

        access_token:
          session.access_token,

        refresh_token:
          session.refresh_token
      });
    }

    // Verify authenticated owner

    const token =
      req.headers.authorization;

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
        { headers: h }
      )
    ).json();

    if (
      user.email?.toLowerCase() !==
      env.OWNER_EMAIL.toLowerCase()
    ) {

      throw fail(403, 'Owner only.');
    }

    const table =
      base + '/rest/v1/projects';

    const storage =
      base + '/storage/v1';

    const own =
      'user_id=eq.' + user.id;

    const getProjects = async () => {

      const response = await request(
        table + '?' + own +
        '&order=created_at.desc',
        { headers: h }
      );

      return response.json();
    };

    // Signed preview and download links

    const signed = async (
      project,
      download = false
    ) => {

      const response = await request(
        storage +
        '/object/sign/studio/' +
        project.path,
        {
          method: 'POST',
          headers: h,

          body: JSON.stringify({
            expiresIn: 300
          })
        }
      );

      const data = await response.json();

      const extensions = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'video/mp4': 'mp4',
        'video/webm': 'webm'
      };

      return storage + data.signedURL +
        (
          download
            ? '&download=' +
              encodeURIComponent(
                project.id + '.' +
                extensions[project.mime]
              )
            : ''
        );
    };

    // Project list

    if (
      action === 'list' &&
      req.method === 'GET'
    ) {

      return json(
        res,
        200,
        await getProjects()
      );
    }

    // Preview, download and delete

    if (
      ['preview','download','delete']
        .includes(action) &&
      req.method === 'POST'
    ) {

      if (
        !/^[0-9a-f-]{36}$/i.test(body.id || '')
      ) {

        throw fail(400, 'Invalid project.');
      }

      const projects = await (
        await request(
          table + '?' + own +
          '&id=eq.' + body.id,
          { headers: h }
        )
      ).json();

      const project = projects[0];

      if (!project) {

        throw fail(
          404,
          'Project not found.'
        );
      }

      if (action !== 'delete') {

        return json(res, 200, {

          url: await signed(
            project,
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
            prefixes: [project.path]
          })
        }
      );

      await request(
        table + '?' + own +
        '&id=eq.' + project.id,

        {
          method: 'DELETE',
          headers: h
        }
      );

      return json(res, 200, {
        deleted: true
      });
    }

    // Save generated project

    const save = async (
      data,
      mime,
      kind,
      prompt,
      title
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

      const project = {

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

        await request(table, {

          method: 'POST',
          headers: h,

          body: JSON.stringify(project)
        });

      } catch (error) {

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

        throw error;
      }

      return json(res, 201, project);
    };

    // Movie Maker

    if (
      action === 'movie' &&
      req.method === 'POST'
    ) {

      if (
        !env.CF_ACCOUNT_ID ||
        !env.CF_AI_TOKEN
      ) {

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

        throw fail(
          400,
          'Choose 1–8 scenes.'
        );
      }

      const totalSeconds =
        body.scenes.reduce(
          (sum, scene) =>
            sum + Number(scene.seconds),

          0
        );

      if (totalSeconds > 60) {

        throw fail(
          400,
          'Maximum movie length is 60 seconds.'
        );
      }

      const scenes = await Promise.all(

        body.scenes.map(async scene => {

          if (
            !/^[0-9a-f-]{36}$/i
              .test(scene.id || '')
          ) {

            throw fail(
              400,
              'Choose a saved project.'
            );
          }

          const seconds =
            Number(scene.seconds);

          if (
            ![5,10,15].includes(seconds)
          ) {

            throw fail(
              400,
              'Select 5, 10 or 15 seconds.'
            );
          }

          const text = String(
            scene.dialogue || ''
          ).trim();

          if (
            text.length > 180 ||
            text.length > seconds * 13
          ) {

            throw fail(
              400,
              'Dialogue is too long for the selected scene duration.'
            );
          }

          const projects = await (
            await request(
              table + '?' + own +
              '&id=eq.' + scene.id,

              { headers: h }
            )
          ).json();

          const project = projects[0];

          if (!project) {

            throw fail(
              404,
              'Scene project not found.'
            );
          }

          const source = await request(
            storage +
            '/object/authenticated/studio/' +
            project.path,

            { headers: h }
          );

          const data = Buffer.from(
            await source.arrayBuffer()
          );

          let audio;

          if (text) {

            const speaker =
              [
                'angus',
                'orion',
                'asteria',
                'luna'
              ].includes(scene.speaker)

                ? scene.speaker
                : 'angus';

            const response = await request(

              'https://api.cloudflare.com/client/v4/accounts/' +
              env.CF_ACCOUNT_ID +
              '/ai/run/@cf/deepgram/aura-1',

              {
                method: 'POST',

                headers: {

                  Authorization:
                    'Bearer ' + env.CF_AI_TOKEN,

                  'Content-Type':
                    'application/json'
                },

                body: JSON.stringify({

                  text,
                  speaker,
                  encoding: 'mp3'
                })
              }
            );

            if (
              !response.headers
                .get('content-type')
                ?.includes('audio/')
            ) {

              throw fail(
                502,
                'Voice provider did not return audio.'
              );
            }

            audio = Buffer.from(
              await response.arrayBuffer()
            );
          }

          return {

            data,

            mime: project.mime,

            seconds,

            audio,

            subtitle:
              body.subtitles === false
                ? ''
                : text,

            effect:
              String(scene.effect || '')
          };
        })
      );

      const data = await renderMovie(
        scenes,
        {
          music: !!body.music,
          satire: !!body.satire,
          aspectRatio: body.aspectRatio
        }
      );

      return await save(
        data,
        'video/mp4',
        'video',
        'Movie assembled from saved scenes',
        body.title || 'Young Tee movie'
      );
    }

    // Image, cartoon and video generation

    if (
      action === 'generate' &&
      req.method === 'POST'
    ) {

      const kind = body.kind;

      const prompt = String(
        body.prompt || ''
      ).trim();

      if (
        !['image','cartoon','video']
          .includes(kind) ||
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

      // AI video

      if (kind === 'video') {

        if (
          body.reference &&
          !env.HF_TOKEN
        ) {

          throw fail(
            503,
            'Reference animation requires Hugging Face.'
          );
        }

        if (env.HF_TOKEN) {

          const seconds = Number(
            body.seconds || 5
          );

          if (
            ![5,8].includes(seconds)
          ) {

            throw fail(
              400,
              'Choose 5 or 8 seconds.'
            );
          }

          const clip = await hfVideo(
            prompt,
            seconds,
            body.reference,
            body.aspectRatio
          );

          data = await renderMovie(

            [{
              data: clip,
              mime: 'video/mp4',
              seconds
            }],

            {
              satire: !!body.satire,

              aspectRatio:
                body.aspectRatio
            }
          );

          mime = 'video/mp4';

        } else {

          if (!env.VIDEO_ENDPOINT) {

            throw fail(
              503,
              'Video engine is not connected.'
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

          const response = await request(

            env.VIDEO_ENDPOINT,

            {
              method: 'POST',

              headers: {

                'Content-Type':
                  'application/json',

                Authorization:
                  'Bearer ' +
                  (env.VIDEO_TOKEN || '')
              },

              body: JSON.stringify({
                prompt
              })
            }
          );

          mime = response.headers
            .get('content-type')
            ?.split(';')[0];

          if (
            !['video/mp4','video/webm']
              .includes(mime)
          ) {

            throw fail(
              502,
              'Video engine did not return a video.'
            );
          }

          data = Buffer.from(
            await response.arrayBuffer()
          );
        }

      } else {

        // Cloudflare images and cartoons

        if (
          !env.CF_ACCOUNT_ID ||
          !env.CF_AI_TOKEN
        ) {

          throw fail(
            503,
            'Image engine is not connected.'
          );
        }

        const response = await request(

          'https://api.cloudflare.com/client/v4/accounts/' +
          env.CF_ACCOUNT_ID +
          '/ai/run/@cf/black-forest-labs/flux-1-schnell',

          {
            method: 'POST',

            headers: {

              Authorization:
                'Bearer ' + env.CF_AI_TOKEN,

              'Content-Type':
                'application/json'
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

        const result = await response.json();

        if (!result.result?.image) {

          throw fail(
            502,
            'Image engine returned no image.'
          );
        }

        data = Buffer.from(
          result.result.image,
          'base64'
        );

        mime = 'image/jpeg';
      }

      return await save(
        data,
        mime,
        kind,
        prompt,
        body.title
      );
    }

    throw fail(
      404,
      'Unknown action.'
    );

  } catch (error) {

    return json(
      res,

      error.status || 500,

      {
        error:
          error.status
            ? error.message

            : 'Request failed or timed out. Check service availability.'
      }
    );
  }
}
