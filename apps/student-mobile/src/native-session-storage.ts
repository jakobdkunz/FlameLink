import { Capacitor } from '@capacitor/core';
import { KeychainAccess, SecureStorage } from '@aparajita/capacitor-secure-storage';

// Never use the plugin's unencrypted web fallback for session credentials.
function requireNativeStorage() {
  if (!Capacitor.isNativePlatform()) throw new Error('Native session storage is unavailable.');
}

export const nativeSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    requireNativeStorage();
    const value = await SecureStorage.get(key, false, false);
    if (value !== null && typeof value !== 'string') throw new Error('Invalid stored session.');
    return value;
  },
  async setItem(key: string, value: string): Promise<void> {
    requireNativeStorage();
    await SecureStorage.set(key, value, false, false, KeychainAccess.afterFirstUnlockThisDeviceOnly);
  },
  async removeItem(key: string): Promise<void> {
    requireNativeStorage();
    await SecureStorage.remove(key, false);
  },
};
