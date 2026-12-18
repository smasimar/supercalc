import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  getItem() { return null; },
  setItem() {}
};

const { ingestMatrix, inferPatchVersion, state } = await import('../weapons/data.js');

test('ingestMatrix strips a UTF-8 BOM from the first header cell', () => {
  ingestMatrix([
    ['\uFEFFType', 'Name', 'RPM', 'Atk Type', 'DMG', 'DUR', 'AP'],
    ['Primary', 'Liberator', '920', 'projectile', '90', '22', '2']
  ]);

  assert.equal(state.keys.typeKey, 'Type');
  assert.equal(state.keys.nameKey, 'Name');
});

test('ingestMatrix keeps grouped weapon code metadata', () => {
  ingestMatrix([
    ['Type', 'Sub', 'Code', 'Name', 'RPM', 'Atk Type', 'DMG', 'DUR', 'AP'],
    ['Primary', 'AR', 'AR-23A', 'Liberator Carbine', '920', 'projectile', '90', '22', '2']
  ]);

  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0].code, 'AR-23A');
});

test('ingestMatrix reads Subtype and splits Traits into an index', () => {
  ingestMatrix([
    ['Type', 'Subtype', 'Code', 'Name', 'Traits', 'Atk Type', 'DMG', 'DUR', 'AP'],
    ['Primary', 'Explosive', 'R-36', 'Eruptor', 'Explosive \u2022 Heavy Armor Penetrating', 'projectile', '230', '115', '4'],
    ['Primary', 'Explosive', 'R-36', 'Eruptor', '', 'explosion', '225', '225', '3'],
    ['Throwable', 'Special', 'G-123', 'Thermite', 'Explosive \u2022 Anti-Tank \u2022 Sticky', 'explosion', '2000', '2000', '7']
  ]);

  const [eruptor, thermite] = state.groups;
  assert.equal(eruptor.sub, 'Explosive');
  assert.deepEqual(eruptor.traits, ['Explosive', 'Heavy Armor Penetrating']);
  assert.deepEqual(thermite.traits, ['Explosive', 'Anti-Tank', 'Sticky']);
  assert.equal(state.traitIndex.get('explosive').size, 2);
  assert.deepEqual([...state.traitIndex.get('anti-tank')], [thermite]);
});

test('compareTypes and compareSubtypes follow the wiki navbox order', async () => {
  const { compareTypes, compareSubtypes } = await import('../weapons/data.js');
  const types = ['Stratagem', 'Throwable', 'Primary', 'Secondary'].sort(compareTypes);
  assert.deepEqual(types, ['Primary', 'Secondary', 'Throwable', 'Stratagem']);
  const subs = ['Sentry', 'Support Weapons', 'Orbital', 'Eagle'].sort(compareSubtypes);
  assert.deepEqual(subs, ['Orbital', 'Eagle', 'Support Weapons', 'Sentry']);
});

test('inferPatchVersion extracts a version token from a local filename', () => {
  assert.equal(
    inferPatchVersion(null, './weapons/Helldivers 2 Weapon Data - 1.006.003.csv'),
    '1.006.003'
  );
  assert.equal(inferPatchVersion(null, './weapons/weapondata.csv'), null);
});

test('inferPatchVersion still supports content-disposition filenames', () => {
  assert.equal(
    inferPatchVersion(
      'attachment; filename=\"Helldivers 2 Weapon Data - 1.006.003.csv\"',
      './weapons/weapondata.csv'
    ),
    '1.006.003'
  );
});

test('loadCSV reads the in-repo CSV and takes the patch from the meta file', async () => {
  const { loadCSV } = await import('../weapons/data.js');
  const files = {
    './weapons/weapondata.csv': 'Type,Sub,Code,Name,RPM,Atk Type,Atk Name,DMG,DUR,AP\nPrimary,AR,AR-23,Liberator,640,projectile,AR-23_P,90,22,2\n',
    './weapons/weapondata.meta.json': '{"patch": "1.007.203"}'
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({
    ok: url in files,
    status: url in files ? 200 : 404,
    headers: { get: () => null },
    text: async () => files[url],
    json: async () => JSON.parse(files[url])
  });
  try {
    await loadCSV();
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(state.patchVersion, '1.007.203');
  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0].rows[0]['Atk Name'], 'AR-23_P');
});

test('groupHasApInRange matches a weapon when any attack AP is in the range', async () => {
  const { groupHasApInRange } = await import('../weapons/table.js');
  ingestMatrix([
    ['Type', 'Subtype', 'Code', 'Name', 'Traits', 'Atk Type', 'DMG', 'DUR', 'AP'],
    ['Primary', 'Explosive', 'R-36', 'Eruptor', 'Explosive', 'projectile', '230', '115', '4'],
    ['Primary', 'Explosive', 'R-36', 'Eruptor', 'Explosive', 'explosion', '225', '225', '3']
  ]);
  const [eruptor] = state.groups;
  assert.equal(groupHasApInRange(eruptor, 4, 10), true);
  assert.equal(groupHasApInRange(eruptor, 0, 3), true);
  assert.equal(groupHasApInRange(eruptor, 5, 10), false);
});

test('displayColumns merges the label columns into one Weapon column and puts RPM before DMG', async () => {
  const { displayColumns, WEAPON_COLUMN, atkTypeShort } = await import('../weapons/table.js');
  ingestMatrix([
    ['Type', 'Subtype', 'Code', 'Name', 'Traits', 'RPM', 'Atk Type', 'Atk Name', 'DMG', 'DUR', 'AP'],
    ['Primary', 'Explosive', 'R-36', 'Eruptor', 'Explosive', '32', 'projectile', 'R-36_P', '230', '115', '4']
  ]);
  assert.deepEqual(displayColumns(), [WEAPON_COLUMN, 'Atk Type', 'RPM', 'DMG', 'DUR', 'AP']);
  assert.equal(atkTypeShort('projectile'), 'PRJ');
  assert.equal(atkTypeShort('explosion'), 'EXP');
  assert.equal(atkTypeShort('custom'), 'CUSTOM');
});
