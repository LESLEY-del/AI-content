const ORIGIN = 'https://fffiloni-latentsync.hf.space';

const fail = (status, message) =>
  Object.assign(new Error(message), { status });

export async function lipSync(video, audio, token) {
  if (!token) {
    throw fail(503, 'Add HF_TOKEN before attempting lip synchronization.');
  }

  const signal = AbortSignal.timeout(230000);

  async function call(path, options = {}) {
    let r;

    try {
      r = await fetch(ORIGIN + path, {
        ...options,
        signal,
        redirect: 'error',
        headers: {
          Authorization: 'Bearer ' + token,
          ...options.headers
        }
      });
    } catch {
      throw fail(
        502,
        'Lip-sync provider unavailable or timed out; original video was kept.'
      );
    }

    if (!r.ok) {
      throw fail(
        r.status === 429 ? 429 : 502,
        'Lip-sync provider returned ' + r.status +
        '. Check daily GPU quota or try later. Original video was kept.'
      );
    }

    return r;
  }

  const info = await (await call('/gradio_api/info')).json();

  const endpoint = '/generate_lip_sync_video';

  if (!info.named_endpoints?.[endpoint]) {
    throw fail(
      503,
      'LatentSync API has changed or is unavailable. No media sent.'
    );
  }

  async function upload(data, name, type) {
    const form = new FormData();

    form.append('files', new Blob([data], { type }), name);

    const paths = await (
      await call('/gradio_api/upload', {
        method: 'POST',
        body: form
      })
    ).json();

    if (
      typeof paths?.[0] !== 'string' ||
      !paths[0].startsWith('/')
    ) {
      throw fail(502, 'Lip-sync upload returned no file.');
    }

    return {
      path: paths[0],
      meta: { _type: 'gradio.FileData' }
    };
  }

  const v = await upload(video, 'scene.mp4', 'video/mp4');
  const a = await upload(audio, 'voice.wav', 'audio/wav');

  const path = '/gradio_api/call' + endpoint;

  const { event_id } = await (
    await call(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        data: [{ video: v, subtitles: null }, a]
      })
    })
  ).json();

  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(event_id || '')) {
    throw fail(502, 'Lip-sync provider returned no job ID.');
  }

  const stream = await (
    await call(path + '/' + event_id)
  ).text();

  let output;

  for (const block of stream.split(/\r?\n\r?\n/)) {
    const event = block.match(/^event:\s*(.+)$/m)?.[1]?.trim();

    if (event === 'error') {
      throw fail(
        502,
        'Lip-sync model failed or free GPU quota was exhausted. Original video was kept.'
      );
    }

    if (event === 'complete') {
      output = JSON.parse(
        block.split(/\r?\n/)
          .filter(l => l.startsWith('data:'))
          .map(l => l.slice(5).trimStart())
          .join('\n')
      );
    }
  }

  const file = output?.[0]?.video || output?.[0];

  if (!file?.url && !file?.path) {
    throw fail(502, 'Lip-sync returned no video.');
  }

  const url = new URL(
    file.url || ('/gradio_api/file=' + file.path),
    ORIGIN
  );

  if (
    url.origin !== ORIGIN ||
    !/^\/(?:gradio_api\/)?file=/.test(url.pathname)
  ) {
    throw fail(502, 'Unexpected lip-sync result URL.');
  }

  const r = await call(url.pathname + url.search);
  const reader = r.body.getReader();

  let total = 0;
  const chunks = [];

  for (;;) {
    const { done, value } = await reader.read();

    if (done) break;

    total += value.length;

    if (total > 25000000) {
      await reader.cancel();
      throw fail(413, 'Lip-sync result larger than 25 MB.');
    }

    chunks.push(Buffer.from(value));
  }

  const result = Buffer.concat(chunks);

  if (
    result.length < 12 ||
    result.toString('ascii', 4, 8) !== 'ftyp'
  ) {
    throw fail(502, 'Lip-sync result is not MP4.');
  }

  return result;
}
