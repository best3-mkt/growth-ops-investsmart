#!/usr/bin/env node
/*
 * Descoberta automática da FONTE DE LEADS de cada LP (para o "Sem conversão / dias sem conversão").
 *
 * Por que existe: o Health Check só mede há quantos dias uma LP não recebe lead se souber onde o lead
 * cai (planilha Google ou workflow n8n). Até 01/12/2026, 46 das 64 LPs não tinham isso documentado,
 * embora o destino esteja no próprio código da LP (ex.: SPREADSHEET_ID na função submit-lead).
 *
 * O que faz (somente leitura, com o token GROWTH_OPS_DISCOVERY_TOKEN):
 *   1. lista os repositórios da conta (dono = GITHUB_REPOSITORY_OWNER);
 *   2. liga cada repositório à LP cadastrada pelo ID do projeto Lovable (README/.lovable) ou pelo
 *      githubRepository do cadastro;
 *   3. lê só os arquivos de servidor/formulário e procura: ID de planilha Google (+ aba) e webhook n8n;
 *   4. grava data/lead-sources.auto.json (sem tokens, sem dados de leads), que o Health Check usa
 *      quando a LP não tem fonte em data/conversion-sources.json nem no cadastro.
 * Repositório sem push novo desde a última leitura não é relido (economiza chamadas).
 *
 * Uso: node scripts/discover-lead-sources.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ORG, listOwnerRepos, parseLovableReadme, parseLovableFile } from './discover-lovable-repos.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(__dirname, '..');
export const OUTPUT = 'data/lead-sources.auto.json';
// Versão da extração: ao mudar as regras de leitura (ex.: aba), sobe o número e as entradas em cache são relidas
// mesmo sem push novo na LP.
export const EXTRACTOR_VERSION = 2;
const MAX_FILES = 45;
const MAX_FILE_BYTES = 200_000;

const SHEET_PATTERNS = [
  /docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{25,})/g,
  /\/v4\/spreadsheets\/([a-zA-Z0-9_-]{25,})/g,
  /(?:SPREADSHEET_ID|SHEET_ID|spreadsheetId|sheetId)\s*[:=]\s*["'`]([a-zA-Z0-9_-]{25,})["'`]/g,
];
const RANGE_PATTERN = /["'`]'?([A-Za-zÀ-ÿ0-9 _.-]{1,60})'?!\$?[A-Z]{1,3}\$?\d*:\$?[A-Z]{1,3}\$?\d*["'`]/g;
// Aba declarada numa constante (ex.: const SHEET_NAME = 'Página1'; usada depois em `${SHEET_NAME}!A:E`).
const TAB_CONST_PATTERN = /(?:SHEET_NAME|SHEET_TAB|TAB_NAME|sheetName|sheetTab|tabName)\s*[:=]\s*["'`]([A-Za-zÀ-ÿ0-9 _.-]{1,60})["'`]/g;
const N8N_PATTERN = /https:\/\/n8n\.[a-z0-9.-]+\/webhook(?:-test)?\/[A-Za-z0-9_\-/]+/g;

/** Arquivos que costumam conter o envio do lead (servidor, funções, formulários, libs). */
export function pickFiles(tree) {
  const relevant = (tree || []).filter(e => e.type === 'blob'
    && /\.(ts|tsx|js|mjs|cjs)$/.test(e.path)
    && (e.size || 0) <= MAX_FILE_BYTES
    && /^(supabase\/functions\/|src\/|server\/|api\/|functions\/|netlify\/|worker)/.test(e.path)
    && !/(\.test\.|\.spec\.|__tests__|\/tests?\/|components\/ui\/|\.d\.ts$|routeTree\.gen)/.test(e.path));
  const score = p => (/(lead|submit|sheet|planilha|webhook|server|functions|inscri|cadastro|form|api|n8n)/i.test(p) ? 0 : 1);
  return relevant.sort((a, b) => score(a.path) - score(b.path) || a.path.length - b.path.length).slice(0, MAX_FILES).map(e => e.path);
}

/** Extrai planilhas (com aba, quando o código informa) e webhooks n8n de um conjunto de arquivos. */
export function extractSources(files) {
  const sheets = new Map();
  const webhooks = new Set();
  for (const { path: file, text } of files) {
    if (!text) continue;
    const ids = new Set();
    for (const re of SHEET_PATTERNS) for (const m of text.matchAll(re)) ids.add(m[1]);
    // Comentários costumam trazer exemplos ("Leads!A123:AH123") que não são a aba real.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    const rangeTabs = [...new Set([...code.matchAll(RANGE_PATTERN)].map(m => m[1].trim()))];
    const constTabs = [...new Set([...code.matchAll(TAB_CONST_PATTERN)].map(m => m[1].trim()))];
    const usesConst = /\$\{\s*(?:SHEET_NAME|SHEET_TAB|TAB_NAME|sheetName|sheetTab|tabName)\s*\}!/.test(code);
    const tabs = usesConst && constTabs.length ? constTabs : rangeTabs.length ? rangeTabs : constTabs;
    for (const id of ids) {
      const entry = sheets.get(id) || { spreadsheetId: id, tab: null, files: [] };
      if (!entry.tab && tabs.length === 1) entry.tab = tabs[0];
      if (!entry.files.includes(file)) entry.files.push(file);
      sheets.set(id, entry);
    }
    for (const m of text.matchAll(N8N_PATTERN)) webhooks.add(m[0].replace(/[/.]+$/, ''));
  }
  return { spreadsheets: [...sheets.values()], n8nWebhooks: [...webhooks] };
}

/** Converte o que foi achado numa fonte que o Health Check sabe ler (ou explica por que não). */
export function toConversionConfig(found) {
  if (!found) return null;
  const sheets = found.spreadsheets || [];
  if (sheets.length === 1) {
    const s = sheets[0];
    return { type: 'google-sheet', spreadsheetId: s.spreadsheetId, ...(s.tab ? { range: `'${s.tab}'` } : {}), auto: true, origin: 'codigo-da-lp' };
  }
  if (!sheets.length && (found.n8nWebhooks || []).length === 1) {
    return { type: 'n8n', webhookUrl: found.n8nWebhooks[0], auto: true, origin: 'codigo-da-lp' };
  }
  return null;
}

/** Subdomínio publicado (isdayatibaia.lovable.app → "isdayatibaia"); só hosts gerados pela Lovable/Workers. */
export function publishedSubdomain(url) {
  let host;
  try { host = new URL(String(url || '')).hostname.toLowerCase(); } catch (error) { return null; }
  const m = host.match(/^([a-z0-9-]+)\.(?:lovable\.app|[a-z0-9-]+\.workers\.dev)$/);
  return m ? m[1] : null;
}
export function normalizeSlug(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}
/**
 * Liga nome de repositório → LP pelo subdomínio publicado. Primeiro o nome exato (is-day-atibaia ≠ isdayatibaia);
 * sem nome exato, a forma sem hífens/pontos, desde que só uma LP tenha aquela forma.
 */
export function recordsBySlug(records) {
  const exact = new Map();
  const loose = new Map();
  const dupExact = new Set();
  const dupLoose = new Set();
  for (const r of records || []) {
    if (!r || !/^lp-/.test(String(r.id || ''))) continue;
    const sub = publishedSubdomain(r.url);
    if (!sub) continue;
    if (exact.has(sub) && exact.get(sub) !== r.id) dupExact.add(sub); else exact.set(sub, r.id);
    const n = normalizeSlug(sub);
    if (loose.has(n) && loose.get(n) !== r.id) dupLoose.add(n); else loose.set(n, r.id);
  }
  for (const k of dupExact) exact.delete(k);
  for (const k of dupLoose) loose.delete(k);
  return {
    exact: repoName => exact.get(String(repoName || '').toLowerCase()) || null,
    loose: repoName => loose.get(normalizeSlug(repoName)) || null,
    get(repoName) { return this.exact(repoName) || this.loose(repoName); },
  };
}

async function gh(token, url, accept = 'application/vnd.github+json') {
  return fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    headers: { authorization: `Bearer ${token}`, accept, 'x-github-api-version': '2022-11-28', 'user-agent': 'growth-ops-lead-sources' },
  });
}
// 404 = arquivo realmente ausente (null). Qualquer outra falha (limite de uso, erro 5xx) lança erro, para o
// repositório entrar em report.errors e a última leitura boa ser preservada.
async function textOrNull(res, what) {
  if (res.ok) return res.text();
  if (res.status === 404) return null;
  throw new Error(`GitHub ${res.status} ao ler ${what}`);
}
async function raw(token, fullName, file) {
  const res = await gh(token, `/repos/${fullName}/contents/${file.split('/').map(encodeURIComponent).join('/')}`, 'application/vnd.github.raw+json');
  return textOrNull(res, file);
}
async function readme(token, fullName) {
  const res = await gh(token, `/repos/${fullName}/readme`, 'application/vnd.github.raw+json');
  return textOrNull(res, 'README');
}
async function tree(token, fullName, branch) {
  const res = await gh(token, `/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (!res.ok) return null;
  return (await res.json()).tree || [];
}

export async function discoverLeadSources({ token, owner = DEFAULT_ORG, rootDir = defaultRoot, api = {} } = {}) {
  const report = { enabled: Boolean(token), scanned: 0, reused: 0, mapped: 0, unmatched: [], errors: [] };
  if (!token) return report;
  const listRepos = api.listRepos || listOwnerRepos;
  const readReadme = api.readme || readme;
  const readTree = api.tree || tree;
  const readRaw = api.raw || raw;

  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/lovable-projects.json'), 'utf8'));
  const records = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/registros.json'), 'utf8'));
  const outPath = path.join(rootDir, OUTPUT);
  const previous = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : {};
  const prevSources = previous.sources || {};

  const recordByProject = new Map();
  const recordByRepo = new Map();
  const repoName = full => String(full || '').toLowerCase().split('/').pop();
  for (const m of manifest) {
    if (m.lovableProjectId && m.growthOpsRecordId) recordByProject.set(String(m.lovableProjectId).toLowerCase(), m.growthOpsRecordId);
    if (m.githubRepository && m.growthOpsRecordId && /\//.test(m.githubRepository)) recordByRepo.set(repoName(m.githubRepository), m.growthOpsRecordId);
  }
  for (const r of records) {
    const gr = r.extra && r.extra.githubRepository;
    if (gr && /\//.test(gr)) recordByRepo.set(repoName(gr), r.id);
  }

  const sources = {};
  // O próprio repositório do Growth Ops cita IDs de projetos Lovable na documentação: não é LP.
  const selfName = repoName(process.env.GITHUB_REPOSITORY || 'growth-ops-investsmart');
  const repos = (await listRepos(token, owner))
    .filter(repo => repo && !repo.archived && !repo.disabled && !repo.fork && repoName(repo.full_name) !== selfName);

  // Ligação repositório → LP, da evidência mais forte para a mais fraca:
  //   1. repositório anotado no cadastro/manifesto;
  //   2. nome do repositório = subdomínio publicado da LP (exato);
  //   3. ID do projeto no README/.lovable — num remix a Lovable copia o README do projeto original, então
  //      vários repositórios podem apontar o mesmo ID; vence o mais antigo (o original) e os demais seguem;
  //   4. nome sem hífens/pontos = subdomínio, só sem ambiguidade.
  const strong = new Map(); // repo.full_name → recordId
  const matchedBy = new Map();
  const taken = new Set();
  const claim = (repo, recordId, how) => {
    if (!recordId || taken.has(recordId) || strong.has(repo.full_name)) return false;
    strong.set(repo.full_name, recordId);
    taken.add(recordId);
    if (how) matchedBy.set(repo.full_name, how);
    return true;
  };

  for (const repo of repos) claim(repo, recordByRepo.get(repoName(repo.full_name)), null);

  const bySlug = recordsBySlug(records);
  for (const repo of repos) claim(repo, bySlug.exact(repoName(repo.full_name)), 'url-publicada');

  const readmeClaims = [];
  for (const repo of repos) {
    if (strong.has(repo.full_name)) continue;
    try {
      const cached = Object.values(prevSources).find(s => s.repo && repoName(s.repo) === repoName(repo.full_name));
      let projectId = cached && cached.pushedAt === repo.pushed_at ? cached.lovableProjectId || null : null;
      if (!projectId) {
        const info = parseLovableReadme(await readReadme(token, repo.full_name));
        projectId = info ? info.lovableProjectId : parseLovableFile(await readRaw(token, repo.full_name, '.lovable'));
      }
      const recordId = projectId ? recordByProject.get(String(projectId).toLowerCase()) : null;
      if (recordId) readmeClaims.push({ repo, recordId, projectId });
    } catch (error) {
      report.errors.push({ repo: repo.full_name, erro: String(error.message || error).slice(0, 200) });
    }
  }
  const age = repo => Date.parse(repo.created_at || '') || Number.MAX_SAFE_INTEGER;
  readmeClaims.sort((a, b) => age(a.repo) - age(b.repo));
  const projectByRepo = new Map(readmeClaims.map(c => [c.repo.full_name, c.projectId]));
  for (const c of readmeClaims) claim(c.repo, c.recordId, null);

  for (const repo of repos) claim(repo, bySlug.loose(repoName(repo.full_name)), 'url-publicada');
  for (const repo of repos) if (!strong.has(repo.full_name)) report.unmatched.push(repo.full_name);
  report.matchedByUrl = [...matchedBy.keys()].map(full => `${full} → ${strong.get(full)}`);

  for (const repo of repos) {
    const recordId = strong.get(repo.full_name);
    if (!recordId) continue;
    try {
      const cached = Object.values(prevSources).find(s => s.repo && repoName(s.repo) === repoName(repo.full_name));
      if (cached && cached.recordId === recordId && cached.pushedAt && cached.pushedAt === repo.pushed_at
        && cached.extractor === EXTRACTOR_VERSION) {
        const { matchedBy: _m, lovableProjectId: _p, ...rest } = cached;
        sources[recordId] = {
          ...rest,
          repo: repo.full_name,
          ...(matchedBy.has(repo.full_name) ? { matchedBy: matchedBy.get(repo.full_name) } : {}),
          ...(projectByRepo.has(repo.full_name) ? { lovableProjectId: projectByRepo.get(repo.full_name) } : {}),
        };
        report.reused += 1;
        continue;
      }

      const entries = await readTree(token, repo.full_name, repo.default_branch || 'main');
      if (!entries) throw new Error('não foi possível ler a árvore do repositório');
      const files = [];
      for (const file of pickFiles(entries)) files.push({ path: file, text: await readRaw(token, repo.full_name, file) });
      const found = extractSources(files);
      report.scanned += 1;
      sources[recordId] = {
        recordId,
        repo: repo.full_name,
        ...(matchedBy.has(repo.full_name) ? { matchedBy: matchedBy.get(repo.full_name) } : {}),
        ...(projectByRepo.has(repo.full_name) ? { lovableProjectId: projectByRepo.get(repo.full_name) } : {}),
        pushedAt: repo.pushed_at || null,
        extractor: EXTRACTOR_VERSION,
        scannedAt: new Date().toISOString(),
        spreadsheets: found.spreadsheets,
        n8nWebhooks: found.n8nWebhooks,
        config: toConversionConfig(found),
      };
    } catch (error) {
      report.errors.push({ repo: repo.full_name, erro: String(error.message || error).slice(0, 200) });
    }
  }
  // Mantém o que não foi relido nesta rodada só quando o repositório não pôde ser avaliado (erro pontual ou fora
  // da listagem). Se o repositório foi avaliado e ligado a outra LP (ou a nenhuma), a entrada antiga sai.
  const evaluated = new Set(repos.filter(r => !report.errors.some(e => e.repo === r.full_name)).map(r => repoName(r.full_name)));
  for (const [id, entry] of Object.entries(prevSources)) {
    if (!sources[id] && entry.repo && !evaluated.has(repoName(entry.repo)) && repoName(entry.repo) !== selfName) sources[id] = entry;
  }

  report.mapped = Object.values(sources).filter(s => s.config).length;
  const ordered = Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b)));
  const output = {
    $comment: 'Gerado por scripts/discover-lead-sources.mjs a partir do código das LPs no GitHub. Não editar à mão: para corrigir uma LP, use data/conversion-sources.json (tem prioridade). Sem tokens nem dados de leads.',
    generatedAt: new Date().toISOString(),
    sources: ordered,
  };
  const before = fs.existsSync(outPath) ? fs.readFileSync(outPath, 'utf8') : '';
  const strip = s => s.replace(/"(generatedAt|scannedAt)": "[^"]*",?/g, '');
  const next = JSON.stringify(output, null, 2) + '\n';
  if (strip(before) !== strip(next)) fs.writeFileSync(outPath, next);
  report.sources = ordered;
  return report;
}

function summary(report, clientEmail) {
  if (!report.enabled) return '### Fontes de leads\nDesligada: segredo `GROWTH_OPS_DISCOVERY_TOKEN` não configurado.\n';
  const all = Object.values(report.sources || {});
  const sheets = all.filter(s => s.config && s.config.type === 'google-sheet');
  const n8n = all.filter(s => s.config && s.config.type === 'n8n');
  const ambiguous = all.filter(s => !s.config && ((s.spreadsheets || []).length > 1));
  const none = all.filter(s => !s.config && !(s.spreadsheets || []).length && !(s.n8nWebhooks || []).length);
  const lines = ['### Fontes de leads das LPs (lidas do código)',
    `- LPs com fonte identificada: ${report.mapped} (planilha: ${sheets.length}, n8n: ${n8n.length})`,
    `- Repositórios lidos agora: ${report.scanned} · sem mudança desde a última leitura: ${report.reused}`];
  if (ambiguous.length) lines.push(`- Mais de uma planilha no código (definir em conversion-sources.json): ${ambiguous.map(s => s.recordId).join(', ')}`);
  if (none.length) lines.push(`- Sem planilha nem n8n no código (ex.: banco, CRM, e-mail): ${none.map(s => s.recordId).join(', ')}`);
  if ((report.matchedByUrl || []).length) lines.push(`- Ligados pelo endereço publicado (nome do repositório = subdomínio da LP): ${report.matchedByUrl.join(' · ')}`);
  if (report.errors.length) lines.push(`- Erros: ${report.errors.map(e => `${e.repo}: ${e.erro}`).join(' · ')}`);
  lines.push('', `**Compartilhar como Leitor com ${clientEmail || 'a conta de serviço do GOOGLE_SERVICE_ACCOUNT_JSON'}:**`);
  for (const s of sheets) lines.push(`- ${s.recordId}: https://docs.google.com/spreadsheets/d/${s.config.spreadsheetId}/edit`);
  return lines.join('\n') + '\n';
}

async function main() {
  const report = await discoverLeadSources({ token: process.env.GROWTH_OPS_DISCOVERY_TOKEN || '', owner: process.env.DISCOVERY_ORG || DEFAULT_ORG });
  let clientEmail = null;
  try { clientEmail = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '{}').client_email || null; } catch { /* sem credencial */ }
  const text = summary(report, clientEmail);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && process.argv[1].endsWith('discover-lead-sources.mjs')) {
  main().catch(err => { console.error('❌ Fontes de leads:', err.message); process.exit(1); });
}
