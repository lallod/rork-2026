const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const appRequire = require('node:module').createRequire(path.join(root, 'rork-2026-main/expo/package.json'));
const { parseStringPromise } = appRequire('xml2js');
const ts = appRequire('typescript');
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const bytes = (file) => fs.readFileSync(path.join(root, file));
const json = (file) => JSON.parse(bytes(file).toString('utf8'));
const nativeDir = 'docs/verification/c04-candidate146-github-2026-11-17';
const previousFile = 'docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json';
const metadata = json(`${nativeDir}/native-license-metadata.json`);
const metadataCompletion = json(`${nativeDir}/native-license-completion.json`);
const inventory = json(`${nativeDir}/native-license-inventory.json`);
const previous = json(previousFile);
const records = previous.resolutions.filter((x) => x.status === 'NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION');
assert.equal(records.length, 20);
const googleUrl = 'https://developer.android.com/studio/terms.html';
const amazonUrl = 'https://developer.amazon.com/support/legal/pml';
const groups = new Map([[googleUrl, []], [amazonUrl, []]]);
const inputs = [{ file: previousFile, sha256: hash(bytes(previousFile)) }];
function pomRecord(coordinate) {
  const followup = metadataCompletion.followups.find((x) => x.coordinate === coordinate && x.status === 200);
  const record = followup
    ? { ...followup, source: { url: followup.url, cachedFile: followup.cachedFile }, reusedNewerFollowup: true }
    : metadata.libraries.find((x) => x.coordinate === coordinate);
  assert.ok(record?.source?.cachedFile, coordinate);
  assert.equal(hash(bytes(record.source.cachedFile)), record.sha256, coordinate);
  return record;
}
for (const record of records) {
  assert.equal(record.declared.length, 1);
  const url = record.declared[0].url;
  assert.ok(groups.has(url));
  const pom = pomRecord(record.coordinate);
  const library = inventory.libraries.find((x) => x.coordinate === record.coordinate);
  assert.ok(library, record.coordinate);
  groups.get(url).push({
    coordinate: record.coordinate, declaration: record.declared[0],
    pom: { ...pom.source, sha256: pom.sha256 },
    retainedGraphId: library.id,
    classification: 'PROVIDER_CONTRACT_REFERENCE_NOT_OSS_FULLTEXT',
    runtimeUseProved: false, contractAcceptanceProved: false,
  });
}
assert.equal(groups.get(googleUrl).length, 19);
assert.equal(groups.get(amazonUrl).length, 1);
async function dependency(coordinate, expected) {
  const pom = pomRecord(coordinate);
  const parsed = await parseStringPromise(bytes(pom.source.cachedFile).toString('utf8'));
  const list = parsed.project.dependencies?.[0]?.dependency || [];
  const found = list.find((x) => `${x.groupId[0]}:${x.artifactId[0]}:${x.version[0]}` === expected);
  assert.ok(found, `${coordinate} -> ${expected}`);
  return { from: coordinate, to: expected, scope: found.scope?.[0] || 'compile', file: pom.source.cachedFile, sha256: pom.sha256 };
}
function boundSource(file) {
  const current = bytes(file);
  const frozen = bytes(`tmp/c04-web-notices-source-20261118/source/${file}`);
  assert.deepEqual(current, frozen, file);
  const source = { file, sha256: hash(current), matchesFrozen8cf7e6e: true };
  inputs.push(source);
  return current.toString('utf8');
}
(async () => {
  const hybrid = 'com.revenuecat.purchases:purchases-hybrid-common:18.26.0';
  const amazonModule = 'com.revenuecat.purchases:purchases-store-amazon:10.15.1';
  const amazonSdk = 'com.amazon.device:amazon-appstore-sdk:3.0.5';
  const gradleFile = 'rork-2026-main/expo/node_modules/react-native-purchases/android/build.gradle';
  const gradle = bytes(gradleFile).toString('utf8');
  assert.ok(gradle.includes(`implementation '${hybrid}'`));
  const npmPackage = json('rork-2026-main/expo/node_modules/react-native-purchases/package.json');
  const lock = json('tmp/c04-web-notices-source-20261118/source/rork-2026-main/expo/package-lock.json');
  assert.equal(npmPackage.version, lock.packages['node_modules/react-native-purchases'].version);
  inputs.push({ file: gradleFile, sha256: hash(bytes(gradleFile)), packageVersion: npmPackage.version, limitation: 'Installed Gradle declaration; matching lock version is not a fresh package-byte integrity audit' });
  const dependencyChain = [
    { from: `react-native-purchases@${npmPackage.version}`, to: hybrid, file: gradleFile },
    await dependency(hybrid, amazonModule),
    await dependency(amazonModule, amazonSdk),
  ];
  const nativeFile = 'rork-2026-main/expo/lib/payments/nativePurchases.ts';
  const native = boundSource(nativeFile);
  boundSource('rork-2026-main/expo/lib/payments/config.ts');
  const eas = JSON.parse(boundSource('rork-2026-main/expo/eas.json'));
  assert.equal(eas.build.preview.env.EXPO_PUBLIC_PAYMENTS_ENABLED, 'false');
  const ast = ts.createSourceFile(nativeFile, native, ts.ScriptTarget.Latest, true);
  const configureProperties = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.expression.getText(ast) === 'Purchases' && node.expression.name.text === 'configure') {
      assert.equal(node.arguments.length, 1);
      assert.ok(ts.isObjectLiteralExpression(node.arguments[0]));
      const names = node.arguments[0].properties.map((p) => {
        assert.ok(ts.isPropertyAssignment(p));
        return p.name.getText(ast);
      });
      configureProperties.push(names.sort());
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.deepEqual(configureProperties, [['apiKey', 'appUserID']]);
  const sources = [
    {
      id: 'android-sdk-contract', url: googleUrl,
      title: 'Android Software Development Kit License Agreement', displayedRevision: 'April 28, 2026',
      reviewedSections: ['2.1-2.4', '3.1-3.5', '3.8', '4.3', '5.1', '8.1', '13.1'],
      summary: 'Use requires agreement and authority. The license has purpose and redistribution limits, distinguishes separately licensed open-source components, preserves notices, and requires privacy protections and credential confidentiality. API use can carry additional terms. A Maven declaration alone does not demonstrate acceptance or all service-specific rights.',
    },
    {
      id: 'amazon-program-materials', url: amazonUrl,
      title: 'Program Materials License Agreement', displayedRevision: 'January 9, 2020',
      reviewedSections: ['Introduction', '1', '3', '4', '5', '9'],
      summary: 'The agreement covers receipt or use of program materials and requires authority. Incorporation and distribution depend on materials designated for that purpose and applicable documentation. Preserve notices; separate licenses and additional terms may apply. A transitive dependency does not establish that an Amazon account is configured or that all distribution requirements have been satisfied.',
    },
    {
      id: 'google-oss-notices', url: 'https://developers.google.com/android/guides/opensource',
      title: 'Include open source notices',
      summary: 'Google Play services may include or depend on open-source libraries. Their notices remain a developer responsibility separate from a proprietary SDK declaration. This does not require installing a new notices plugin in the frozen app.',
    },
    {
      id: 'revenuecat-store-configuration', url: 'https://www.revenuecat.com/docs/getting-started/configuring-sdk',
      title: 'Configuring the SDK',
      summary: 'RevenueCat documents separate store configuration, including useAmazon for React Native Amazon builds. This is context for the observed configure call, not a substitute for proving runtime behavior or store agreements.',
    },
  ];
  const receipt = {
    format: 'kurdlove-provider-contract-reconciliation-v1', taskIds: ['B06', 'C04'],
    recordedAt: new Date().toISOString(),
    result: 'TECHNICAL_MAPPING_COMPLETE_CONTRACT_DISPOSITION_OPEN',
    candidate: { commit: '8cf7e6ece363b97a7e207c7980c89b1877bc4240', androidVersionCode: 147, changed: false },
    summary: { componentReferences: 20, declaredAgreementGroups: 2, googleComponents: 19, amazonComponents: 1, mappingsVerified: 20, agreementsAcceptedInThisStep: 0, rightsApproved: 0 },
    agreementGroups: [...groups].map(([url, components]) => ({ url, components })),
    sourceReview: { method: 'Read-only public primary documents through browser retrieval; no login or acceptance action', date: '2026-11-18', rawPagesArchived: false, sources, limitation: 'Current public pages do not prove which historical version was accepted by the owner' },
    amazonInclusion: { dependencyChain, sourceConfigureProperties: configureProperties[0], previewPaymentsFlag: false, interpretation: 'The SDK is part of the retained dependency graph through RevenueCat. The inspected configure call does not select Amazon explicitly. This does not prove that every SDK class is shipped or executed, and does not remove license obligations.' },
    remainingDispositions: [
      { class: 'C', group: 'Both declared agreements', prerequisite: 'Document the responsible legal party and an existing valid agreement basis, or obtain explicit scoped acceptance when actually required; a general next message is not recorded as acceptance.', existingScope: 'B06/C04 competent rights acceptance; no new development task' },
      { class: 'B', group: 'Google', prerequisite: 'Bind the intended incorporation/distribution and actually used Google services to their applicable SDK/API terms, preserving the already collected open-source notices. Do not reopen completed Google login or mobile tests for this paperwork.' },
      { class: 'B', group: 'Amazon', prerequisite: 'Resolve incorporation/distribution requirements for the exact transitive SDK and applicable documentation. Lack of explicit Amazon configuration is not itself an exemption.' },
      { class: 'D', group: 'Dependency optimization', prerequisite: 'Removing the Amazon module solely because it is transitive is outside the frozen delivery unless an existing acceptance criterion is demonstrably blocked; no dependency edits are authorized by this receipt.' },
    ],
    preserved: { priorFullTextBindings: 208, unresolvedRootBindings: 48, standardNavigationGap: true, fontAndOtherPlatformGates: true, privateCiAccessStop: true },
    boundaries: { productCodeChanged: false, providerAccountsRead: false, secretsRead: false, accountsCreated: false, agreementsAccepted: false, paymentActivated: false, testsRepeated: false, emailsSent: false, published: false, legalOpinion: false },
    inputs,
  };
  const output = path.join(__dirname, 'completion.json');
  fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ result: receipt.result, ...receipt.summary, exactCandidateSourcesMatched: 3, dependencyEdgesVerified: 3 }));
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
