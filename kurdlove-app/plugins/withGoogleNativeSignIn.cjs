const withGoogleSignIn = require('react-native-nitro-google-signin/app.plugin.js');

module.exports = function withGoogleNativeSignIn(config) {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  // Android uses the explicit web audience and the package/signing registration.
  // iOS additionally needs its client-specific URL scheme compiled into the app.
  // Keep required iOS pod preparation even while sign-in is disabled.
  if (!iosClientId) return withGoogleSignIn(config);
  if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(iosClientId)) {
    throw new Error('Invalid EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
  }
  return withGoogleSignIn(config, { iosUrlScheme: iosClientId.split('.').reverse().join('.') });
};
