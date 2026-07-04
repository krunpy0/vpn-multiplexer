require('dotenv').config({ quiet: true });

const crypto = require('crypto');
const cors = require('cors');
const express = require('express');
const { migrate, pool } = require('./db');

const app = express();
const port = process.env.PORT || 3000;
const frontendUrl = process.env.FRONTEND_URL || '*';

const apiCors = cors({
  origin: frontendUrl === '*' ? '*' : frontendUrl,
});

function isValidUrl(value) {
  if (typeof value !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function safeUrlForLog(value) {
  try {
    const parsed = new URL(value);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '<invalid-url>';
  }
}

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function serializeLink(row) {
  return {
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    created_at: row.created_at,
    last_accessed_at: row.last_accessed_at,
  };
}

app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();

  res.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    console.log(`${req.method} ${req.path} ${res.statusCode} ${elapsedMs.toFixed(1)}ms`);
  });

  next();
});

app.use('/api', apiCors);
app.use('/api', express.json({ limit: '64kb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/sub/:uuid', asyncRoute(async (req, res) => {
  if (!isValidUuid(req.params.uuid)) {
    console.warn(`Invalid subscription UUID: ${req.params.uuid}`);
    return res.status(404).type('text/plain').send('Subscription link not found');
  }

  const linkResult = await pool.query(
    'SELECT id, enabled FROM friend_links WHERE id = $1',
    [req.params.uuid],
  );

  const link = linkResult.rows[0];
  if (!link) {
    console.warn(`Subscription link miss: ${req.params.uuid}`);
    return res.status(404).type('text/plain').send('Subscription link not found');
  }

  if (!link.enabled) {
    return res.status(403).type('text/plain').send('Subscription link disabled');
  }

  const settingsResult = await pool.query('SELECT source_url FROM settings WHERE id = 1');
  const sourceUrl = settingsResult.rows[0]?.source_url;

  if (!isValidUrl(sourceUrl)) {
    return res.status(502).type('text/plain').send('Source subscription URL is not configured');
  }

  let upstreamResponse;
  try {
    const upstreamHeaders = {};
    const userAgent = req.get('user-agent');
    const accept = req.get('accept');

    if (userAgent) {
      upstreamHeaders['user-agent'] = userAgent;
    }

    if (accept) {
      upstreamHeaders.accept = accept;
    }

    upstreamResponse = await fetch(sourceUrl, { headers: upstreamHeaders });
  } catch (error) {
    console.error('Failed to fetch source subscription:', error);
    return res.status(502).type('text/plain').send('Failed to fetch source subscription');
  }

  const contentType = upstreamResponse.headers.get('content-type') || 'text/plain';
  const body = Buffer.from(await upstreamResponse.arrayBuffer());

  if (!upstreamResponse.ok) {
    console.warn(
      `Source subscription returned ${upstreamResponse.status} for ${link.id} from ${safeUrlForLog(sourceUrl)}`,
    );
  }

  pool.query(
    'UPDATE friend_links SET last_accessed_at = now() WHERE id = $1',
    [link.id],
  ).catch((error) => {
    console.error('Failed to update last_accessed_at:', error);
  });

  res.status(upstreamResponse.status);
  res.set('x-upstream-status', String(upstreamResponse.status));
  res.set('content-type', contentType);
  return res.send(body);
}));

app.get('/api/settings', asyncRoute(async (_req, res) => {
  const result = await pool.query('SELECT source_url, updated_at FROM settings WHERE id = 1');
  res.json(result.rows[0]);
}));

app.put('/api/settings', asyncRoute(async (req, res) => {
  const sourceUrl = typeof req.body?.source_url === 'string'
    ? req.body.source_url.trim()
    : '';

  if (!isValidUrl(sourceUrl)) {
    return res.status(400).json({ error: 'source_url must be a valid http(s) URL' });
  }

  const result = await pool.query(
    `UPDATE settings
     SET source_url = $1, updated_at = now()
     WHERE id = 1
     RETURNING source_url, updated_at`,
    [sourceUrl],
  );

  return res.json(result.rows[0]);
}));

app.get('/api/links', asyncRoute(async (_req, res) => {
  const result = await pool.query(`
    SELECT id, name, enabled, created_at, last_accessed_at
    FROM friend_links
    ORDER BY last_accessed_at DESC NULLS LAST, created_at DESC
  `);

  res.json(result.rows.map(serializeLink));
}));

app.get('/api/links/:id', asyncRoute(async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(404).json({ error: 'Link not found' });
  }

  const result = await pool.query(
    `SELECT id, name, enabled, created_at, last_accessed_at
     FROM friend_links
     WHERE id = $1`,
    [req.params.id],
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Link not found' });
  }

  return res.json(serializeLink(result.rows[0]));
}));

app.post('/api/links', asyncRoute(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }

  const result = await pool.query(
    `INSERT INTO friend_links (id, name)
     VALUES ($1, $2)
     RETURNING id, name, enabled, created_at, last_accessed_at`,
    [crypto.randomUUID(), name],
  );

  return res.status(201).json(serializeLink(result.rows[0]));
}));

app.patch('/api/links/:id', asyncRoute(async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(404).json({ error: 'Link not found' });
  }

  const updates = [];
  const values = [];

  if (Object.prototype.hasOwnProperty.call(req.body, 'name')) {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'name must not be empty' });
    }
    values.push(name);
    updates.push(`name = $${values.length}`);
  }

  if (Object.prototype.hasOwnProperty.call(req.body, 'enabled')) {
    if (typeof req.body.enabled !== 'boolean') {
      return res.status(400).json({ error: 'enabled must be a boolean' });
    }
    values.push(req.body.enabled);
    updates.push(`enabled = $${values.length}`);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No supported fields provided' });
  }

  values.push(req.params.id);
  const result = await pool.query(
    `UPDATE friend_links
     SET ${updates.join(', ')}
     WHERE id = $${values.length}
     RETURNING id, name, enabled, created_at, last_accessed_at`,
    values,
  );

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Link not found' });
  }

  return res.json(serializeLink(result.rows[0]));
}));

app.delete('/api/links/:id', asyncRoute(async (req, res) => {
  if (!isValidUuid(req.params.id)) {
    return res.status(404).json({ error: 'Link not found' });
  }

  const result = await pool.query('DELETE FROM friend_links WHERE id = $1', [req.params.id]);

  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Link not found' });
  }

  return res.status(204).send();
}));

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
});

migrate()
  .then(() => {
    app.listen(port, () => {
      console.log(`VPN subscription multiplexer backend listening on ${port}`);
    });
  })
  .catch((error) => {
    console.error('Failed to start backend:', error);
    process.exit(1);
  });
