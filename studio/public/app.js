const $ = id => document.getElementById(id);

let session = null;
let config = {};
let kind = 'image';
let busy = false;
let signingIn = false;
let savedProjects = [];

const loginButton = $('login').querySelector('button');

function notice(message) {
  $('notice').textContent = message;
}

// API CONNECTION

async function api(action, body, retry = true) {

  const response = await fetch(
    '/api/studio?action=' + action,
    {
      cache: 'no-store',

      signal: AbortSignal.timeout(

        [
          'generate',
          'movie',
          'lip_sync',
          'quick_edit'
        ].includes(action)

          ? 295000

          : action === 'audio_preview'
            ? 110000
            : 20000

      ),

      method: body === undefined
        ? 'GET'
        : 'POST',

      headers: {

        'Content-Type': 'application/json',

        ...(session
          ? {
              Authorization:
                'Bearer ' + session.access_token
            }
          : {})

      },

      ...(body === undefined
        ? {}
        : {
            body: JSON.stringify(body)
          })

    }
  );

  let result;

  try {

    result = await response.json();

  } catch {

    throw new Error(
      'Server returned an invalid response. HTTP ' +
      response.status
    );

  }

  if (
    response.status === 401 &&
    session &&
    retry &&
    action !== 'refresh'
  ) {

    try {

      session = await api(
        'refresh',
        {
          refresh_token: session.refresh_token
        },
        false
      );

      return api(action, body, false);

    } catch {

      signOut();

      throw new Error(
        'Session expired. Please sign in again.'
      );

    }

  }

  if (!response.ok) {

    throw new Error(
      result.error ||
      'Server error: ' + response.status
    );

  }

  return result;
}

// SIGN OUT

function signOut() {

  session = null;

  $('studio').hidden = true;
  $('auth').hidden = false;
  $('logout').hidden = true;

  $('projects').replaceChildren();

  savedProjects = [];

  $('sceneRows').replaceChildren();

  refreshReferenceChoices();

  clearReferencePreview();

  $('referenceFile').value = '';

  clearAudioPreview();

  signingIn = false;

  loginButton.disabled = false;

  loginButton.textContent = 'Sign in →';

  notice('Signed out.');

}

$('logout').onclick = signOut;

// GENERATION MODES

function mode() {

  if ($('referenceOptions')) {

    $('referenceOptions').hidden =
      kind !== 'video';

  }

  const available = kind === 'movie'

    ? config.movie

    : kind === 'video'

      ? config.video

      : config.image;

  $('engine').textContent = available

    ? 'Cloud engine configured.'

    : 'Engine not configured: ' +

      (
        kind === 'video'

          ? 'add HF_TOKEN to this Vercel production deployment.'

          : 'check Cloudflare variables.'
      );

  $('modeTitle').textContent =

    kind === 'movie'

      ? 'Create a longer movie'

      : kind === 'cartoon'

        ? 'Create cartoon artwork'

        : kind === 'video'

          ? 'Generate an AI video clip'

          : 'Generate an image';

  $('generate').hidden = kind === 'movie';

  $('clipSatire').hidden = kind !== 'video';

  $('movieForm').hidden = kind !== 'movie';

  $('generateBtn').disabled = busy;

  $('movieBtn').disabled = busy;

  if (
    kind === 'movie' &&
    !$('sceneRows').children.length
  ) {

    addScene();

  }

  for (const button of $('modes').children) {

    button.classList.toggle(

      'selected',

      button.dataset.kind === kind

    );

  }

}

$('modes').onclick = event => {

  const button = event.target.closest('button');

  if (!button) return;

  kind = button.dataset.kind;

  mode();

};

// ENABLE LOGIN

loginButton.disabled = false;

loginButton.removeAttribute('disabled');

loginButton.style.pointerEvents = 'auto';

loginButton.style.cursor = 'pointer';

// LOGIN

$('login').onsubmit = async event => {

  event.preventDefault();

  if (signingIn) return;

  const form = event.target;

  const credentials = Object.fromEntries(
    new FormData(form)
  );

  credentials.email =
    String(credentials.email || '').trim();

  if (!credentials.email || !credentials.password) {

    $('setup').textContent =
      'Please enter your email and password.';

    return;

  }

  signingIn = true;

  loginButton.disabled = true;

  loginButton.textContent = 'Signing in...';

  $('setup').textContent =
    'Connecting to Supabase...';

  notice('');

  try {

    const result = await api(
      'login',
      credentials
    );

    if (!result.access_token) {

      throw new Error(
        'Login failed: no session was returned.'
      );

    }

    session = result;

    form.reset();

    $('auth').hidden = true;

    $('studio').hidden = false;

    $('logout').hidden = false;

    $('setup').textContent = '';

    notice('Signed in successfully.');

    mode();

    try {

      await list();

    } catch (error) {

      notice(
        'Signed in, but projects could not load: ' +
        error.message
      );

    }

  } catch (error) {

    session = null;

    const message =
      error.name === 'TimeoutError'

        ? 'Login timed out. Please try again.'

        : error.message;

    $('setup').textContent =
      'Login error: ' + message;

    notice('Login error: ' + message);

  } finally {

    signingIn = false;

    loginButton.disabled = false;

    loginButton.removeAttribute('disabled');

    loginButton.textContent = 'Sign in →';

    loginButton.style.pointerEvents = 'auto';

    loginButton.style.cursor = 'pointer';

  }

};

// GENERATE IMAGE, CARTOON OR VIDEO

$('generate').onsubmit = async event => {

  event.preventDefault();

  if (busy) return;

  if (!session) {

    notice('Please sign in first.');

    return;

  }

  const available = kind === 'video'

    ? config.video

    : config.image;

  if (!available) {

    notice(
      'Engine is missing configuration. ' +
      (
        kind === 'video'

          ? 'Add HF_TOKEN to Production in Vercel, then redeploy and refresh.'

          : 'Check Cloudflare variables.'
      )
    );

    return;

  }

  const form = event.target;

  const data = Object.fromEntries(
    new FormData(form)
  );

  if (!String(data.prompt || '').trim()) {

    notice('Please enter a description.');

    return;

  }

  busy = true;

  mode();

  $('generateBtn').textContent =
    'Generating...';

  notice(
    'Generating your creation in the cloud. Please wait.'
  );

  try {

    const referenceFile =
      document.getElementById('referenceFile')?.files[0];

    const reference =
      kind === 'video' && referenceFile

        ? await encodeReference(referenceFile)

        : kind === 'video' && $('savedReference').value

          ? (
              await api('reference_frame', {
                id: $('savedReference').value,
                at: Number($('referenceTime').value)
              })
            ).reference

          : undefined;

    if (
      kind === 'video' &&
      reference &&
      !config.reference
    ) {

      throw new Error(
        'Reference animation requires the updated Hugging Face integration.'
      );

    }

    delete data.referenceFile;

    const created = await api('generate', {

      ...data,

      subtitles: form.elements.subtitles.checked,

      kind,

      reference

    });

    notice(
      'Generation completed and saved to your private library.' +
      (
        created.captionTiming === 'estimated'

          ? ' Caption timing is estimated.'

          : ''
      )
    );

    await list();

  } catch (error) {

    notice(
      'Generation error: ' + error.message
    );

  } finally {

    busy = false;

    $('generateBtn').textContent =
      '✦ Generate';

    mode();

  }

};

// SAVED PROJECT LIBRARY

async function list() {

  const items = await api('list');

  savedProjects = items;

  refreshReferenceChoices();

  refreshSceneChoices();

  const totalBytes = items.reduce(

    (sum, project) =>
      sum + Number(project.bytes || 0),

    0

  );

  $('stats').textContent =

    items.length +

    ' projects · ' +

    (totalBytes / 1000000).toFixed(1) +

    ' MB stored';

  $('projects').replaceChildren();

  if (items.length === 0) {

    const empty = document.createElement('p');

    empty.textContent =
      'No creations yet. Generate your first image or cartoon.';

    $('projects').append(empty);

    return;

  }

  for (const project of items) {

    const card =
      document.createElement('article');

    card.className = 'project';

    const title =
      document.createElement('strong');

    title.textContent = project.title;

    const details =
      document.createElement('p');

    details.textContent =

      project.kind +

      ' · ' +

      (
        Number(project.bytes || 0) / 1000000
      ).toFixed(2) +

      ' MB · ' +

      new Date(
        project.created_at
      ).toLocaleDateString();

    const actions =
      document.createElement('div');

    actions.className = 'actions';

    const availableActions = [

      ['preview', 'Preview'],

      ['download', 'Download'],

      ['delete', 'Delete']

    ];

    for (
      const [action, label] of availableActions
    ) {

      const button =
        document.createElement('button');

      button.type = 'button';

      button.textContent = label;

      if (action === 'delete') {

        button.className = 'danger';

      }

      button.onclick = async () => {

        if (

          action === 'delete' &&

          !confirm(
            'Permanently delete this online copy? Make sure you have downloaded it first.'
          )

        ) return;

        button.disabled = true;

        try {

          const result = await api(

            action,

            {
              id: project.id
            }

          );

          if (action === 'delete') {

            await list();

            notice(
              'Project deleted successfully.'
            );

          } else if (action === 'download') {

            const link =
              document.createElement('a');

            link.href = result.url;

            link.rel = 'noreferrer';

            link.download = '';

            document.body.append(link);

            link.click();

            link.remove();

            notice(
              'Download requested. Check your Downloads or Files app before deleting.'
            );

          } else {

            card
              .querySelector('img,video')
              ?.remove();

            const media =
              document.createElement(

                project.kind === 'video'

                  ? 'video'

                  : 'img'

              );

            media.src = result.url;

            if (project.kind === 'video') {

              media.controls = true;

              media.playsInline = true;

            } else {

              media.alt = project.title;

              media.loading = 'lazy';

            }

            card.insertBefore(
              media,
              actions
            );

          }

        } catch (error) {

          notice(
            'Project error: ' +
            error.message
          );

        } finally {

          button.disabled = false;

        }

      };

      actions.append(button);

    }

    card.append(

      title,

      details,

      actions

    );

    $('projects').append(card);

  }

}

// CHECK SERVER CONFIGURATION

async function checkConfiguration() {

  try {

    config = await api('config');

    if (session) mode();

    if (!signingIn && !session) {

      if (config.configured) {

        $('setup').textContent =
          'Sign in with your registered email and password.';

      } else {

        $('setup').textContent =
          'Server configuration is missing. You can attempt to sign in to see the error.';

      }

    }

  } catch (error) {

    if (!signingIn && !session) {

      $('setup').textContent =
        'Configuration error: ' +
        error.message;

    }

  } finally {

    if (!signingIn) {

      loginButton.disabled = false;

      loginButton.removeAttribute('disabled');

      loginButton.style.pointerEvents = 'auto';

      loginButton.style.cursor = 'pointer';

    }

  }

}

// AUDIO PREVIEW

function clearAudioPreview() {

  const audio = $('audioPreview');

  audio.pause();

  audio.removeAttribute('src');

  audio.load();

  audio.hidden = true;

  $('audioPreviewStatus').textContent =
    'Voice preview uses Cloudflare voice quota; an effect-only preview uses no AI quota.';

}

$('previewAudio').onclick = async () => {

  if (busy || !session) return;

  const form = $('generate');

  const data = Object.fromEntries(
    new FormData(form)
  );

  clearAudioPreview();

  const button = $('previewAudio');

  busy = true;

  mode();

  button.disabled = true;

  $('audioPreviewStatus').textContent =
    'Preparing audio preview…';

  try {

    const result = await api('audio_preview', {

      seconds: data.seconds,

      dialogue: data.dialogue,

      speaker: data.speaker,

      effect: data.effect,

      effectAt: data.effectAt

    });

    if (!session) return;

    $('audioPreview').src = result.audio;

    $('audioPreview').hidden = false;

    $('audioPreviewStatus').textContent =
      'Press play to hear the preview. Generating video will synthesize the voice again.';

  } catch (e) {

    $('audioPreviewStatus').textContent =
      e.message;

  } finally {

    busy = false;

    button.disabled = false;

    mode();

  }

};

// REFERENCE IMAGES

function clearReferencePreview() {

  const preview = $('referencePreview');

  preview.hidden = true;

  preview.removeAttribute('src');

  $('referenceStatus').textContent =
    'Choose a saved scene or upload a complete scene photo above.';

}

function refreshReferenceChoices() {

  const select = $('savedReference');

  const old = select.value;

  select.replaceChildren(

    new Option('None', '')

  );

  for (const p of savedProjects) {

    select.add(

      new Option(
        p.title+' ('+p.kind+')',
        p.id
      )

    );

  }

  if (savedProjects.some(p => p.id === old)) {

    select.value = old;

  } else {

    clearReferencePreview();

  }

}

$('savedReference').onchange = () => {

  clearReferencePreview();

  if ($('savedReference').value) {

    $('referenceFile').value = '';

  }

};

$('referenceTime').oninput =
  clearReferencePreview;

$('referenceFile').addEventListener('change', () => {

  if ($('referenceFile').files.length) {

    $('savedReference').value = '';

    clearReferencePreview();

  }

});

$('previewReference').onclick = async () => {

  if (busy || !session) return;

  const id = $('savedReference').value;

  const at = Number($('referenceTime').value);

  if (!id) {

    $('referenceStatus').textContent =
      'Select a saved image or clip.';

    return;

  }

  const owner = session;

  const button = $('previewReference');

  button.disabled = true;

  try {

    const result = await api(
      'reference_frame',
      {id,at}
    );

    if (

      session !== owner ||

      $('savedReference').value !== id ||

      Number($('referenceTime').value) !== at

    ) return;

    $('referencePreview').src =
      result.reference;

    $('referencePreview').hidden = false;

    $('referenceStatus').textContent =
      'Starting frame ready. Generate to animate it; the provider may change details.';

  } catch (e) {

    $('referenceStatus').textContent =
      e.message;

  } finally {

    button.disabled = false;

  }

};

// MOVIE MAKER SAVED SCENES

function refreshSceneChoices() {

  for (const select of $('sceneRows')
    .querySelectorAll('select[data-project]')) {

    const old = select.value;

    select.replaceChildren(

      new Option('Choose a saved scene','')

    );

    for (const p of savedProjects) {

      select.add(

        new Option(
          p.title+' ('+p.kind+')',
          p.id
        )

      );

    }

    select.value = old;

  }

}

function addScene() {

  if ($('sceneRows').children.length >= 8) return;

  const row =
    document.createElement('fieldset');

  row.className = 'scene';

  row.innerHTML = `

    <legend>Scene</legend>

    <label>
      Saved image or video
      <select data-project required></select>
    </label>

    <label>
      Duration

      <select data-seconds>
        <option>5</option>
        <option>8</option>
        <option selected>10</option>
        <option>15</option>
      </select>
    </label>

    <label>
      Video start time (seconds)

      <input
        data-start
        type="number"
        min="0"
        max="60"
        step="0.1"
        value="0">
    </label>

    <label>
      When footage ends

      <select data-motion>
        <option value="freeze">
          Hold final frame
        </option>
        <option value="loop">
          Loop clip
        </option>
      </select>
    </label>

    <label>
      Dialogue (optional)

      <textarea
        data-dialogue
        maxlength="180"
        rows="2"
        placeholder="Write what the character says"></textarea>
    </label>

    <label>
      Voice

      <select data-speaker>
        <option value="angus">Angus</option>
        <option value="orion">Orion</option>
        <option value="asteria">Asteria</option>
        <option value="luna">Luna</option>
      </select>
    </label>

    <label>
      Effect starts at (seconds, optional)

      <input
        data-effect-at
        type="number"
        min="0"
        max="14.9"
        step="0.1"
        placeholder="Automatic">
    </label>

    <label>
      Sound effect

      <select data-effect>
        <option value="">None</option>
        <option value="bang">Table bang</option>
        <option value="pen">Pen drop</option>
        <option value="laugh">Comic chuckle effect</option>
      </select>
    </label>

    <button type="button" data-remove>
      Remove scene
    </button>

  `;

  row.querySelector('[data-remove]').onclick =
    () => row.remove();

  $('sceneRows').append(row);

  refreshSceneChoices();

}

$('addScene').onclick = addScene;

// RENDER COMPLETE MOVIE

$('movieForm').onsubmit = async e => {

  e.preventDefault();

  if (busy) return;

  if (!config.movie) {

    notice('Cloudflare is not configured.');

    return;

  }

  const form = e.target;

  const scenes = [...$('sceneRows').children]
    .map(row => ({

      id: row
        .querySelector('[data-project]')
        .value,

      seconds: Number(
        row.querySelector('[data-seconds]').value
      ),

      dialogue: row
        .querySelector('[data-dialogue]')
        .value,

      speaker: row
        .querySelector('[data-speaker]')
        .value,

      effect: row
        .querySelector('[data-effect]')
        .value,

      effectAt: row
        .querySelector('[data-effect-at]')
        .value,

      startAt: Number(
        row.querySelector('[data-start]').value
      ),

      motion: row
        .querySelector('[data-motion]')
        .value

    }));

  if (!scenes.length || scenes.some(s => !s.id)) {

    notice('Choose at least one saved scene.');

    return;

  }

  busy = true;

  mode();

  notice(
    'Creating voices and rendering your watermarked MP4 in the cloud. Keep the page open.'
  );

  try {

    const result = await api('movie', {

      title: form.elements.title.value,

      scenes,

      music: form.elements.music.checked,

      subtitles:
        form.elements.subtitles?.checked !== false,

      satire: form.elements.satire.checked,

      captionMode: form.elements.captionMode.value,

      transition: form.elements.transition.value

    });

    await list();

    notice(

      'Movie saved to your private library. Download before deleting.' +

      (
        result.captionTiming === 'estimated'

          ? ' Some caption timings are estimated.'

          : ''
      )

    );

  } catch (error) {

    notice(
      'Movie error: ' + error.message
    );

  } finally {

    busy = false;

    mode();

  }

};

// PREPARE REFERENCE PHOTO

async function encodeReference(file) {

  if (

    ![
      'image/jpeg',
      'image/png',
      'image/webp'
    ].includes(file.type)

    ||

    file.size > 15000000

  ) {

    throw new Error(
      'Choose a JPEG, PNG or WebP image under 15 MB.'
    );

  }

  const img = await createImageBitmap(file);

  try {

    const scale = Math.min(
      1,
      704 / Math.max(img.width,img.height)
    );

    const canvas =
      document.createElement('canvas');

    canvas.width = Math.max(

      1,

      Math.round(img.width*scale)

    );

    canvas.height = Math.max(

      1,

      Math.round(img.height*scale)

    );

    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#fff';

    ctx.fillRect(
      0,
      0,
      canvas.width,
      canvas.height
    );

    ctx.drawImage(
      img,
      0,
      0,
      canvas.width,
      canvas.height
    );

    return canvas.toDataURL(
      'image/jpeg',
      0.85
    );

  } finally {

    img.close();

  }

}

checkConfiguration();
