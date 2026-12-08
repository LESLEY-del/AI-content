
const $ = id => document.getElementById(id);

let session = null;
let config = {};
let kind = 'image';
let busy = false;
let signingIn = false;

const loginButton = $('login').querySelector('button');

function notice(message) {
  $('notice').textContent = message;
}

// API connection
async function api(action, body, retry = true) {
  const response = await fetch(
    '/api/studio?action=' + action,
    {
      cache: 'no-store',

      signal: AbortSignal.timeout(
        action === 'generate' ? 295000 : 20000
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

// Sign out
function signOut() {
  session = null;

  $('studio').hidden = true;
  $('auth').hidden = false;
  $('logout').hidden = true;

  $('projects').replaceChildren();

  signingIn = false;
  loginButton.disabled = false;
  loginButton.textContent = 'Sign in →';

  notice('Signed out.');
}

$('logout').onclick = signOut;

// Select generation mode
function mode() {
  const available =
    kind === 'video'
      ? config.video
      : config.image;

  $('engine').textContent = available
    ? 'Cloud engine configured.'
    : 'AI engine not connected. Check your Vercel environment variables.';

  $('modeTitle').textContent =
    kind === 'cartoon'
      ? 'Create cartoon artwork'
      : kind === 'video'
        ? 'Generate a video'
        : 'Generate an image';

  $('generateBtn').disabled =
    busy || !available;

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

// Always allow sign-in attempts
loginButton.disabled = false;
loginButton.removeAttribute('disabled');
loginButton.style.pointerEvents = 'auto';
loginButton.style.cursor = 'pointer';

// Login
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

// Generate content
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
      'The selected AI engine is not connected.'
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

// Load saved projects
async function list() {
  const items = await api('list');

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
    const empty =
      document.createElement('p');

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
        Number(project.bytes || 0) /
        1000000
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
      const [action, label]
      of availableActions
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
        ) {
          return;
        }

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

          } else if (
            action === 'download'
          ) {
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

// Check server configuration
// Never permanently disable the login button.
async function checkConfiguration() {
  try {
    config = await api('config');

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

      loginButton.removeAttribute(
        'disabled'
      );

      loginButton.style.pointerEvents =
        'auto';

      loginButton.style.cursor =
        'pointer';
    }
  }
}

checkConfiguration();
