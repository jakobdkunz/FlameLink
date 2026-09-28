export function ltiLoginCookieName(state: string) {
  if (!/^[0-9a-f-]{36}$/i.test(state)) throw new Error('Invalid Canvas login state');
  return `flamelink_lti_login_${state}`;
}

export function verifyLtiLoginState(state: string | null, nonce: string | undefined, cookieHeader: string | null) {
  if (!state || !nonce) throw new Error('Canvas login state or nonce is missing');
  const cookieName = ltiLoginCookieName(state);
  const cookie = cookieHeader?.split(';').map(part => part.trim()).find(part => part.startsWith(`${cookieName}=`));
  const expectedNonce = cookie?.slice(cookieName.length + 1);
  if (!expectedNonce || expectedNonce !== nonce) throw new Error('Canvas login state or nonce does not match');
  return cookieName;
}
