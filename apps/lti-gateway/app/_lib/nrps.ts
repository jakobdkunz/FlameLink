import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { importPKCS8, SignJWT } from 'jose';
import { api, createConvexHttpClient, type Id } from './convex';
import { env, getPrivateKeyPem } from './lti-keys';

type NrpsMember = {
  status?: string;
  user_id: string;
  roles: string[];
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
};

type LocalCanvasResponse = {
  ok: boolean;
  status: number;
  headers: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
  json(): Promise<unknown>;
};

function localCanvasCa() {
  const configured = env('NODE_EXTRA_CA_CERTS')?.replace(/^"|"$/g, '');
  const candidates = [
    configured,
    process.env.HOME ? join(process.env.HOME, 'Library/Application Support/mkcert/rootCA.pem') : undefined,
  ].filter((value): value is string => Boolean(value));
  const caPath = candidates.find((candidate) => existsSync(candidate));
  return caPath ? readFileSync(caPath) : undefined;
}

function shouldUseLocalCanvasHttps(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  } catch {
    return false;
  }
}

async function localCanvasFetch(url: string, init: RequestInit = {}): Promise<LocalCanvasResponse> {
  if (!shouldUseLocalCanvasHttps(url)) {
    return fetch(url, init);
  }

  const parsed = new URL(url);
  const body =
    typeof init.body === 'string' || init.body instanceof URLSearchParams
      ? init.body.toString()
      : init.body == null
        ? undefined
        : String(init.body);
  const headers = new Headers(init.headers);
  const ca = localCanvasCa();

  return await new Promise((resolve, reject) => {
    const request = httpsRequest(
      {
        method: init.method ?? 'GET',
        hostname: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 443,
        path: `${parsed.pathname}${parsed.search}`,
        headers: Object.fromEntries(headers.entries()),
        ca,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        response.on('end', () => {
          const responseBody = Buffer.concat(chunks).toString('utf8');
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              responseHeaders.set(key, value.join(', '));
            } else if (typeof value === 'string') {
              responseHeaders.set(key, value);
            }
          }
          const status = response.statusCode ?? 0;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: {
              get(name: string) {
                return responseHeaders.get(name);
              },
            },
            async text() {
              return responseBody;
            },
            async json() {
              return JSON.parse(responseBody);
            },
          });
        });
      }
    );
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

function parseLinkHeader(linkHeader: string | null) {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const [urlPart, ...params] = part.split(';').map((piece) => piece.trim());
    if (!urlPart.startsWith('<') || !urlPart.endsWith('>')) continue;
    if (!params.some((param) => param === 'rel="next"')) continue;
    return urlPart.slice(1, -1);
  }
  return null;
}

async function buildClientAssertion(contextMembershipsUrl: string) {
  const clientId = env('LTI_CLIENT_ID');
  const issuer = env('LTI_EXPECTED_ISSUER', new URL(contextMembershipsUrl).origin);
  const toolIssuer = env('LTI_TOOL_ISSUER', env('NEXT_PUBLIC_LTI_TOOL_ISSUER', 'http://localhost:3005'));
  const privateKeyPem = getPrivateKeyPem();
  if (!clientId || !privateKeyPem || !issuer || !toolIssuer) {
    return null;
  }

  const tokenEndpoint = new URL('/login/oauth2/token', issuer).toString();
  const key = await importPKCS8(privateKeyPem, 'RS256');
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(toolIssuer)
    .setSubject(clientId)
    .setAudience(tokenEndpoint)
    .setIssuedAt()
    .setExpirationTime('5m')
    .setJti(randomUUID())
    .sign(key);
  return { assertion, tokenEndpoint };
}

async function fetchNrpsMembers(contextMembershipsUrl: string, accessToken: string): Promise<NrpsMember[]> {
  const members: NrpsMember[] = [];
  let nextUrl: string | null = contextMembershipsUrl;

  while (nextUrl) {
    const response = await localCanvasFetch(nextUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.ims.lti-nrps.v2.membershipcontainer+json',
      },
    });

    if (!response.ok) {
      throw new Error(`Canvas NRPS request failed with ${response.status}`);
    }

    const payload = (await response.json()) as { members?: NrpsMember[] };
    if (Array.isArray(payload.members)) {
      members.push(...payload.members);
    }
    nextUrl = parseLinkHeader(response.headers.get('link'));
  }

  return members;
}

export async function syncCanvasRosterFromLaunch(params: {
  sectionId: Id<'sections'>;
  contextMembershipsUrl?: string | null;
  canvasSessionToken: string;
}) {
  const contextMembershipsUrl = params.contextMembershipsUrl?.trim();
  if (!contextMembershipsUrl) {
    return { ok: false as const, skipped: true as const, reason: 'NRPS claim missing' };
  }

  const assertion = await buildClientAssertion(contextMembershipsUrl);
  if (!assertion) {
    return {
      ok: false as const,
      skipped: true as const,
      reason: 'NRPS client credentials are not configured',
    };
  }

  const tokenResponse = await localCanvasFetch(assertion.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion.assertion,
      scope: 'https://purl.imsglobal.org/spec/lti-nrps/scope/contextmembership.readonly',
    }),
  });

  if (!tokenResponse.ok) {
    const errorBody = await tokenResponse.text();
    throw new Error(`Canvas token request failed: ${tokenResponse.status} ${errorBody}`);
  }

  const tokenPayload = (await tokenResponse.json()) as { access_token?: string };
  if (!tokenPayload.access_token) {
    throw new Error('Canvas token response did not include an access token');
  }

  const members = await fetchNrpsMembers(contextMembershipsUrl, tokenPayload.access_token);
  const activeMembers = members.filter((member) => (member.status || 'Active').toLowerCase() === 'active');
  if (activeMembers.length === 0) {
    throw new Error('Canvas NRPS returned no active members');
  }
  if (activeMembers.some((member) => !member.email?.trim())) {
    throw new Error('Canvas did not provide an email address for every active roster member');
  }

  const convex = createConvexHttpClient();
  const syncId = randomUUID();
  const baseArgs = {
    sectionId: params.sectionId,
    canvasSessionToken: params.canvasSessionToken,
    syncId,
  };
  await convex.mutation(api.functions.canvas.beginCanvasRosterSync, baseArgs);

  const activeInstructorIds = new Set<Id<'users'>>();
  const activeStudentIds = new Set<Id<'users'>>();
  let chosenPrimaryInstructor: Id<'users'> | null = null;
  for (let offset = 0; offset < activeMembers.length; offset += 50) {
    const result = await convex.mutation(api.functions.canvas.syncCanvasRosterBatch, {
      ...baseArgs,
      members: activeMembers.slice(offset, offset + 50).map((member) => ({
        status: member.status,
        user_id: member.user_id,
        roles: member.roles,
        name: member.name,
        given_name: member.given_name,
        family_name: member.family_name,
        email: member.email,
      })),
    });
    for (const id of result.instructorIds) {
      chosenPrimaryInstructor ??= id;
      activeInstructorIds.add(id);
    }
    for (const id of result.studentIds) activeStudentIds.add(id);
  }

  let cursor: string | null = null;
  for (;;) {
    const result: { continueCursor: string; isDone: boolean; instructorCount?: number; studentCount?: number } =
      await convex.mutation(api.functions.canvas.finishCanvasRosterSyncPage, {
        ...baseArgs,
        cursor,
        activeInstructorIds: Array.from(activeInstructorIds),
        activeStudentIds: Array.from(activeStudentIds),
        chosenPrimaryInstructor,
      });
    if (result.isDone) {
      return {
        ok: true as const,
        sectionId: params.sectionId,
        instructorCount: result.instructorCount ?? activeInstructorIds.size,
        studentCount: result.studentCount ?? activeStudentIds.size,
      };
    }
    if (result.continueCursor === cursor) throw new Error('Canvas roster sync did not advance');
    cursor = result.continueCursor;
  }
}
