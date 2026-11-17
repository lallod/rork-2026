import { Redirect } from "expo-router";
import { useAuthStore } from "@/store/auth-store";

export default function Index() {
  const user = useAuthStore((state) => state.user);
  return <Redirect href={!user ? "/(auth)" : user.onboardingComplete ? "/(tabs)" : "/(onboarding)"} />;
}
