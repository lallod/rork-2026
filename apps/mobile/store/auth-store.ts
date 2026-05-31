import AsyncStorage from "@react-native-async-storage/async-storage";
import { create, createJSONStorage, persist } from "@/lib/zustand-runtime";
import { currentUser, interests } from "@/constants/mock-data";
import { fetchCurrentUserFromApi, updateCurrentUserProfileInApi } from "@/services/api";
import { clearAuthToken } from "@/services/auth-token";
import { DEMO_LOGIN_EMAIL } from "@/lib/demo-access";
import { useAppStore } from "@/store/app-store";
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

export function syncAuthenticatedProfile(user: AuthUser) {
  if (!user.token) {
    resetLocalSessionProfile(user.displayName);
    return;
  }

  useAppStore.getState().updateProfile({
    id: user.uid,
    name: user.displayName
  });

  void fetchCurrentUserFromApi().then((profile) => {
    const nextProfile = {
      ...profile,
      id: user.uid,
      name: profile.name || user.displayName
    };
    const appStore = useAppStore.getState();
    appStore.updateProfile(nextProfile);
    appStore.setLocation(nextProfile.city, nextProfile.country);
  }).catch(() => undefined);
}

function resetLocalSessionProfile(displayName = currentUser.name) {
  const appStore = useAppStore.getState();
  const profile = {
    ...currentUser,
    name: displayName
  };
  appStore.updateProfile(profile);
  appStore.setLocation(profile.city, profile.country);
}

function syncCompletedOnboardingToApi(user: AuthUser) {
  if (!user.token) {
    return;
  }

  const appStore = useAppStore.getState();
  const selectedInterestLabels = appStore.selectedInterestIds
    .map((interestId) => interests.find((interest) => interest.id === interestId)?.label)
    .filter((label): label is string => Boolean(label));
  const profileInterestLabels = appStore.profile.interests.map((interest) => interest.label);
  const interestLabels = selectedInterestLabels.length ? selectedInterestLabels : profileInterestLabels;

  void updateCurrentUserProfileInApi({
    name: appStore.profile.name,
    bio: appStore.profile.bio,
    avatar: appStore.profile.avatar,
    location: `${appStore.city}, ${appStore.country}`,
    interests: interestLabels
  }).then((profile) => {
    const nextProfile = {
      ...profile,
      id: user.uid,
      name: profile.name || appStore.profile.name
    };
    const latestStore = useAppStore.getState();
    latestStore.updateProfile(nextProfile);
    latestStore.setLocation(nextProfile.city, nextProfile.country);
  }).catch(() => undefined);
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
          syncAuthenticatedProfile(user);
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
          syncAuthenticatedProfile(user);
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
          resetLocalSessionProfile();
        } finally {
          set({ loading: false });
        }
      },
      clearError() {
        set({ error: null });
      },
      completeOnboarding() {
        let completedUser: AuthUser | null = null;
        set((state) => {
          completedUser = state.user
            ? {
                ...state.user,
                onboardingComplete: true
              }
            : null;
          return {
            user: state.user
              ? {
                  ...state.user,
                  onboardingComplete: true
                }
              : null
          };
        });
        if (completedUser) {
          syncCompletedOnboardingToApi(completedUser);
        }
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
        resetLocalSessionProfile(displayName);
        set({
          user: {
            uid: "demo-user",
            email: DEMO_LOGIN_EMAIL,
            displayName,
            onboardingComplete: true
          },
          loading: false,
          error: null
        });
      },
      resetDemoSession() {
        void clearAuthToken();
        resetLocalSessionProfile();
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
