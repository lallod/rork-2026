import AsyncStorage from "@react-native-async-storage/async-storage";
import { create, createJSONStorage, persist } from "@/lib/zustand-runtime";
import { clearAuthToken } from "@/services/auth-token";
import type { AuthUser, ProfileGender } from "@/types";
import { signInWithEmail, signOutUser, signUpWithEmail } from "@/services/firebase/auth";

type AuthState = {
  user: AuthUser | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, displayName: string, password: string, gender: ProfileGender) => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
  completeOnboarding: () => void;
  restartOnboarding: () => void;
  startDemoSession: (displayName?: string) => void;
  resetDemoSession: () => void;
};

function getAuthErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return "We could not complete sign-in. Check your details and try again.";
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      loading: false,
      error: null,
      async signIn(email, password) {
        set({ loading: true, error: null });
        try {
          const user = await signInWithEmail(email, password);
          set({ user, error: null });
        } catch (error) {
          set({ error: getAuthErrorMessage(error) });
          throw error;
        } finally {
          set({ loading: false });
        }
      },
      async signUp(email, displayName, password, gender) {
        set({ loading: true, error: null });
        try {
          const user = await signUpWithEmail(email, displayName, password, gender);
          set({ user, error: null });
        } catch (error) {
          set({ error: getAuthErrorMessage(error) });
          throw error;
        } finally {
          set({ loading: false });
        }
      },
      async signOut() {
        set({ loading: true, error: null });
        try {
          await signOutUser();
          set({ user: null, error: null });
        } finally {
          set({ loading: false });
        }
      },
      clearError() {
        set({ error: null });
      },
      completeOnboarding() {
        set((state) => ({
          user: state.user
            ? {
                ...state.user,
                onboardingComplete: true
              }
            : null
        }));
      },
      restartOnboarding() {
        set((state) => ({
          user: state.user
            ? {
                ...state.user,
                onboardingComplete: false
              }
            : null
        }));
      },
      startDemoSession(displayName = "Roshna Amin") {
        void clearAuthToken();
        set({
          user: {
            uid: "demo-user",
            email: "demo@kurdlove.app",
            displayName,
            onboardingComplete: true
          },
          loading: false,
          error: null
        });
      },
      resetDemoSession() {
        void clearAuthToken();
        set({
          user: null,
          loading: false,
          error: null
        });
      }
    }),
    {
      name: "KurdLove-auth-store",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        user: state.user
      })
    }
  )
);
