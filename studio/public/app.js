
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
        ['generate', 'movie'].includes(action)
          ? 295000
          : 20000
      ),

      method: body === undefined ? 'GET' : 'POST',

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
        : { body: JSON.stringify(body) })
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
  $('sceneRows').replaceChildren();

  savedProjects = [];

  signingIn = false;

  loginButton.disabled = false;
  loginButton.removeAttribute('disabled');
  loginButton.textContent = 'Sign in →';

  notice('Signed out.');
}

$('logout').onclick = signOut;

// GENERATION MODES

function mode() {
  const available =
    kind === 'movie'
      ? config.movie
      : kind === 'video'
        ? config.video
        : config.image;

  $('engine').textContent = available
    ? 'Cloud engine configured.'
    : 'Engine not configured: ' +
      (
        kind === 'video'
          ? 'Add HF_TOKEN to this Vercel Production deployment.'
          : 'Check Cloudflare variables.'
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

  // Only disable while actively processing.
  // Missing configuration produces an error message.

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

  if (!button || busy) return;

  kind = button.dataset.kind;

  mode();
};

// LOGIN

loginButton.disabled = false;
loginButton.removeAttribute('disabled');

loginButton.style.pointerEvents = 'auto';
loginButton.style.cursor = 'pointer';

$('login').onsubmit = async event => {
  event.preventDefault();

  if (signingIn) return;

  const form = event.target;

  const credentials = Object.fromEntries(
    new FormData(form)
  );

  credentials.email = String(
    credentials.email || ''
  ).trim();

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

    await checkConfiguration();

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

  const available =
    kind === 'video'
      ? config.video
      : config.image;

  if (!available) {
    notice(
      kind === 'video'
        ? 'Video engine missing. Add HF_TOKEN to Production in Vercel, then redeploy and refresh.'
        : 'Cloudflare configuration is missing.'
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

  $('generateBtn').textContent = 'Generating...';

  notice(
    'Generating your creation in the cloud. Keep this page open.'
  );

  try {
    await api('generate', {
      ...data,
      kind
    });

    notice(
      'Generation completed and saved to your private library.'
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

// SAVED PROJECTS

async function list() {
  const items = await api('list');

  savedProjects = items;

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
      'No creations yet. Generate your first image, cartoon or video.';

    $('projects').append(empty);

    return;
  }

  for (const project of items) {
    const card = document.createElement('article');

    card.className = 'project';

    const title = document.createElement('strong');

    title.textContent = project.title;

    const details = document.createElement('p');

    details.textContent =
      project.kind +
      ' · ' +
      (
        Number(project.bytes || 0) / 1000000
      ).toFixed(2) +
      ' MB · ' +
      new Date(project.created_at)
        .toLocaleDateString();

    const actions = document.createElement('div');

    actions.className = 'actions';

    const availableActions = [
      ['preview', 'Preview'],
      ['download', 'Download'],
      ['delete', 'Delete']
    ];

    for (const [action, label] of availableActions) {
      const button = document.createElement('button');

      button.type = 'button';
      button.textContent = label;

      if (action === 'delete') {
        button.className = 'danger';
      }

      button.onclick = async () => {
        if (
          action === 'delete' &&
          !confirm(
            'Permanently delete this online copy? Make sure you downloaded it first.'
          )
        ) {
          return;
        }

        button.disabled = true;

        try {
          const result = await api(
            action,
            { id: project.id }
          );

          if (action === 'delete') {
            await list();

            notice('Project deleted successfully.');

          } else if (action === 'download') {
            const link = document.createElement('a');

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
            card.querySelector('img,video')?.remove();

            const media = document.createElement(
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

            card.insertBefore(media, actions);
          }

        } catch (error) {
          notice(
            'Project error: ' + error.message
          );

        } finally {
          button.disabled = false;
        }
      };

      actions.append(button);
    }

    card.append(title, details, actions);

    $('projects').append(card);
  }
}

// MOVIE SCENE SELECTOR

function refreshSceneChoices() {
  for (
    const select of $('sceneRows')
      .querySelectorAll('select[data-project]')
  ) {
    const old = select.value;

    select.replaceChildren(
      new Option('Choose a saved scene', '')
    );

    for (const project of savedProjects) {
      select.add(
        new Option(
          project.title + ' (' + project.kind + ')',
          project.id
        )
      );
    }

    select.value = old;
  }
}

function addScene() {
  if ($('sceneRows').children.length >= 4) {
    notice('Maximum of four scenes per movie.');
    return;
  }

  const row = document.createElement('fieldset');

  row.className = 'scene';

  row.innerHTML = `
    <legend>Movie scene</legend>

    <label>
      Saved image or video
      <select data-project required></select>
    </label>

    <label>
      Scene duration
      <select data-seconds>
        <option value="5">5 seconds</option>
        <option value="10" selected>10 seconds</option>
        <option value="15">15 seconds</option>
      </select>
    </label>

    <label>
      Character dialogue (optional)
      <textarea
        data-dialogue
        maxlength="180"
        rows="3"
        placeholder="Write what the character says">
      </textarea>
    </label>

    <label>
      AI voice
      <select data-speaker>
        <option value="angus">Angus</option>
        <option value="orion">Orion</option>
        <option value="asteria">Asteria</option>
        <option value="luna">Luna</option>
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

// RENDER LONGER MOVIE

$('movieForm').onsubmit = async event => {
  event.preventDefault();

  if (busy) return;

  if (!session) {
    notice('Please sign in first.');
    return;
  }

  if (!config.movie) {
    notice('Cloudflare movie configuration is missing.');
    return;
  }

  const form = event.target;

  const scenes = [
    ...$('sceneRows').children
  ].map(row => ({
    id: row.querySelector('[data-project]').value,

    seconds: Number(
      row.querySelector('[data-seconds]').value
    ),

    dialogue:
      row.querySelector('[data-dialogue]').value.trim(),

    speaker:
      row.querySelector('[data-speaker]').value
  }));

  if (
    !scenes.length ||
    scenes.some(scene => !scene.id)
  ) {
    notice('Choose at least one saved scene.');
    return;
  }

  if (
    scenes.some(
      scene => scene.dialogue.length > scene.seconds * 13
    )
  ) {
    notice(
      'Some dialogue is too long. Shorten it or increase the scene duration.'
    );

    return;
  }

  busy = true;

  mode();

  $('movieBtn').textContent = 'Rendering movie...';

  notice(
    'Creating voices and rendering your watermarked MP4 in the cloud. Keep the page open.'
  );

  try {
    await api('movie', {
      title: form.elements.title.value,
      scenes,
      music: form.elements.music.checked,
      satire: form.elements.satire.checked
    });

    await list();

    notice(
      'Movie saved to your private library. Download it before deleting.'
    );

  } catch (error) {
    notice(
      'Movie error: ' + error.message
    );

  } finally {
    busy = false;

    $('movieBtn').textContent = '✦ Render movie';

    mode();
  }
};

// CHECK SERVER CONFIGURATION

async function checkConfiguration() {
  try {
    config = await api('config');

    if (session) {
      mode();
    }

    if (!signingIn && !session) {
      $('setup').textContent = config.configured
        ? 'Sign in with your registered email and password.'
        : 'Server configuration is missing. You can attempt to sign in to see the error.';
    }

  } catch (error) {
    if (!signingIn && !session) {
      $('setup').textContent =
        'Configuration error: ' + error.message;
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

checkConfiguration();
