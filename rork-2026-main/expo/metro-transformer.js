const Module = require("module");
const path = require("path");

const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveExpoMetroTransformer(request, parent, isMain, options) {
  if (request === "@expo/metro-config/babel-transformer") {
    try {
      return originalResolveFilename.call(this, request, parent, isMain, options);
    } catch {
      const expoRoot = path.dirname(require.resolve("expo/package.json"));
      return path.join(expoRoot, "node_modules", "@expo", "metro-config", "build", "babel-transformer.js");
    }
  }

  return originalResolveFilename.call(this, request, parent, isMain, options);
};

module.exports = require("@rork-ai/toolkit-sdk/metro-transformer");
