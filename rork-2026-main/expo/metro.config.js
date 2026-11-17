// Essential monkey-patch for @expo/metro-config/babel-transformer resolution
require("./metro-transformer");
require("./metro-image-size-guard.cjs");

const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { withRorkMetro } = require("@rork-ai/toolkit-sdk/metro");

const config = getSentryExpoConfig(__dirname, {
  includeWebReplay: false,
  enableSourceContextInDevelopment: false,
});

module.exports = withRorkMetro(config);
