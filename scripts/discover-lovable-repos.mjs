#!/usr/bin/env node
/*
 * Descoberta automática de projetos Lovable no GitHub da organização.
 *
 * Por que existe: a Lovable não instala no repositório da LP o aviso (notify-growth-ops.yml) que
 * dispararia o cadastro. Sem isso, nenhuma LP nova entrava sozinha no Growth Ops. Esta rotina, rodada
 * pelo workflow de sync, lista os repositórios da conta/organização, reconhece os projetos Lovable pelo
 * README (link "lovable.dev/projects/<uuid>") ou pelo arquivo .lovable, e cadastra os que ainda não
 * estão no Growth Ops usando o mesmo motor oficial (syncProject), com status "A validar".
 *
 * Segurança e escopo:
 * - Usa um token SOMENTE LEITURA (segredo GROWTH_OPS_DISCOVERY_TOKEN: Contents read + Metadata read
 *   na organização). Sem o segredo, a rotina não faz nada e não falha.
 * - Nunca lê nem grava conteúdo de leads; lê apenas README/.lovable e metadados do repositório.
 * - Não altera registros existentes: só cria os que faltam (chave: lovableProjectId; também ignora
 *   repositório já mapeado no manifesto). Nada é apagado.
 * - Só cadastra repositórios criados a partir de DISCOVERY_SINCE (padrão abaixo), para não despejar
 *   projetos antigos de uma vez. Os antigos não cadastrados aparecem apenas no relatório.
 *
 * Uso: node scripts/discover-lovable-repos.mjs [--dry-run]
 * Variáveis: GROWTH_OPS_DISCOVERY_TOKEN, DISCOVERY_ORG, DISCOVERY_SINCE (AAAA-MM-DD), GITHUB_STEP_SUMMARY
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncProject } from './sync-lovable-growth-ops.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(__dirname, '..');

// Dono dos repositórios. No GitHub Actions vem de GITHUB_REPOSITORY_OWNER, então renomear a conta
// (ex.: gestaobankrio-code → best3-mkt em 01/12/2026) não quebra a descoberta.
export const DEFAULT_ORG = process.env.GITHUB_REPOSITORY_OWNER || 'best3-mkt';
export const DEFAULT_SINCE = '2026-11-30';
const SELF_REPO = 'growth-ops-investsmart';
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** Extrai id do projeto, nome e URL publicada do README gerado pela Lovable. */
export function parseLovableReadme(text) {
  if (!text || typeof text !== 'string') return null;
  const project = text.match(/lovable\.dev\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (!project) return null;
  const title = (text.match(/^#\s+(.+?)\s*$/m) || [])[1] || null;
  const live = (text.match(/\*\*Live app\*\*:\s*(https:\/\/[^\s)]+)/i) || [])[1] || null;
  return { lovableProjectId: project[1].toLowerCase(), nome: title, publicUrl: live };
}

/** Extrai o id do projeto do arquivo .lovable (quando o README não tem o link). */
export function parseLovableFile(text) {
  const m = String(text || '').match(UUID_RE);
  return m ? m[0].toLowerCase() : null;
}

/** Decide, sem efeitos colaterais, quais repositórios avaliar e quais já estão cadastrados. */
export function classifyRepos(repos, manifest, records, since = DEFAULT_SINCE) {
  // Compara só o nome do repositório (sem o dono): todos são da mesma conta, e assim uma troca de nome
  // da conta não faz repositórios já cadastrados parecerem novos.
  const repoName = (full) => String(full || '').toLowerCase().split('/').pop();
  const knownRepos = new Set();
  const knownIds = new Set();
  for (const m of manifest || []) {
    if (m.githubRepository) knownRepos.add(repoName(m.githubRepository));
    if (m.lovableProjectId) knownIds.add(String(m.lovableProjectId).toLowerCase());
  }
  for (const r of records || []) {
    const extra = r.extra || {};
    if (extra.githubRepository) knownRepos.add(repoName(extra.githubRepository));
    const id = extra.lovableProjectId || r.lovableProjectId;
    if (id) knownIds.add(String(id).toLowerCase());
  }
  const sinceTs = Date.parse(`${since}T00:00:00Z`);
  const candidates = [];
  const older = [];
  for (const repo of repos || []) {
    if (!repo || repo.archived || repo.disabled || repo.fork) continue;
    if (repo.name === SELF_REPO) continue;
    if (knownRepos.has(repoName(repo.full_name))) continue;
    const created = Date.parse(repo.created_at || '');
    if (Number.isFinite(sinceTs) && Number.isFinite(created) && created < sinceTs) older.push(repo.full_name);
    else candidates.push(repo);
  }
  return { candidates, older, knownIds };
}

async function gh(token, url, accept = 'application/vnd.github+json') {
  const res = await fetch(url.startsWith('http') ? url : `https://api.github.com${url}`, {
    headers: { authorization: `Bearer ${token}`, accept, 'x-github-api-version': '2022-11-28', 'user-agent': 'growth-ops-discovery' },
  });
  return res;
}

async function paginate(token, firstUrl) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const res = await gh(token, `${firstUrl}&per_page=100&page=${page}`);
    if (!res.ok) return { status: res.status, repos: null };
    const batch = await res.json();
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return { status: 200, repos: all };
}

/**
 * Lista os repositórios do dono informado. Funciona para organização (/orgs/:org/repos) e para conta
 * pessoal (a conta best3-mkt, antes gestaobankrio-code, é conta pessoal: /orgs responde 404 e a lista vem de /user/repos, que
 * mostra só o que o token do dono pode ler, inclusive privados).
 */
export async function listOwnerRepos(token, owner, request = paginate) {
  const org = await request(token, `/orgs/${owner}/repos?type=all&sort=created&direction=desc`);
  if (org.repos) return org.repos;
  if (org.status !== 404) throw new Error(`Falha ao listar repositórios (HTTP ${org.status}). Confira as permissões do token.`);
  const user = await request(token, `/user/repos?affiliation=owner&sort=created&direction=desc`);
  if (!user.repos) throw new Error(`Falha ao listar repositórios da conta (HTTP ${user.status}). Confira se o token é do dono "${owner}" e tem Contents/Metadata read-only.`);
  const own = user.repos.filter((r) => String(r.owner?.login || '').toLowerCase() === String(owner).toLowerCase());
  if (!own.length && user.repos.length) throw new Error(`O token não pertence à conta "${owner}" (nenhum repositório dela visível).`);
  return own;
}

async function readRaw(token, fullName, file) {
  const res = await gh(token, `/repos/${fullName}/${file === 'README' ? 'readme' : `contents/${file}`}`, 'application/vnd.github.raw+json');
  if (!res.ok) return null;
  return res.text();
}

export async function discover({ token, org = DEFAULT_ORG, since = DEFAULT_SINCE, rootDir = defaultRoot, dryRun = false, listRepos = listOwnerRepos, read = readRaw, sync = syncProject } = {}) {
  const report = { enabled: Boolean(token), created: [], skipped: [], older: [], olderMissing: [], olderKnown: [], olderNotLovable: [], errors: [] };
  if (!token) return report;

  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/lovable-projects.json'), 'utf8'));
  const records = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/registros.json'), 'utf8'));
  const repos = await listRepos(token, org);
  const { candidates, older, knownIds } = classifyRepos(repos, manifest, records, since);
  report.older = older;

  // Repositórios antigos: só relatório (nunca cadastra). Separa os que já estão no Growth Ops sem o
  // repositório anotado dos projetos Lovable que realmente faltam.
  for (const fullName of older) {
    try {
      let info = parseLovableReadme(await read(token, fullName, 'README'));
      if (!info) {
        const id = parseLovableFile(await read(token, fullName, '.lovable'));
        if (id) info = { lovableProjectId: id };
      }
      if (!info) report.olderNotLovable.push(fullName);
      else if (knownIds.has(info.lovableProjectId)) report.olderKnown.push(fullName);
      else report.olderMissing.push({ repo: fullName, lovableProjectId: info.lovableProjectId, publicUrl: info.publicUrl || null });
    } catch (error) {
      report.errors.push({ repo: fullName, erro: String(error.message || error).slice(0, 200) });
    }
  }

  for (const repo of candidates) {
    try {
      const readme = await read(token, repo.full_name, 'README');
      let info = parseLovableReadme(readme);
      if (!info) {
        const id = parseLovableFile(await read(token, repo.full_name, '.lovable'));
        if (id) info = { lovableProjectId: id, nome: null, publicUrl: null };
      }
      if (!info) { report.skipped.push({ repo: repo.full_name, motivo: 'não é projeto Lovable' }); continue; }
      if (knownIds.has(info.lovableProjectId)) {
        // Num remix a Lovable copia o README do projeto original: o ID "já cadastrado" é do original, não deste
        // repositório. Não dá para cadastrar sem o ID real, mas o caso precisa aparecer no resumo.
        const owner = (manifest || []).find(m => String(m.lovableProjectId || '').toLowerCase() === info.lovableProjectId) || {};
        const name = String(repo.name || '').toLowerCase();
        const ownerRepo = String(owner.githubRepository || '').toLowerCase().split('/').pop();
        const ownerSub = (String(owner.publicUrl || '').toLowerCase().match(/^https?:\/\/([a-z0-9-]+)\./) || [])[1] || '';
        const remix = (ownerRepo && ownerRepo !== name) || (ownerSub && ownerSub !== name);
        report.skipped.push({
          repo: repo.full_name,
          motivo: remix ? 'possível remix: README copiado de outro projeto' : 'projeto já cadastrado',
          lovableProjectId: info.lovableProjectId,
          ...(remix ? { original: owner.growthOpsRecordId || null } : {}),
        });
        continue;
      }

      const payload = {
        lovableProjectId: info.lovableProjectId,
        nome: info.nome || repo.name,
        githubRepository: repo.full_name,
        publicUrl: info.publicUrl || repo.homepage || '',
        status: 'A validar',
        obs: `Descoberto automaticamente no GitHub (${repo.full_name}). Validar se é LP de captação, Pixel e destino dos leads.`,
      };
      if (dryRun) { report.created.push({ repo: repo.full_name, recordId: '(simulação)', lovableProjectId: info.lovableProjectId }); continue; }
      const result = sync(payload, rootDir);
      knownIds.add(info.lovableProjectId);
      report.created.push({ repo: repo.full_name, recordId: result.recordId, lovableProjectId: info.lovableProjectId });
    } catch (error) {
      report.errors.push({ repo: repo.full_name, erro: String(error.message || error).slice(0, 200) });
    }
  }
  return report;
}

function summary(report) {
  if (!report.enabled) return '### Descoberta de LPs Lovable\nDesligada: segredo `GROWTH_OPS_DISCOVERY_TOKEN` não configurado. Nenhuma alteração.\n';
  const lines = ['### Descoberta de LPs Lovable', `- Cadastradas agora: ${report.created.length}`];
  for (const c of report.created) lines.push(`  - ${c.recordId} ← ${c.repo}`);
  lines.push(`- Ignoradas: ${report.skipped.length}`);
  const remixes = report.skipped.filter(sk => /remix/.test(sk.motivo));
  if (remixes.length) {
    lines.push(`- **Possíveis remixes sem cadastro (README com o ID de outro projeto — cadastrar com o ID real da Lovable):** ${remixes.length}`);
    for (const r of remixes) lines.push(`  - ${r.repo} · README aponta ${r.original || r.lovableProjectId}`);
  }
  if (report.errors.length) { lines.push(`- Erros: ${report.errors.length}`); for (const e of report.errors) lines.push(`  - ${e.repo}: ${e.erro}`); }
  if (report.older.length) {
    const since = process.env.DISCOVERY_SINCE || DEFAULT_SINCE;
    lines.push(`- Repositórios anteriores a ${since} sem repositório anotado no Growth Ops: ${report.older.length}`);
    lines.push(`  - já cadastrados (mesmo projeto Lovable): ${report.olderKnown.length}`);
    lines.push(`  - não são projetos Lovable: ${report.olderNotLovable.length}`);
    lines.push(`  - projetos Lovable FORA do Growth Ops (decidir manualmente): ${report.olderMissing.length}`);
    for (const m of report.olderMissing) lines.push(`    - ${m.repo} · ${m.publicUrl || 'sem URL no README'} · ${m.lovableProjectId}`);
  }
  return lines.join('\n') + '\n';
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const report = await discover({
    token: process.env.GROWTH_OPS_DISCOVERY_TOKEN || '',
    org: process.env.DISCOVERY_ORG || DEFAULT_ORG,
    since: process.env.DISCOVERY_SINCE || DEFAULT_SINCE,
    dryRun,
  });
  const text = summary(report);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  // Erros em repositórios isolados não derrubam a rotina; só falha se nada pôde ser listado (lançado acima).
}

if (process.argv[1] && process.argv[1].endsWith('discover-lovable-repos.mjs')) {
  main().catch((err) => { console.error('❌ Descoberta de LPs:', err.message); process.exit(1); });
}
