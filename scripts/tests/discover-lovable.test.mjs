// Testes da descoberta automática de projetos Lovable (node --test). Sem rede e sem token real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLovableReadme, parseLovableFile, classifyRepos, discover, listOwnerRepos } from '../discover-lovable-repos.mjs';
import { syncProject, validateAll } from '../sync-lovable-growth-ops.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NEW_ID = '53411c98-5589-4f69-a4da-fbdfc4cfcbfb';
const README = `# IS DAY Les Gars\n\nThis project was built with [Lovable](https://lovable.dev).\n\n**Live app**: https://isday-lesgars.lovable.app\n\nContinue in the [Lovable editor](https://lovable.dev/projects/${NEW_ID}).\n`;
const repo = (name, extra = {}) => ({ name, full_name: `best3-mkt/${name}`, created_at: '2026-12-01T10:00:00Z', archived: false, fork: false, ...extra });

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'discovery-'));
  for (const item of ['data', 'docs', 'exports']) fs.cpSync(path.join(root, item), path.join(dir, item), { recursive: true });
  for (const f of fs.readdirSync(root)) if (f.endsWith('.md')) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  return dir;
}

test('lê id, nome e URL publicada do README da Lovable', () => {
  assert.deepEqual(parseLovableReadme(README), { lovableProjectId: NEW_ID, nome: 'IS DAY Les Gars', publicUrl: 'https://isday-lesgars.lovable.app' });
  assert.equal(parseLovableReadme('# Outro projeto\nsem link'), null);
  assert.equal(parseLovableFile(`{"projectId":"${NEW_ID.toUpperCase()}"}`), NEW_ID);
});

test('ignora arquivados, forks, o próprio Growth Ops e repositórios já mapeados; separa os antigos', () => {
  const manifest = [{ lovableProjectId: 'f825726d-8d5d-4820-98f3-d6a6e22b0761', githubRepository: 'best3-mkt/isday-matrizrj' }];
  const { candidates, older } = classifyRepos([
    repo('isday-lesgars'),
    repo('isday-matrizrj'),
    repo('growth-ops-investsmart'),
    repo('arquivada', { archived: true }),
    repo('fork', { fork: true }),
    repo('lp-antiga', { created_at: '2026-10-01T00:00:00Z' }),
  ], manifest, [], '2026-11-30');
  assert.deepEqual(candidates.map(r => r.name), ['isday-lesgars']);
  assert.deepEqual(older, ['best3-mkt/lp-antiga']);
});

test('sem token não faz nada', async () => {
  const report = await discover({ token: '', listRepos: () => { throw new Error('não deveria listar'); } });
  assert.equal(report.enabled, false);
  assert.equal(report.created.length, 0);
});

test('cadastra projeto Lovable novo uma única vez e ignora não-Lovable e já cadastrados', async () => {
  const dir = sandbox();
  const records = JSON.parse(fs.readFileSync(path.join(dir, 'data/registros.json'), 'utf8'));
  // garante que o projeto de teste ainda não existe no sandbox
  const filtered = records.filter(r => (r.extra?.lovableProjectId || r.lovableProjectId) !== NEW_ID);
  fs.writeFileSync(path.join(dir, 'data/registros.json'), JSON.stringify(filtered, null, 2));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'data/lovable-projects.json'), 'utf8')).filter(m => m.lovableProjectId !== NEW_ID);
  fs.writeFileSync(path.join(dir, 'data/lovable-projects.json'), JSON.stringify(manifest, null, 2));

  const repos = [repo('isday-lesgars'), repo('site-institucional'), repo('copia-mesmo-projeto')];
  const read = async (_t, full, file) => {
    if (full.endsWith('site-institucional')) return file === 'README' ? '# Site\nsem Lovable' : null;
    return file === 'README' ? README : null;
  };
  const report = await discover({ token: 'x', rootDir: dir, since: '2026-11-30', listRepos: async () => repos, read, sync: syncProject });
  assert.equal(report.created.length, 1);
  assert.equal(report.created[0].repo, 'best3-mkt/isday-lesgars');
  assert.deepEqual(report.skipped.map(s => s.motivo).sort(), ['não é projeto Lovable', 'projeto já cadastrado']);

  const after = JSON.parse(fs.readFileSync(path.join(dir, 'data/registros.json'), 'utf8'));
  const created = after.filter(r => r.extra?.lovableProjectId === NEW_ID);
  assert.equal(created.length, 1);
  assert.equal(created[0].status, 'A validar');
  assert.equal(created[0].url, 'https://isday-lesgars.lovable.app');

  // segunda rodada: nada novo (sem duplicidade)
  const again = await discover({ token: 'x', rootDir: dir, since: '2026-11-30', listRepos: async () => repos, read, sync: syncProject });
  assert.equal(again.created.length, 0);
  assert.equal(validateAll(dir).valid, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('remix novo com README copiado não some: aparece como possível remix, sem cadastro', async () => {
  const dir = sandbox();
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'data/lovable-projects.json'), 'utf8'));
  const original = manifest.find(m => m.lovableProjectId && m.publicUrl && /lovable\.app/.test(m.publicUrl));
  const sub = original.publicUrl.match(/^https?:\/\/([a-z0-9-]+)\./)[1];
  const readme = `# Remix\n\n**Live app**: ${original.publicUrl}\n\nhttps://lovable.dev/projects/${original.lovableProjectId}\n`;
  const repos = [repo(`${sub}-remix-novo`), repo(sub)];
  const before = fs.readFileSync(path.join(dir, 'data/registros.json'), 'utf8');
  const report = await discover({ token: 'x', rootDir: dir, since: '2026-11-30', listRepos: async () => repos, read: async (_t, _f, file) => (file === 'README' ? readme : null), sync: syncProject });
  assert.equal(report.created.length, 0);
  const remix = report.skipped.find(sk => sk.repo.endsWith('-remix-novo'));
  assert.match(remix.motivo, /possível remix/);
  assert.equal(remix.original, original.growthOpsRecordId);
  assert.equal(fs.readFileSync(path.join(dir, 'data/registros.json'), 'utf8'), before, 'nada cadastrado');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('erro em um repositório não interrompe os demais', async () => {
  const report = await discover({
    token: 'x', rootDir: root, since: '2026-11-30', dryRun: true,
    listRepos: async () => [repo('quebrado'), repo('isday-nova')],
    read: async (_t, full, file) => { if (full.endsWith('quebrado')) throw new Error('timeout'); return file === 'README' ? README.replace(NEW_ID, '11111111-2222-4333-8444-555555555555') : null; },
  });
  assert.equal(report.errors.length, 1);
  assert.equal(report.created.length, 1);
});

test('conta pessoal: /orgs 404 cai para /user/repos e filtra pelo dono', async () => {
  const calls = [];
  const request = async (_t, url) => {
    calls.push(url);
    if (url.startsWith('/orgs/')) return { status: 404, repos: null };
    return { status: 200, repos: [{ ...repo('isday-lesgars'), owner: { login: 'best3-mkt' } }, { ...repo('outra'), full_name: 'terceiro/outra', owner: { login: 'terceiro' } }] };
  };
  const repos = await listOwnerRepos('x', 'best3-mkt', request);
  assert.deepEqual(repos.map(r => r.name), ['isday-lesgars']);
  assert.equal(calls.length, 2);
});

test('organização: usa /orgs quando existe; erro diferente de 404 não é mascarado', async () => {
  const ok = await listOwnerRepos('x', 'org', async () => ({ status: 200, repos: [repo('a')] }));
  assert.equal(ok.length, 1);
  await assert.rejects(listOwnerRepos('x', 'org', async () => ({ status: 401, repos: null })), /HTTP 401/);
});

test('repositórios antigos: só relatório, separando já cadastrados, não-Lovable e faltantes', async () => {
  const knownId = 'f825726d-8d5d-4820-98f3-d6a6e22b0761';
  const missingId = '99999999-2222-4333-8444-555555555555';
  const old = (name) => repo(name, { created_at: '2026-10-01T00:00:00Z' });
  const readmes = {
    'best3-mkt/lp-registrada': README.replace(NEW_ID, knownId),
    'best3-mkt/lp-faltante': README.replace(NEW_ID, missingId),
    'best3-mkt/ponte': '# Ponte\nsem lovable',
  };
  let synced = 0;
  const report = await discover({
    token: 'x', rootDir: root, since: '2026-11-30',
    listRepos: async () => [old('lp-registrada'), old('lp-faltante'), old('ponte')],
    read: async (_t, full, file) => (file === 'README' ? readmes[full] ?? null : null),
    sync: () => { synced++; return { recordId: 'x' }; },
  });
  assert.equal(synced, 0);
  assert.deepEqual(report.olderKnown, ['best3-mkt/lp-registrada']);
  assert.deepEqual(report.olderNotLovable, ['best3-mkt/ponte']);
  assert.deepEqual(report.olderMissing.map(m => m.lovableProjectId), [missingId]);
});

test('troca de nome da conta: repositório já mapeado com o dono antigo continua reconhecido', () => {
  const manifest = [{ lovableProjectId: 'f825726d-8d5d-4820-98f3-d6a6e22b0761', githubRepository: 'gestaobankrio-code/isday-matrizrj' }];
  const { candidates, older } = classifyRepos([repo('isday-matrizrj')], manifest, [], '2026-11-30');
  assert.equal(candidates.length, 0);
  assert.equal(older.length, 0);
});
