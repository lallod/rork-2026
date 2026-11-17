const { withMainActivity } = require('expo/config-plugins');

const marker = '// KurdLove: do not restore private content from an Android task snapshot.';

function protectTaskPreview(contents) {
  if (contents.includes(marker)) return contents;
  const anchor = /^([ \t]*)super\.onCreate\((?:null|savedInstanceState)\)[ \t]*$/gm;
  const matches = [...contents.matchAll(anchor)];
  if (matches.length !== 1) throw new Error('Expected one Kotlin MainActivity onCreate call.');
  return contents.replace(anchor, (line, indent) => `${line}\n${indent}${marker}\n${indent}if (android.os.Build.VERSION.SDK_INT >= 33) {\n${indent}  setRecentsScreenshotEnabled(false)\n${indent}}`);
}

module.exports = function withPrivateTaskPreview(config) {
  return withMainActivity(config, mod => {
    if (mod.modResults.language !== 'kt') throw new Error('Private task previews require a Kotlin MainActivity.');
    mod.modResults.contents = protectTaskPreview(mod.modResults.contents);
    return mod;
  });
};
