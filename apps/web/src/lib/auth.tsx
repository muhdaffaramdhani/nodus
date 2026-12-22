import { authConfigResponseSchema, authMeResponseSchema, type AuthMeResponse } from '@nodus/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { setAuthAccessToken, setHostedMode, setUnauthorizedHandler } from './auth-token';
import { getHostedSupabaseClient } from './supabase';

export type AppAuthMode = 'local' | 'hosted';

export interface AuthState {
  mode: AppAuthMode;
  loading: boolean;
  isAuthenticated: boolean;
  user: AuthMeResponse | null;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<AppAuthMode>('local');
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthMeResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const hostedConfigRef = useRef<{ supabaseUrl: string; supabaseAnonKey: string } | null>(null);
  const accessTokenRef = useRef<string | null>(null);

  const verifyServerSession = useCallback(async (accessToken: string): Promise<boolean> => {
    accessTokenRef.current = accessToken;
    setAuthAccessToken(accessToken);
    const res = await fetch('/api/me', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setAuthAccessToken(null);
      setUser(null);
      setAuthError(
        body.error ?? 'Akses ditolak. Pastikan akun Google Anda terdaftar pada daftar akses.',
      );
      return false;
    }
    const parsed = authMeResponseSchema.parse(body);
    setUser(parsed);
    setAuthError(null);
    return true;
  }, []);

  const signOut = useCallback(async () => {
    setAuthAccessToken(null);
    setUser(null);
    if (hostedConfigRef.current) {
      const client = await getHostedSupabaseClient(
        hostedConfigRef.current.supabaseUrl,
        hostedConfigRef.current.supabaseAnonKey,
      );
      await client.auth.signOut();
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthAccessToken(null);
      setUser(null);
      setAuthError('Sesi masuk Anda berakhir. Silakan masuk kembali.');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    async function init() {
      try {
        const res = await fetch('/api/auth/config');
        const raw = await res.json();
        const config = authConfigResponseSchema.parse(raw);

        if (!active) {
          return;
        }

        if (config.mode === 'local') {
          setHostedMode(false);
          setMode('local');
          setUser({ user_id: 'local', email: null, role: 'user' });
          setLoading(false);
          return;
        }

        setHostedMode(true);
        setMode('hosted');
        hostedConfigRef.current = {
          supabaseUrl: config.supabaseUrl,
          supabaseAnonKey: config.supabaseAnonKey,
        };

        const client = await getHostedSupabaseClient(config.supabaseUrl, config.supabaseAnonKey);

        // Tangkap pesan error OAuth dari query string bila ada (mis. akses dibatalkan)
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const oauthError = params.get('error_description') ?? params.get('error');
          if (oauthError) {
            setAuthError('Login Google dibatalkan atau gagal. Silakan coba lagi.');
          }
        }

        const { data } = await client.auth.getSession();
        if (!active) {
          return;
        }

        if (data.session?.access_token) {
          const ok = await verifyServerSession(data.session.access_token);
          if (!ok && active) {
            await client.auth.signOut();
          }
        }

        const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
          if (!active) {
            return;
          }
          if (!session?.access_token) {
            setAuthAccessToken(null);
            setUser(null);
            return;
          }
          void verifyServerSession(session.access_token).then((ok) => {
            if (!ok && active) {
              void client.auth.signOut();
            }
          });
        });

        unsubscribe = () => listener.subscription.unsubscribe();
      } catch {
        if (active) {
          setAuthError('Gagal memuat konfigurasi autentikasi server.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void init();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [verifyServerSession]);

  const signInWithGoogle = useCallback(async () => {
    if (!hostedConfigRef.current) {
      return;
    }
    setSigningIn(true);
    setAuthError(null);
    try {
      const client = await getHostedSupabaseClient(
        hostedConfigRef.current.supabaseUrl,
        hostedConfigRef.current.supabaseAnonKey,
      );
      const redirectTo = `${window.location.origin}/login`;
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        setAuthError('Gagal memulai login Google. Silakan coba lagi.');
        setSigningIn(false);
      }
    } catch {
      setAuthError('Gagal memulai login Google. Silakan coba lagi.');
      setSigningIn(false);
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const refreshUser = useCallback(async () => {
    if (mode !== 'hosted' || !accessTokenRef.current) {
      return;
    }
    await verifyServerSession(accessTokenRef.current);
  }, [mode, verifyServerSession]);

  const value = useMemo<AuthState>(
    () => ({
      mode,
      loading,
      isAuthenticated: mode === 'local' || user !== null,
      user,
      authError,
      signingIn,
      signInWithGoogle,
      signOut,
      clearAuthError,
      refreshUser,
    }),
    [
      mode,
      loading,
      user,
      authError,
      signingIn,
      signInWithGoogle,
      signOut,
      clearAuthError,
      refreshUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
