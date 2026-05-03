import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import createContextHook from '@nkzw/create-context-hook';

const AUTH_STORAGE_KEY = 'kurdlove.auth';
const USERS_STORAGE_KEY = 'kurdlove.users';

type AuthProviderType = 'email' | 'google' | 'phone';

export interface AuthSession {
  userId: string;
  name: string;
  email: string;
  provider: AuthProviderType;
}

interface StoredUser {
  userId: string;
  name: string;
  email: string;
  passwordHash: string;
  provider: AuthProviderType;
}

export type SessionStatus = 'loading' | 'guest' | 'authenticated';

interface AuthState {
  session: AuthSession | null;
  sessionStatus: SessionStatus;
  signIn: (identifier: string, password: string, provider?: AuthProviderType) => Promise<{ ok: boolean; error?: string }>;
  signUp: (name: string, identifier: string, password: string, provider?: AuthProviderType) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
}

function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return hash.toString(36);
}

async function loadUsers(): Promise<StoredUser[]> {
  try {
    const raw = await AsyncStorage.getItem(USERS_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as StoredUser[];
  } catch {
    return [];
  }
}

async function saveUsers(users: StoredUser[]): Promise<void> {
  await AsyncStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
}

function normalizeIdentifier(identifier: string, provider: AuthProviderType): string {
  const trimmed = identifier.trim();
  if (provider === 'phone') {
    return trimmed.replace(/\s+/g, '').replace(/-/g, '');
  }
  return trimmed.toLowerCase();
}

export const [AuthProvider, useAuth] = createContextHook<AuthState>(() => {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>('loading');

  useEffect(() => {
    let mounted = true;
    const hydrate = async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
        if (raw && mounted) {
          const parsed = JSON.parse(raw) as AuthSession;
          if (parsed.userId && parsed.email && parsed.name) {
            setSession(parsed);
            setSessionStatus('authenticated');
            return;
          }
        }
      } catch {
      }
      if (mounted) setSessionStatus('guest');
    };
    void hydrate();
    return () => { mounted = false; };
  }, []);

  const signIn = useCallback(async (identifier: string, password: string, provider: AuthProviderType = 'email'): Promise<{ ok: boolean; error?: string }> => {
    const normalized = normalizeIdentifier(identifier, provider);
    if (!normalized || !password) {
      return { ok: false, error: 'All required fields must be filled in.' };
    }
    const users = await loadUsers();
    const found = users.find((u) => u.email === normalized);
    if (!found) {
      return { ok: false, error: 'No account found with this login.' };
    }
    if (found.passwordHash !== simpleHash(password)) {
      return { ok: false, error: 'Incorrect password.' };
    }
    const sess: AuthSession = { userId: found.userId, name: found.name, email: found.email, provider: found.provider };
    await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sess));
    setSession(sess);
    setSessionStatus('authenticated');
    return { ok: true };
  }, []);

  const signUp = useCallback(async (name: string, identifier: string, password: string, provider: AuthProviderType = 'email'): Promise<{ ok: boolean; error?: string }> => {
    const normalized = normalizeIdentifier(identifier, provider);
    const trimmedName = name.trim();
    if (!trimmedName) return { ok: false, error: 'Name is required.' };
    if (!normalized) return { ok: false, error: 'Email or phone number is required.' };
    if (!password || password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    const users = await loadUsers();
    if (users.find((u) => u.email === normalized)) {
      return { ok: false, error: 'An account with this login already exists.' };
    }
    const newUser: StoredUser = {
      userId: `user_${Date.now()}`,
      name: trimmedName,
      email: normalized,
      passwordHash: simpleHash(password),
      provider,
    };
    await saveUsers([...users, newUser]);
    const sess: AuthSession = { userId: newUser.userId, name: newUser.name, email: newUser.email, provider: newUser.provider };
    await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sess));
    setSession(sess);
    setSessionStatus('authenticated');
    return { ok: true };
  }, []);

  const signOut = useCallback(async () => {
    await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
    setSession(null);
    setSessionStatus('guest');
  }, []);

  return useMemo(() => ({
    session,
    sessionStatus,
    signIn,
    signUp,
    signOut,
  }), [session, sessionStatus, signIn, signUp, signOut]);
});