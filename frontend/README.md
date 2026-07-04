# VPN Multiplexer Admin

React + Vite admin panel for managing friend-specific VPN subscription links.

## Environment

```env
VITE_API_URL=http://localhost:3000
VITE_SUB_BASE_URL=http://localhost:3000
```

- `VITE_API_URL` points to the Express backend.
- `VITE_SUB_BASE_URL` is used when rendering copyable `/sub/:uuid` links.

## Scripts

```bash
npm run dev
npm run build
npm run lint
npm run preview
```

Deploy this directory to Vercel and set both Vite env variables in the Vercel project settings.
