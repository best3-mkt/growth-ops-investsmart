// Testes da descoberta da fonte de leads (node --test). Sem rede, sem token real, sem dados de leads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { pickFiles, extractSources, toConversionConfig, discoverLeadSources, recordsBySlug, extractTracking, pickTrackingFiles, OUTPUT } from '../discover-lead-sources.mjs';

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

  // Leitura anterior à v1.3 (sem "tracking") é refeita uma vez, mesmo sem push novo.
  const old = JSON.parse(fs.readFileSync(path.join(dir, OUTPUT), 'utf8'));
  delete old.sources['lp-simulador'].tracking;
  fs.writeFileSync(path.join(dir, OUTPUT), JSON.stringify(old));
  assert.equal((await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api })).scanned, 1);

  const callsBefore = rawCalls;
  const second = await discoverLeadSources({ token: 'x', owner: 'best3-mkt', rootDir: dir, api });
  assert.equal(second.reused, 2);
  assert.equal(second.scanned, 0);
  assert.ok(rawCalls - callsBefore <= 1, 'repositório sem push novo não é relido');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('padrão v1.3: lê do código o contrato v2 do hub e o descarte de IP da Cloudflare', () => {
  const payload = 'const p = { versao: "2", fbp, fbc, client_ip_address: ip, client_user_agent: ua, gclid: "", wbraid: "", gbraid: "" };';
  const send = 'fetch("https://n8n.investsmart.com.br/webhook/lp-leads", { headers: { "x-lp-token": t } })';
  const ip = 'const CLOUDFLARE = ["2a06:98c0::/29"];';
  const files = (...texts) => texts.map((text, i) => ({ path: `src/lib/${i}.ts`, text }));
  assert.deepEqual(extractTracking(files(payload, send, ip)), { hub: true, v2: true, missing: [], ipFilter: true });
  assert.deepEqual(extractTracking(files('const p = { versao: "1", gclid };\n// versao: "2" fbp', send)),
    { hub: true, v2: false, missing: ['fbp', 'fbc', 'client_ip_address', 'client_user_agent', 'wbraid', 'gbraid'], ipFilter: false });
  assert.equal(extractTracking(files('const a = 1;')).hub, false);
  assert.deepEqual(pickTrackingFiles([
    { type: 'blob', path: 'src/lib/client-ip.ts', size: 10 }, { type: 'blob', path: 'src/lib/client-ip.test.ts', size: 10 },
    { type: 'blob', path: 'src/lib/lead.ts', size: 10 }, { type: 'blob', path: 'src/lib/tracking.ts', size: 10 },
  ], ['src/lib/tracking.ts']), ['src/lib/client-ip.ts']);
});

test('aba declarada em constante (SHEET_NAME) também é reconhecida', () => {
  const found = extractSources([{ path: 'supabase/functions/submit-to-sheets/index.ts', text: `const SPREADSHEET_ID = '${SHEET2}';\nconst SHEET_NAME = 'Página1';\nconst url = \`\${GW}/v4/spreadsheets/\${SPREADSHEET_ID}/values/\${SHEET_NAME}!A:F:append\`;` }]);
  assert.equal(found.spreadsheets[0].tab, 'Página1');
  assert.equal(toConversionConfig(found).range, "'Página1'");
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
    { id: 'lp-simulador', url: 'https://simulador.lovable.app' },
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
