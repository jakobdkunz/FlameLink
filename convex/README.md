# Convex Backend for FlameLink

This directory contains the Convex backend for FlameLink, providing real-time database and API functionality.

## Structure

- `schema.ts` - Database schema definition
- `functions/` - API functions (queries and mutations)
  - `users.ts` - User management
  - `sections.ts` - Section management  
  - `attendance.ts` - Attendance tracking
  - `enrollments.ts` - Student enrollment
  - `history.ts` - Historical data queries
  - `polls.ts` - Poll functionality
  - `wordcloud.ts` - Word cloud sessions
  - `bible.ts` - Bible passage sessions
  - `seed.ts` - Demo data seeding
  - `demo.ts` - Simple test function

## Development

```bash
# Start development server
npx convex dev

# Deploy to production
npx convex deploy
```

## Environment Variables

The following environment variables are automatically set by Convex:
- `CONVEX_DEPLOYMENT` - Development deployment name
- `CONVEX_URL` - Production deployment URL

For account names, set `WORKOS_API_KEY` in each Convex deployment that serves the standalone student or instructor app. The sign-in callback checks the signed WorkOS session and reads the user's verified WorkOS profile before it sets the name. Canvas roster names have priority over school SSO names, which have priority over other WorkOS names. The user record stores one name and its source.

`MANUAL_USER_MANAGEMENT_ENABLED` defaults to off. Set it to `true` only on a deployment that must allow manual course creation, join codes, roster changes, and name edits. Canvas course rosters remain controlled by Canvas even when this flag is on.

The public demo resets daily at 08:17 UTC (03:17 EST or 04:17 EDT). Set `DEMO_NIGHTLY_RESET_ENABLED=true` only on its production Convex deployment, along with `DEMO_MODE=true`. The scheduled function skips all other deployments. Each reset removes visitor changes and seeds dates relative to the current day. If the demo has more than 4,000 removable records, the reset fails without changing data; check the scheduled function's failure in Convex logs.

Each university uses a separate Convex deployment. Within that deployment, a verified WorkOS email and an approved Canvas installation can link to one account by normalized email. Stable WorkOS and Canvas IDs remain linked to the account when its email changes. The older institution labels remain in stored records for compatibility but no longer control account matching. Existing duplicate emails must be resolved before those accounts can sign in.

For a signed Canvas integration, set `LTI_JWKS_URL`, `LTI_EXPECTED_ISSUER`, `LTI_CLIENT_ID`, `LTI_ALLOWED_DEPLOYMENT_IDS`, and `LTI_GATEWAY_SESSION_SECRET` in both the gateway and Convex deployment. The deployment list contains the approved Canvas installation IDs, separated by commas. The gateway checks the login state and nonce, then proves each launch to Convex with a short-lived HMAC. The unsigned local test mode works only through the localhost gateway; a direct call to Convex cannot provision a Canvas account.

## Frontend Integration

To use Convex in your frontend apps, add the environment variable:
```bash
NEXT_PUBLIC_CONVEX_URL=https://your-deployment.convex.cloud
```

Then use the Convex client:
```typescript
import { convex, api } from "@flamelink/convex-client";
import { useQuery, useMutation } from "convex/react";

// In your component
const users = useQuery(api.users.list);
const createUser = useMutation(api.users.create);
```

## Features

1. **Real-time subscriptions** for live updates
2. **Automatic caching** for better performance
3. **Type-safe queries** with automatic joins
4. **Built-in optimistic updates**
5. **Complete CRUD operations** for all entities
6. **Interactive features** (polls, word clouds, Bible passages)

## Current Status

✅ Schema setup  
✅ All CRUD functions  
✅ Real-time features  
✅ Frontend integration  
✅ Demo data seeding
