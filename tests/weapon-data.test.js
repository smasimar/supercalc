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
