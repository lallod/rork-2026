const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let source = fs.readFileSync(path.join(__dirname, 'b01-location-inline123-20261107.cjs'), 'utf8');
source = source.replaceAll('122', '__PRIOR__').replaceAll('123', '144').replaceAll('__PRIOR__', '143');
const replace = (before, after) => { assert(source.includes(before), before); source = source.replaceAll(before, () => after); };
for (const [before, after] of [
  ["candidateName = 'b01-location-alerts143-20261106'", "candidateName = 'b01-location-alerts122-20261106'"],
  ['b01-location-inline144-2026-11-07', 'b01-profile-error144-2026-11-12'],
  ['b01-location-source143-20261107', 'b01-profile-error-prior143-20261112'],
  ['b01-location-inline144-20261107.apk', 'b01-profile-error144-20261112.apk'],
  ['b01-location-inline144-libraries-20261107', 'b01-profile-error144-libraries-20261112'],
  ["read('docs/verification/b01-location-alerts-build-2026-11-06/candidate.json')", "read('docs/verification/b01-earlyphotos143-2026-11-11/candidate.json')"],
  ["read('docs/verification/b01-location143-resolution-2026-11-07/completion.json').localFix", "read('docs/verification/b01-profile-sign143-2026-11-12/local-fix.json')"],
  ['docs/verification/b01-location143-resolution-2026-11-07/completion.json', 'docs/verification/b01-profile-sign143-2026-11-12/local-fix.json'],
  ['tmp/b01-location-alerts143-20261106.apk', 'tmp/b01-earlyphotos143-20261111.apk'],
  ['e25ab43bbb2e1a60adfacfdf1e8186330570e18b837e5ffb986f49502ffcaf52', '3cf0764b1ff2507132b290e161f28c838d61f383df6f4ec0b8f0841c39eb1dd8'],
  ['app/onboarding-profile.tsx', 'app/edit-profile.tsx'],
  ['fix.passedTests, 125', 'fix.passedTests, 85'],
  ['localChecksReusedByExactHashes: 125', 'localChecksReusedByExactHashes: 85'],
  ['Render location-specific errors beside the city field, clear them on edit/retry/success', 'Expose current profile load errors through the existing editor account gate, retaining account separation and the existing Retry action'],
  ['kurdlove-location-inline144@2026-11-07', 'kurdlove-profile-error144@2026-11-12'],
]) replace(before, after);
module._compile(source, __filename);
