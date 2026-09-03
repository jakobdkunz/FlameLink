import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

export const NATIVE_AUTH_REDIRECT_URI = 'app.flamelink.student://auth/callback';

const handledCallbackKey = 'flamelink.handledAuthCallback';

function isFlameLinkAuthCallback(url: URL) {
  return url.protocol === 'app.flamelink.student:'
    && url.hostname === 'auth'
    && url.pathname === '/callback';
}

async function forwardAuthCallback(rawUrl: string) {
  let callbackUrl: URL;
  try {
    callbackUrl = new URL(rawUrl);
  } catch {
    return false;
  }

  if (!isFlameLinkAuthCallback(callbackUrl)) return false;

  // The native launch URL can remain available after we reload the WebView onto
  // /callback. Only suppress that duplicate; React still needs to mount so
  // AuthKit can exchange the authorization code.
  if (window.sessionStorage.getItem(handledCallbackKey) === rawUrl) return false;

  window.sessionStorage.setItem(handledCallbackKey, rawUrl);
  await Browser.close().catch(() => undefined);

  const localCallback = new URL('/callback', window.location.origin);
  localCallback.search = callbackUrl.search;
  window.location.replace(localCallback.href);
  return true;
}

export async function initializeNativeAuthCallbacks() {
  if (!Capacitor.isNativePlatform()) return true;

  await CapacitorApp.addListener('appUrlOpen', ({ url }) => {
    void forwardAuthCallback(url);
  });

  const launch = await CapacitorApp.getLaunchUrl();
  if (launch?.url && await forwardAuthCallback(launch.url)) return false;
  return true;
}

export async function openAuthUrl(getUrl: () => Promise<string>) {
  const url = await getUrl();
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url });
    return;
  }
  window.location.assign(url);
}
