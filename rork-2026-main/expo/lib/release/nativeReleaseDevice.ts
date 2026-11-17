import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { fetch } from 'expo/fetch';
import { Linking, Platform } from 'react-native';
import { NATIVE_RELEASE_CONFIGURATION } from './nativeReleaseConfig';
import { createNativeReleaseClient, type NativeReleaseResult } from './nativeReleaseClient';
import { isNativeReleaseContext } from './nativeReleasePolicy';
import { downloadNativeReleasePolicy } from './nativeReleaseTransport';
import { createNativeReleaseMonitor } from './nativeReleaseMonitor';

function captureBuild() {
  const config = NATIVE_RELEASE_CONFIGURATION;
  if (!config || __DEV__ || (Platform.OS !== 'ios' && Platform.OS !== 'android')
      || Constants.executionEnvironment === 'storeClient') return null;
  if (config.scope.platform !== Platform.OS || config.scope.applicationId !== Application.applicationId
      || config.scope.backendOrigin !== process.env.EXPO_PUBLIC_SUPABASE_URL
      || process.env.EXPO_PUBLIC_AUTH_PROVIDER !== 'supabase') return null;
  const easProject = Constants.easConfig?.projectId;
  const extraProject = Constants.expoConfig?.extra?.eas?.projectId;
  if (!easProject && !extraProject) return null;
  if ((easProject && easProject !== config.scope.projectId) || (extraProject && extraProject !== config.scope.projectId)) return null;
  const context = { scope: config.scope, installed: { version: Application.nativeApplicationVersion, build: Application.nativeBuildVersion },
    nowMs: Date.now(), lastAcceptedRevision: 0, allowedUpdateUrls: config.allowedUpdateUrls };
  if (!isNativeReleaseContext(context)) return null;
  return { scope: { ...context.scope }, installed: { ...context.installed }, allowedUpdateUrls: [...context.allowedUpdateUrls], policyUrl: config.policyUrl };
}

let deviceClient: ReturnType<typeof createNativeReleaseClient> | null = null;
let deviceIdentity: string | null = null;

export function createDeviceNativeReleaseMonitor(onChange: (result: NativeReleaseResult | null) => void) {
  const build = captureBuild();
  if (!build) return null;
  const identity = JSON.stringify(build);
  const isCurrent = () => JSON.stringify(captureBuild()) === identity;
  if (!deviceClient || deviceIdentity !== identity) {
    deviceClient = createNativeReleaseClient(build, build.policyUrl, {
      storage: AsyncStorage, download: (url, signal) => downloadNativeReleasePolicy(fetch, url, signal), now: Date.now, isCurrent,
    });
    deviceIdentity = identity;
  }
  return createNativeReleaseMonitor({ check: deviceClient.check, onChange, now: Date.now, isCurrent, openUrl: url => Linking.openURL(url) });
}
