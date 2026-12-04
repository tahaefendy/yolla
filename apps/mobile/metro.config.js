const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Ortak tipler ve koridor listesi depo kökündeki çekirdek paketten gelir.
config.watchFolders = [path.resolve(__dirname, '../../packages/core')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];

module.exports = config;
