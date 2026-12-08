export default async function handler(req, res) {
  function reply(status, data) {
    res.statusCode = status;

    res.setHeader(
      'Content-Type',
      'application/json'
    );

    res.setHeader(
      'Cache-Control',
      'no-store'
    );

    res.end(JSON.stringify(data));
  }

  if (req.method !== 'GET') {
    return reply(405, {
      error: 'Method not allowed'
    });
  }

  const base = process.env.SUPABASE_URL
    ?.replace(/\/$/, '');

  const key = process.env.SUPABASE_ANON_KEY;

  const owner = process.env.OWNER_EMAIL;

  const token = req.headers.authorization;

  if (!base || !key || !owner) {
    return reply(503, {
      error: 'Studio configuration missing'
    });
  }

  if (!token?.startsWith('Bearer ')) {
    return reply(401, {
      error: 'Sign in first'
    });
  }

  const headers = {
    apikey: key,
    Authorization: token,
    'Content-Type': 'application/json'
  };

  try {
    const userResponse = await fetch(
      base + '/auth/v1/user',
      {
        headers,
        signal: AbortSignal.timeout(10000),
        redirect: 'error'
      }
    );

    if (!userResponse.ok) {
      return reply(401, {
        error: 'Sign in again'
      });
    }

    const user = await userResponse.json();

    if (
      user.email?.toLowerCase() !==
      owner.trim().toLowerCase()
    ) {
      return reply(403, {
        error: 'Owner only'
      });
    }

    const data = await fetch(
      base + '/rest/v1/rpc/studio_usage_summary',
      {
        method: 'POST',
        headers,
        body: '{}',
        signal: AbortSignal.timeout(10000),
        redirect: 'error'
      }
    );

    if (!data.ok) {
      return reply(502, {
        error: 'Usage database unavailable. Run the usage SQL in Supabase.'
      });
    }

    return reply(
      200,
      await data.json()
    );

  } catch {
    return reply(502, {
      error: 'Usage service unavailable. Try again.'
    });
  }
}
