// Testes da descoberta da fonte de leads (node --test). Sem rede, sem token real, sem dados de leads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pickFiles, extractSources, toConversionConfig, discoverLeadSources, recordsBySlug, OUTPUT, EXTRACTOR_VERSION } from '../discover-lead-sources.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHEET = '1XhHD1Y0GqLA4i5hgBr2c5O8AL7JjXPH0l-17gSfjOyQ';
const SHEET2 = '1EsgPnByxoJg2muJALd5nKoHjIgEGTv2rrdTIEB6-6l8';
const EDGE = `const SPREADSHEET_ID = "${SHEET}";\nconst SHEET_RANGE = "Leads!A2:Y";\nawait fetch(\`\${GATEWAY}/v4/spreadsheets/\${SPREADSHEET_ID}/values/\${SHEET_RANGE}:append\`);`;

test('escolhe só arquivos de envio/servidor e ignora testes, ui e gerados', () => {
  const files = pickFiles([
    { type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 900 },
    { type: 'blob', path: 'supabase/functions/submit-lead/capi.test.ts', size: 900 },
    { type: 'blob', path: 'src/components/ui/button.tsx', size: 900 },
    { type: 'blob', path: 'src/routeTree.gen.ts', size: 900 },
    { type: 'blob', path: 'src/components/landing/RegistrationForm.tsx', size: 900 },
    { type: 'blob', path: 'README.md', size: 900 },
    { type: 'tree', path: 'src', size: 0 },
  ]);
  assert.deepEqual(files.sort(), ['src/components/landing/RegistrationForm.tsx', 'supabase/functions/submit-lead/index.ts']);
});

test('acha planilha e aba na função de envio; acha webhook n8n no formulário', () => {
  const found = extractSources([
    { path: 'supabase/functions/submit-lead/index.ts', text: EDGE },
    { path: 'src/components/LeadForm.tsx', text: 'fetch("https://n8n.investsmart.com.br/webhook/fce8c951-5761-4718-a4c3-433a9d4e224e", {})' },
  ]);
  assert.equal(found.spreadsheets.length, 1);
  assert.equal(found.spreadsheets[0].spreadsheetId, SHEET);
  assert.equal(found.spreadsheets[0].tab, 'Leads');
  assert.deepEqual(found.n8nWebhooks, ['https://n8n.investsmart.com.br/webhook/fce8c951-5761-4718-a4c3-433a9d4e224e']);
});

test('converte em fonte do Health Check: 1 planilha → planilha; só n8n → n8n; 2 planilhas → ambíguo', () => {
  assert.deepEqual(toConversionConfig({ spreadsheets: [{ spreadsheetId: SHEET, tab: 'Leads' }], n8nWebhooks: [] }),
    { type: 'google-sheet', spreadsheetId: SHEET, range: "'Leads'", auto: true, origin: 'codigo-da-lp' });
  assert.equal(toConversionConfig({ spreadsheets: [], n8nWebhooks: ['https://n8n.x.com/webhook/a'] }).type, 'n8n');
  assert.equal(toConversionConfig({ spreadsheets: [{ spreadsheetId: SHEET }, { spreadsheetId: SHEET2 }], n8nWebhooks: [] }), null);
  assert.equal(toConversionConfig({ spreadsheets: [], n8nWebhooks: [] }), null);
});

function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lead-sources-'));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'data/lovable-projects.json'), JSON.stringify([
    { lovableProjectId: '53411c98-5589-4f69-a4da-fbdfc4cfcbfb', growthOpsRecordId: 'lp-is-day-les-gars', githubRepository: 'best3-mkt/isday-lesgars' },
    { lovableProjectId: '000df8ec-9177-4749-84b9-4d2dc0fb74b1', growthOpsRecordId: 'lp-simulador', githubRepository: '' },
  ]));
  fs.writeFileSync(path.join(dir, 'data/registros.json'), '[]');
  return dir;
}

test('liga repositório à LP (cadastro ou README), grava fonte e reaproveita quando não houve push', async () => {
  const dir = sandbox();
  let rawCalls = 0;
  const repos = [
    { name: 'isday-lesgars', full_name: 'best3-mkt/isday-lesgars', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
    { name: 'simulador', full_name: 'best3-mkt/simulador', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
    { name: 'site-sem-lp', full_name: 'best3-mkt/site-sem-lp', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
  ];
  const api = {
    listRepos: async () => repos,
    readme: async (_t, full) => (full.endsWith('simulador') ? '# Sim\nhttps://lovable.dev/projects/000df8ec-9177-4749-84b9-4d2dc0fb74b1' : '# outro'),
    tree: async (_t, full) => (full.endsWith('isday-lesgars')
      ? [{ type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 500 }]
      : [{ type: 'blob', path: 'src/lib/lead.ts', size: 500 }]),
    raw: async (_t, full, file) => {
      rawCalls += 1;
      if (file === '.lovable') return null;
      return full.endsWith('isday-lesgars') ? EDGE : 'await fetch("https://n8n.investsmart.com.br/webhook/simulador-2026")';
    },
  };
  const first = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.equal(first.scanned, 2);
  assert.equal(first.mapped, 2);
  assert.deepEqual(first.unmatched, ['best3-mkt/site-sem-lp']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8'));
  assert.equal(saved.sources['lp-is-day-les-gars'].config.spreadsheetId, SHEET);
  assert.equal(saved.sources['lp-simulador'].config.type, 'n8n');
  assert.ok(!JSON.stringify(saved.sources).match(/token|secret|password|apikey|bearer/i), "sem segredos no arquivo gerado");

  const callsBefore = rawCalls;
  const second = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.equal(second.reused, 2);
  assert.equal(second.scanned, 0);
  assert.ok(rawCalls - callsBefore <= 1, 'repositório sem push novo não é relido');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('aba declarada em constante (SHEET_NAME) também é reconhecida', () => {
  const found = extractSources([{ path: 'supabase/functions/submit-to-sheets/index.ts', text: `const SPREADSHEET_ID = '${SHEET2}';\nconst SHEET_NAME = 'Página1';\nconst url = \`\${GW}/v4/spreadsheets/\${SPREADSHEET_ID}/values/\${SHEET_NAME}!A:F:append\`;` }]);
  assert.equal(found.spreadsheets[0].tab, 'Página1');
  assert.equal(toConversionConfig(found).range, "'Página1'");
});

test('aba de exemplo em comentário não vence a constante usada no código', () => {
  const text = `const SPREADSHEET_ID = "${SHEET2}";\nconst SHEET_NAME = "Organico";\n/** Extrai a linha de um range como "Leads!A123:AH123". */\n// ex.: "Outra!A:B"\nconst url = \`\${GW}/spreadsheets/\${SPREADSHEET_ID}/values/\${SHEET_NAME}!A:AH:append\`;`;
  const found = extractSources([{ path: 'src/lib/lead.server.ts', text }]);
  assert.equal(found.spreadsheets[0].tab, 'Organico');
  const url = extractSources([{ path: 'x.ts', text: `const u = "https://docs.google.com/spreadsheets/d/${SHEET2}/edit"; const r = "Leads!A2:Y";` }]);
  assert.equal(url.spreadsheets[0].tab, 'Leads', 'URL com // não é tratada como comentário');
});

test('liga pelo subdomínio publicado: nome exato primeiro, sem hífen só quando não há ambiguidade', () => {
  const map = recordsBySlug([
    { id: 'lp-is-day-atibaia', url: 'https://is-day-atibaia.lovable.app' },
    { id: 'lp-is-day-atibaia-organico', url: 'https://isdayatibaia.lovable.app' },
    { id: 'lp-vasco', url: 'https://maracana-vasco.lovable.app' },
    { id: 'lp-samyr', url: 'https://patrocinio-x.gestaobankrio.workers.dev' },
    { id: 'lp-dominio-proprio', url: 'https://smartcarreiras.com.br/' },
    { id: 'meta-pixel-x', url: 'https://algo.lovable.app' },
  ]);
  assert.equal(map.get('isdayatibaia'), 'lp-is-day-atibaia-organico');
  assert.equal(map.get('is-day-atibaia'), 'lp-is-day-atibaia');
  assert.equal(map.get('Maracana_Vasco'), 'lp-vasco');
  assert.equal(map.get('patrocinio-x'), 'lp-samyr');
  assert.equal(map.get('smartcarreiras'), null, 'domínio próprio não entra');
  assert.equal(map.get('algo'), null, 'só cadastros de LP');
  assert.equal(map.get('is.day.atibaia'), null, 'forma sem hífen ambígua fica de fora');
});

test('repositório sem ID Lovable é ligado pela URL publicada, sem tomar LP já ligada por ID', async () => {
  const dir = sandbox();
  fs.writeFileSync(path.join(dir, 'data/registros.json'), JSON.stringify([
    { id: 'lp-vinhedo', url: 'https://is-day-atibaia-vinhedo.lovable.app' },
    { id: 'lp-simulador', url: 'https://simulador-com-outro-nome.lovable.app' },
  ]));
  const repos = [
    { name: 'is-day-atibaia-vinhedo', full_name: 'best3-mkt/is-day-atibaia-vinhedo', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
    { name: 'simulador', full_name: 'best3-mkt/simulador', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
  ];
  const api = {
    listRepos: async () => repos,
    readme: async (_t, full) => (full.endsWith('/simulador') ? 'https://lovable.dev/projects/000df8ec-9177-4749-84b9-4d2dc0fb74b1' : '# sem id'),
    tree: async () => [{ type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 500 }],
    raw: async (_t, _full, file) => (file === '.lovable' ? null : EDGE),
  };
  const report = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.deepEqual(report.unmatched, []);
  assert.deepEqual(report.matchedByUrl, ['best3-mkt/is-day-atibaia-vinhedo → lp-vinhedo']);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8'));
  assert.equal(saved.sources['lp-vinhedo'].matchedBy, 'url-publicada');
  assert.equal(saved.sources['lp-simulador'].repo, 'best3-mkt/simulador');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('nome exato vence forma sem hífen mesmo quando o repositório parecido vem antes na lista', async () => {
  const dir = sandbox();
  fs.writeFileSync(path.join(dir, 'data/registros.json'), JSON.stringify([
    { id: 'lp-vinhedo', url: 'https://is-day-atibaia-vinhedo.lovable.app' },
  ]));
  const repos = [
    { name: 'isdayatibaiavinhedo', full_name: 'best3-mkt/isdayatibaiavinhedo', default_branch: 'main', pushed_at: '2026-12-02T10:00:00Z' },
    { name: 'is-day-atibaia-vinhedo', full_name: 'best3-mkt/is-day-atibaia-vinhedo', default_branch: 'main', pushed_at: '2026-12-01T10:00:00Z' },
  ];
  const api = {
    listRepos: async () => repos,
    readme: async () => '# sem id',
    tree: async () => [{ type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 500 }],
    raw: async (_t, _full, file) => (file === '.lovable' ? null : EDGE),
  };
  const report = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.deepEqual(report.matchedByUrl, ['best3-mkt/is-day-atibaia-vinhedo → lp-vinhedo']);
  assert.deepEqual(report.unmatched, ['best3-mkt/isdayatibaiavinhedo']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('remix com README copiado: vence o repositório mais antigo; o remix vai para a própria LP pela URL', async () => {
  const dir = sandbox();
  const ORIG = '9d3287a5-2d04-4e65-af6c-6a15372e3b86';
  fs.writeFileSync(path.join(dir, 'data/lovable-projects.json'), JSON.stringify([
    { lovableProjectId: ORIG, growthOpsRecordId: 'lp-atibaia', githubRepository: '' },
  ]));
  fs.writeFileSync(path.join(dir, 'data/registros.json'), JSON.stringify([
    { id: 'lp-atibaia', url: 'https://atibaia-site.lovable.app' },
    { id: 'lp-matriz', url: 'https://isday-matriz.lovable.app' },
  ]));
  const repos = [
    // listagem vem do mais novo para o mais antigo
    { name: 'remix-sem-lp', full_name: 'best3-mkt/remix-sem-lp', default_branch: 'main', created_at: '2026-11-20T00:00:00Z', pushed_at: '2026-11-20T00:00:00Z' },
    { name: 'isday-matriz', full_name: 'best3-mkt/isday-matriz', default_branch: 'main', created_at: '2026-11-10T00:00:00Z', pushed_at: '2026-11-10T00:00:00Z' },
    { name: 'is-day-atibaia', full_name: 'best3-mkt/is-day-atibaia', default_branch: 'main', created_at: '2026-10-01T00:00:00Z', pushed_at: '2026-10-01T00:00:00Z' },
    { name: 'growth-ops-investsmart', full_name: 'best3-mkt/growth-ops-investsmart', default_branch: 'main', created_at: '2026-08-01T00:00:00Z', pushed_at: '2026-12-01T00:00:00Z' },
  ];
  const seen = [];
  const api = {
    listRepos: async () => repos,
    readme: async (_t, full) => { seen.push(full); return `https://lovable.dev/projects/${ORIG}`; },
    tree: async () => [{ type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 500 }],
    raw: async (_t, _full, file) => (file === '.lovable' ? null : EDGE),
  };
  const report = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8')).sources;
  assert.equal(saved['lp-atibaia'].repo, 'best3-mkt/is-day-atibaia', 'o original (mais antigo) fica com a LP do ID');
  assert.equal(saved['lp-matriz'].repo, 'best3-mkt/isday-matriz', 'o remix é ligado à própria LP pelo endereço');
  assert.deepEqual(report.unmatched, ['best3-mkt/remix-sem-lp']);
  assert.ok(!seen.includes('best3-mkt/growth-ops-investsmart'), 'o repositório do Growth Ops não é lido como LP');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('entrada antiga sai quando o repositório foi reavaliado e não aponta mais para a LP', async () => {
  const dir = sandbox();
  fs.writeFileSync(path.join(dir, OUTPUT), JSON.stringify({ sources: {
    'lp-dolarizacao': { recordId: 'lp-dolarizacao', repo: 'best3-mkt/growth-ops-investsmart', pushedAt: 'x', spreadsheets: [], n8nWebhooks: [], config: null },
    'lp-fora-da-lista': { recordId: 'lp-fora-da-lista', repo: 'best3-mkt/repo-apagado', pushedAt: 'x', spreadsheets: [], n8nWebhooks: [], config: null },
    'lp-trocada': { recordId: 'lp-trocada', repo: 'best3-mkt/site', pushedAt: 'x', spreadsheets: [], n8nWebhooks: [], config: null },
  } }));
  const api = {
    listRepos: async () => [{ name: 'site', full_name: 'best3-mkt/site', default_branch: 'main', pushed_at: 'y' }],
    readme: async () => '# sem id',
    tree: async () => [],
    raw: async () => null,
  };
  await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8')).sources;
  assert.ok(!saved['lp-dolarizacao'], 'Growth Ops não é fonte de LP');
  assert.ok(!saved['lp-trocada'], 'repositório reavaliado sem ligação: entrada removida');
  assert.ok(saved['lp-fora-da-lista'], 'repositório não listado nesta rodada: mantém a última leitura');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('falha do GitHub (ex.: 500/limite) preserva a última fonte boa', async () => {
  const dir = sandbox();
  const good = { recordId: 'lp-simulador', repo: 'best3-mkt/simulador', pushedAt: 'old', extractor: EXTRACTOR_VERSION, spreadsheets: [], n8nWebhooks: ['https://n8n.investsmart.com.br/webhook/x'], config: { type: 'n8n', webhookUrl: 'https://n8n.investsmart.com.br/webhook/x', auto: true } };
  fs.writeFileSync(path.join(dir, OUTPUT), JSON.stringify({ sources: { 'lp-simulador': good } }));
  const api = {
    listRepos: async () => [{ name: 'simulador', full_name: 'best3-mkt/simulador', default_branch: 'main', pushed_at: 'new' }],
    readme: async () => { throw new Error('GitHub 500 ao ler README'); },
    tree: async () => [],
    raw: async () => { throw new Error('GitHub 500'); },
  };
  const report = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.equal(report.errors.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8')).sources;
  assert.deepEqual(saved['lp-simulador'].config, good.config);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('mudança na regra de extração relê entradas em cache mesmo sem push novo', async () => {
  const dir = sandbox();
  fs.writeFileSync(path.join(dir, OUTPUT), JSON.stringify({ sources: { 'lp-is-day-les-gars': {
    recordId: 'lp-is-day-les-gars', repo: 'best3-mkt/isday-lesgars', pushedAt: 'same', spreadsheets: [{ spreadsheetId: SHEET, tab: 'Errada', files: [] }], n8nWebhooks: [],
    config: { type: 'google-sheet', spreadsheetId: SHEET, range: "'Errada'", auto: true },
  } } }));
  const api = {
    listRepos: async () => [{ name: 'isday-lesgars', full_name: 'best3-mkt/isday-lesgars', default_branch: 'main', pushed_at: 'same' }],
    readme: async () => '# x',
    tree: async () => [{ type: 'blob', path: 'supabase/functions/submit-lead/index.ts', size: 500 }],
    raw: async (_t, _f, file) => (file === '.lovable' ? null : EDGE),
  };
  const report = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.equal(report.scanned, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8')).sources;
  assert.equal(saved['lp-is-day-les-gars'].config.range, "'Leads'");
  assert.equal(saved['lp-is-day-les-gars'].extractor, EXTRACTOR_VERSION);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sem token não faz nada', async () => {
  const report = await discoverLeadSources({ token: '', api: { listRepos: () => { throw new Error('não deveria listar'); } } });
  assert.equal(report.enabled, false);
});

let hasPlaywright = true;
try { require.resolve('playwright'); } catch { hasPlaywright = false; }

// O Health Check carrega o Playwright; no workflow de sync (sem Playwright) este teste é pulado.
test('Health Check usa a fonte lida do código quando a LP não tem fonte documentada', { skip: !hasPlaywright && 'Playwright ausente' }, async () => {
  const hc = require(path.join(root, 'scripts/health-check-lps.cjs'));
  const record = { id: 'lp-x', extra: {} };
  const auto = { 'lp-x': { config: { type: 'google-sheet', spreadsheetId: SHEET, range: "'Leads'", auto: true } } };
  const withAuto = await hc.conversionFor(record, {}, {}, { funnel: { requests: [] } }, auto);
  assert.equal(withAuto.source, 'google-sheet');
  assert.match(withAuto.reason, /GOOGLE_SERVICE_ACCOUNT_JSON/);

  const scannedNoSource = await hc.conversionFor(record, {}, {}, { funnel: { requests: [] } }, { 'lp-x': { config: null } });
  assert.equal(scannedNoSource.status, 'Não monitorada');
  assert.match(scannedNoSource.reason, /código da LP não grava/);

  const manual = await hc.conversionFor(record, { 'lp-x': { type: 'google-sheet', spreadsheetId: SHEET2 } }, {}, { funnel: { requests: [] } }, auto);
  assert.equal(manual.source, 'google-sheet', 'conversion-sources.json tem prioridade');
});
