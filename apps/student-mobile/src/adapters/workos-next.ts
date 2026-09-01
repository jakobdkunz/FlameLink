import { useAuth as useWorkOSAuth } from '@workos-inc/authkit-react';

export function useAuth() {
  const auth = useWorkOSAuth();
  return {
    ...auth,
    loading: auth.isLoading,
  };
}

export function useAccessToken() {
  const auth = useWorkOSAuth();
  return {
    accessToken: null as string | null,
    loading: auth.isLoading,
    getAccessToken: auth.getAccessToken,
  };
}
