# VPN Subscription Multiplexer

Full-stack app for issuing per-friend VPN subscription URLs that proxy one shared upstream subscription URL.

## Structure

- `backend/` - Express API and `/sub/:uuid` proxy endpoint for Railway.
- `frontend/` - React + Vite admin panel for Vercel.
- Database - PostgreSQL, expected through Railway Postgres `DATABASE_URL`.

## Backend

### Environment

Copy `backend/.env.example` into your Railway variables or a local `.env` file:

```env
DATABASE_URL=postgresql://user:password@localhost:5432/vpn_multiplexer
FRONTEND_URL=http://localhost:5173
```

`FRONTEND_URL` is used only for CORS on `/api/*`. The public `/sub/:uuid` endpoint does not use CORS.

### Local Run

```bash
cd backend
npm install
npm run dev
```

The server listens on `process.env.PORT` or `3000`. On startup it creates:

- `settings`
- `friend_links`

and inserts the single default settings row when missing.

### Railway Deploy

1. Create a new Railway project from this repository.
2. Set the backend root directory to `backend`.
3. Add a PostgreSQL addon. Railway will provide `DATABASE_URL`.
4. Set `FRONTEND_URL` to your Vercel frontend URL after frontend deployment.
5. Deploy. Railway should run `npm install` and `npm start`.

## Frontend

### Environment

Copy `frontend/.env.example` and set:

```env
VITE_API_URL=http://localhost:3000
VITE_SUB_BASE_URL=http://localhost:3000
```

`VITE_API_URL` is the Express backend URL. `VITE_SUB_BASE_URL` is used for generated friend subscription links. In production it is usually the Railway backend URL or your custom backend domain.

### Local Run

```bash
cd frontend
npm install
npm run dev
```

### Vercel Deploy

1. Import the repository into Vercel.
2. Set the frontend root directory to `frontend`.
3. Add environment variables:
   - `VITE_API_URL=https://your-backend.up.railway.app`
   - `VITE_SUB_BASE_URL=https://your-backend.up.railway.app`
4. Deploy.
5. Go back to Railway and set `FRONTEND_URL` to the real Vercel domain, for example `https://your-app.vercel.app`.

## API

- `GET /sub/:uuid` - public friend subscription endpoint.
- `GET /api/settings` - current source URL.
- `PUT /api/settings` - update source URL with `{ "source_url": "https://..." }`.
- `GET /api/links` - list friend links, ordered by recent usage.
- `POST /api/links` - create link with `{ "name": "Friend" }`.
- `PATCH /api/links/:id` - update `name` and/or `enabled`.
- `DELETE /api/links/:id` - delete link.

Admin API intentionally has no authentication.
