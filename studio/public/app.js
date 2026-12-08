
const $ = id => document.getElementById(id);

let session = null;
let config = {};
let kind = 'image';
let busy = false;

const notice = message => {
  $('notice').textContent = message;
};

async function api(action, body, retry = true) {
  const response = await fetch('/api/studio?action=' + action, {
    cache: 'no-store',
    signal: AbortSignal.timeout(
      action === 'generate' ? 120000 : 20000
    ),
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session
        ? { Authorization: 'Bearer ' + session.access_token }
        : {})
    },
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body) })
  });

  const result = await response.json();

  if (
    response.status === 401 &&
    session &&
    retry &&
    action !== 'refresh'
  ) {
    try {
      session = await api(
        'refresh',
        { refresh_token: session.refresh_token },
        false
      );

      return api(action, body, false);
    } catch {
      signOut();
      throw new Error('Session expired. Please sign in again.');
    }
  }

  if (!response.ok) {
    throw new Error(result.error || 'Request failed');
  }

  return result;
}

function signOut() {
  session = null;

  $('studio').hidden = true;
  $('auth').hidden = false;
  $('logout').hidden = true;

  $('projects').replaceChildren();

  const button = $('login').querySelector('button');
  button.disabled = false;
  button.textContent = 'Sign in →';

  notice('Signed out.');
}

$('logout').onclick = signOut;

function mode() {
  const available =
    kind === 'video' ? config.video : config.image;

  $('engine').textContent = available
    ? 'Cloud engine configured.'
    : 'Engine not connected. See setup guide.';

  $('modeTitle').textContent =
    kind === 'cartoon'
      ? 'Create cartoon artwork'
      : kind === 'video'
        ? 'Generate a video'
        : 'Generate an image';

  $('generateBtn').disabled = busy || !available;

  for (const button of $('modes').children) {
    button.classList.toggle(
      'selected',
      button.dataset.kind === kind
    );
  }
}

$('modes').onclick = event => {
  const button = event.target.closest('button');

  if (button) {
    kind = button.dataset.kind;
    mode();
  }
};

$('login').onsubmit = async event => {
  event.preventDefault();

  const form = event.target;
  const button = form.querySelector('button');

  button.disabled = true;
  button.textContent = 'Signing in…';

  notice('Connecting to Supabase…');

  try {
    const credentials = Object.fromEntries(
      new FormData(form)
    );

    credentials.email = credentials.email.trim();

    session = await api('login', credentials);

    form.reset();

    $('auth').hidden = true;
    $('studio').hidden = false;
    $('logout').hidden = false;

    notice('Signed in successfully.');

    mode();

    await list();

  } catch (error) {
    notice(
      error.name === 'TimeoutError'
        ? 'Sign-in timed out. Please try again.'
        : error.message
    );
  } finally {
    button.disabled = false;
    button.textContent = 'Sign in →';
  }
};

$('generate').onsubmit = async event => {
  event.preventDefault();

  if (busy) return;

  busy = true;
  mode();

  notice('Generating in the cloud. Please wait…');

  try {
    await api('generate', {
      ...Object.fromEntries(new FormData(event.target)),
      kind
    });

    notice('Saved to your private library.');

    await list();

  } catch (error) {
    notice(error.message);
  } finally {
    busy = false;
    mode();
  }
};

async function list() {
  const items = await api('list');

  const totalBytes = items.reduce(
    (sum, project) => sum + Number(project.bytes),
    0
  );

  $('stats').textContent =
    items.length +
    ' projects · ' +
    (totalBytes / 1000000).toFixed(1) +
    ' MB stored';

  $('projects').replaceChildren();

  for (const project of items) {
    const card = document.createElement('article');
    card.className = 'project';

    const title = document.createElement('strong');
    title.textContent = project.title;

    const details = document.createElement('p');

    details.textContent =
      project.kind +
      ' · ' +
      (project.bytes / 1000000).toFixed(2) +
      ' MB · ' +
      new Date(project.created_at).toLocaleDateString();

    const actions = document.createElement('div');
    actions.className = 'actions';

    const availableActions = [
      ['preview', 'Preview'],
      ['download', 'Download'],
      ['delete', 'Delete']
    ];

    for (const [action, label] of availableActions) {
      const button = document.createElement('button');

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
        ) {
          return;
        }

        button.disabled = true;

        try {
          const result = await api(action, {
            id: project.id
          });

          if (action === 'delete') {
            await list();
            notice('Online copy deleted.');

          } else if (action === 'download') {
            const link = document.createElement('a');

            link.href = result.url;
            link.rel = 'noreferrer';

            link.click();

            notice(
              'Download requested. Check your Downloads or Files app before deleting.'
            );

          } else {
            card.querySelector('img,video')?.remove();

            const media = document.createElement(
              project.kind === 'video' ? 'video' : 'img'
            );

            media.src = result.url;

            if (project.kind === 'video') {
              media.controls = true;
              media.playsInline = true;
            } else {
              media.alt = project.title;
            }

            card.insertBefore(media, actions);
          }

        } catch (error) {
          notice(error.message);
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

// Check configuration without permanently locking login.
api('config')
  .then(result => {
    config = result;

    $('login').querySelector('button').disabled = false;

    $('setup').textContent = config.configured
      ? 'Owner account only. Sign in with your configured credentials.'
      : 'Check your Supabase environment variables in Vercel.';
  })
  .catch(() => {
    $('login').querySelector('button').disabled = false;

    $('setup').textContent =
      'Could not check configuration. You can still try signing in.';
  });
