const fs = require('node:fs/promises');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod, withInfoPlist } = require('expo/config-plugins');

const resources = {
  'android:fullBackupContent': 'kurdlove_backup_rules',
  'android:dataExtractionRules': 'kurdlove_data_extraction_rules',
};

module.exports = function withPrivateDeviceBackup(config) {
  if (config.android?.allowBackup !== false) {
    throw new Error('KurdLove device storage requires android.allowBackup=false.');
  }
  config = withInfoPlist(config, async mod => {
    if (mod.modResults.RCTAsyncStorageExcludeFromBackup !== true) {
      throw new Error('KurdLove iOS storage requires RCTAsyncStorageExcludeFromBackup=true.');
    }
    // A missing local module (for example, an incomplete build archive) must not
    // generate a binary that silently omits the private-file backup policy.
    const moduleRoot = path.join(__dirname, '../modules/private-device-backup');
    const moduleConfig = JSON.parse(await fs.readFile(path.join(moduleRoot, 'expo-module.config.json'), 'utf8'));
    if (!moduleConfig.platforms?.includes('ios')
      || !moduleConfig.apple?.modules?.includes('PrivateDeviceBackupModule')
      || !moduleConfig.apple?.appDelegateSubscribers?.includes('PrivateDeviceBackupAppDelegateSubscriber')) {
      throw new Error('KurdLove private iOS backup module registration is missing.');
    }
    for (const file of ['KurdLovePrivateDeviceBackup.podspec', 'PrivateEventCoverBackup.swift',
      'PrivateDeviceBackupModule.swift', 'PrivateDeviceBackupAppDelegateSubscriber.swift']) {
      await fs.access(path.join(moduleRoot, 'ios', file));
    }
    return mod;
  });
  config = withAndroidManifest(config, mod => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    if (application.$['android:backupAgent']) {
      throw new Error('A custom backup agent requires a separate KurdLove storage review.');
    }
    for (const [attribute, resource] of Object.entries(resources)) {
      const existing = application.$[attribute];
      const secureStoreResource = attribute === 'android:fullBackupContent'
        ? '@xml/secure_store_backup_rules' : '@xml/secure_store_data_extraction_rules';
      if (existing !== undefined && ![`@xml/${resource}`, secureStoreResource, 'true', 'false'].includes(existing)) {
        throw new Error(`Conflicting device backup policy: ${attribute}.`);
      }
      application.$[attribute] = `@xml/${resource}`;
    }
    // Some Android devices permit transfer even with allowBackup=false.
    application.$['android:allowBackup'] = 'false';
    return mod;
  });
  return withDangerousMod(config, ['android', async mod => {
    const target = path.join(mod.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    await fs.mkdir(target, { recursive: true });
    for (const resource of Object.values(resources)) {
      await fs.copyFile(path.join(__dirname, 'device-backup', `${resource}.xml`), path.join(target, `${resource}.xml`));
    }
    return mod;
  }]);
};
