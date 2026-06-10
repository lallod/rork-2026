// Essential monkey-patch for @expo/metro-config/babel-transformer resolution
require("./metro-transformer");

const { getDefaultConfig } = require("expo/metro-config");
const { withRorkMetro } = require("@rork-ai/toolkit-sdk/metro");

const config = getDefaultConfig(__dirname);

module.exports = withRorkMetro(config);
