import { randomUUID } from 'node:crypto';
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
    const response = await fetch(nextUrl, {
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

  const tokenResponse = await fetch(assertion.tokenEndpoint, {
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
  if (members.length === 0) {
    throw new Error('Canvas NRPS returned no members');
  }

  const convex = createConvexHttpClient();
  return await convex.mutation(api.functions.canvas.syncCanvasRoster, {
    sectionId: params.sectionId,
    members: members.map((member) => ({
      status: member.status,
      user_id: member.user_id,
      roles: member.roles,
      name: member.name,
      given_name: member.given_name,
      family_name: member.family_name,
      email: member.email,
    })),
  });
}
