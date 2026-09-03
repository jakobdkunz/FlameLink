import { beforeEach, describe, expect, it, vi } from 'vitest';

const { isNative, get, set, remove } = vi.hoisted(() => ({
  isNative: vi.fn(), get: vi.fn(), set: vi.fn(), remove: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: isNative } }));
vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { afterFirstUnlockThisDeviceOnly: 3 },
  SecureStorage: { get, set, remove },
}));
import { nativeSessionStorage } from '../src/native-session-storage';

beforeEach(() => {
  vi.resetAllMocks();
  isNative.mockReturnValue(true);
});

describe('device session storage', () => {
  it('keeps credentials on this device with iCloud synchronization disabled', async () => {
    await nativeSessionStorage.setItem('test-key', 'secret');
    expect(set).toHaveBeenCalledWith('test-key', 'secret', false, false, 3);
    get.mockResolvedValue('secret');
    expect(await nativeSessionStorage.getItem('test-key')).toBe('secret');
    expect(get).toHaveBeenCalledWith('test-key', false, false);
    await nativeSessionStorage.removeItem('test-key');
    expect(remove).toHaveBeenCalledWith('test-key', false);
  });

  it('refuses the plugin browser fallback', async () => {
    isNative.mockReturnValue(false);
    await expect(nativeSessionStorage.setItem('test-key', 'secret')).rejects.toThrow('unavailable');
    await expect(nativeSessionStorage.getItem('test-key')).rejects.toThrow('unavailable');
    await expect(nativeSessionStorage.removeItem('test-key')).rejects.toThrow('unavailable');
    expect(set).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('propagates storage failures instead of pretending the session was removed', async () => {
    remove.mockRejectedValue(new Error('Keychain unavailable'));
    await expect(nativeSessionStorage.removeItem('test-key')).rejects.toThrow('Keychain unavailable');
  });

  it('handles missing credentials and rejects corrupt data', async () => {
    get.mockResolvedValueOnce(null).mockResolvedValueOnce({ invalid: true });
    expect(await nativeSessionStorage.getItem('test-key')).toBeNull();
    await expect(nativeSessionStorage.getItem('test-key')).rejects.toThrow('Invalid stored session');
  });
});
