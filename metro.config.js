const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");

const config = getDefaultConfig(__dirname);
const fs = require("fs");
const threePath = fs.realpathSync(path.join(__dirname, "node_modules/three"));

config.resolver.assetExts.push("glb");
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "three" || moduleName === "three/webgpu") {
    return {
      type: "sourceFile",
      filePath: path.resolve(threePath, "build/three.webgpu.js"),
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;