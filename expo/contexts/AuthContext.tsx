import { useCallback, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import createContextHook from '@nkzw/create-context-hook';

const AUTH_STORAGE_KEY = 'kurdlove.auth';
const USERS_STORAGE_KEY = 'kurdlove.users';

export interface AuthSession {
  userId: string;
  name: string;
  email: string;
}

interface StoredUser {
  userId: string;
  name: string;
  email: string;
  passwordHash: string;
}

export type SessionStatus = 'loading' | 'guest' | 'authenticated';

interface AuthState {
  session: AuthSession | null;
  sessionStatus: SessionStatus;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (name: string, email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signInWithPhone: (phone: string, name?: string) => Promise<{ ok: boolean; error?: string }>;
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

  const signIn = useCallback(async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      return { ok: false, error: 'Email and password are required.' };
    }
    const users = await loadUsers();
    const found = users.find((u) => u.email === trimmedEmail);
    if (!found) {
      return { ok: false, error: 'No account found with this email.' };
    }
    if (found.passwordHash !== simpleHash(password)) {
      return { ok: false, error: 'Incorrect password.' };
    }
    const sess: AuthSession = { userId: found.userId, name: found.name, email: found.email };
    await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sess));
    setSession(sess);
    setSessionStatus('authenticated');
    return { ok: true };
  }, []);

  const signUp = useCallback(async (name: string, email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();
    if (!trimmedName) return { ok: false, error: 'Name is required.' };
    if (!trimmedEmail) return { ok: false, error: 'Email is required.' };
    if (!password || password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    const users = await loadUsers();
    if (users.find((u) => u.email === trimmedEmail)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }
    const newUser: StoredUser = {
      userId: `user_${Date.now()}`,
      name: trimmedName,
      email: trimmedEmail,
      passwordHash: simpleHash(password),
    };
    await saveUsers([...users, newUser]);
    const sess: AuthSession = { userId: newUser.userId, name: newUser.name, email: newUser.email };
    await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(sess));
    setSession(sess);
    setSessionStatus('authenticated');
    return { ok: true };
  }, []);

  const signInWithPhone = useCallback(async (phone: string, name?: string): Promise<{ ok: boolean; error?: string }> => {
    const phoneKey = `phone:${phone.replace(/\s/g, '')}`;
    const users = await loadUsers();
    let found = users.find((u) => u.email === phoneKey);
    if (!found) {
      const displayName = name?.trim() || `User ${phone.slice(-4)}`;
      const newUser: StoredUser = {
        userId: `user_${Date.now()}`,
        name: displayName,
        email: phoneKey,
        passwordHash: simpleHash(phoneKey),
      };
      await saveUsers([...users, newUser]);
      found = newUser;
    }
    const sess: AuthSession = { userId: found.userId, name: found.name, email: found.email };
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
    signInWithPhone,
    signOut,
  }), [session, sessionStatus, signIn, signUp, signInWithPhone, signOut]);
});
