const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const birthday = loadSource('rork-2026-main/expo/lib/profile/birthday.ts');
const { getProfileCompletionReport } = loadSource('rork-2026-main/expo/lib/profiles/profileCompletion.ts', {
  imports: { '@/lib/profile/birthday': birthday },
});
const results = [];
function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', message: error.message }); }
}
const now = new Date('2026-09-11T12:00:00Z');
for (const value of ['1990-99-99', '1990-02-30', '1991-02-29', '1900-02-29', '2000-04-31', '2000-00-15', '2000-12-00', '2000-1-01', '2000-01-01junk']) {
  test(`Impossible or malformed birthday rejected: ${value}`, () => {
    assert.equal(birthday.isValidBirthDate(value, now), false);
    assert.equal(birthday.calculateAgeFromBirthDate(value, now), 0);
    assert.equal(birthday.formatBirthDate(value), '');
  });
}
test('Leap day and birthday boundaries use calendar dates', () => {
  assert.equal(birthday.calculateAgeFromBirthDate('2000-02-29', new Date('2026-02-28T23:59:59Z')), 25);
  assert.equal(birthday.calculateAgeFromBirthDate('2000-02-29', new Date('2026-03-01T00:00:00Z')), 26);
  assert.equal(birthday.isValidBirthDate('2008-09-11', now), true);
  assert.equal(birthday.isValidBirthDate('2008-09-12', now), false);
  assert.equal(birthday.isValidBirthDate('1925-09-11', now), false);
  assert.equal(birthday.isValidBirthDate('1925-09-12', now), true);
  assert.equal(birthday.formatBirthDate('2000-02-29'), '29.02.2000');
});
function profile(overrides) {
  return { name: 'Fixture', age: 30, birthDate: '1996-01-01', gender: 'female', location: 'Oslo, Norway',
    latitude: 59.9, longitude: 10.7, bio: 'A long enough fixture bio', aboutMe: 'A long enough fixture introduction.',
    dating: { lookingFor: 'marriage', relationshipStatus: 'single' }, photos: ['https://fixture.invalid/photo.jpg'],
    interests: ['music', 'art', 'travel'], kurdishCulture: {}, ...overrides };
}
for (const value of ['2000-02-30', '2099-01-01']) {
  test(`Completion cannot trust cached age over birthday: ${value}`, () => {
    const report = getProfileCompletionReport(profile({ birthDate: value }));
    assert.ok(report.missingRequiredFields.some((field) => field.key === 'birthDate'));
    assert.equal(report.canUseSwipe, false);
  });
}
for (const coordinates of [{ latitude: 91, longitude: 10 }, { latitude: 59, longitude: -181 }, { latitude: NaN, longitude: 10 }]) {
  test(`Invalid coordinates rejected: ${JSON.stringify(coordinates)}`, () => {
    assert.ok(getProfileCompletionReport(profile(coordinates)).missingRequiredFields.some((field) => field.key === 'coordinates'));
  });
}
test('Valid coordinates and legacy age-only profiles remain supported', () => {
  assert.equal(getProfileCompletionReport(profile({ latitude: 0, longitude: 0 })).canUseSwipe, true);
  assert.equal(getProfileCompletionReport(profile({ birthDate: undefined })).canUseSwipe, true);
});
console.log(JSON.stringify({ scope: 'isolated profile validation', results }, null, 2));
if (results.some((result) => result.status !== 'PASS')) process.exitCode = 1;
