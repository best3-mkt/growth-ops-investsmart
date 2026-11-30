#!/usr/bin/env node
/*
 * Lista (separados por vírgula) os ids de registros criados ou alterados em data/registros.json
 * entre dois commits. Usado pelos workflows de cadastro e de sync da Lovable para disparar o
 * Health Check só das LPs afetadas, logo após o registro.
 *
 * Uso: node scripts/changed-lp-ids.cjs <commit-base> [commit-final=HEAD]
 * Somente leitura: não altera nenhum arquivo.
 */
const { execFileSync } = require('child_process');

const RELEVANT = ['url', 'ativo', 'categoria', 'status'];
const RELEVANT_EXTRA = ['publicUrl', 'deployUrl', 'publicDomain', 'pixelId', 'thankYouPage', 'lovableProjectId', 'githubRepository'];

function recordsAt(ref) {
  try {
    const raw = execFileSync('git', ['show', `${ref}:data/registros.json`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const list = JSON.parse(raw);
    return new Map((Array.isArray(list) ? list : []).filter(r => r && r.id).map(r => [r.id, r]));
  } catch (error) {
    return new Map();
  }
}

function fingerprint(record) {
  const extra = record.extra || {};
  return JSON.stringify([RELEVANT.map(k => record[k] ?? ''), RELEVANT_EXTRA.map(k => extra[k] ?? '')]);
}

function changedIds(base, head) {
  const before = recordsAt(base);
  const after = recordsAt(head);
  const ids = [];
  for (const [id, record] of after) {
    const previous = before.get(id);
    if (!previous || fingerprint(previous) !== fingerprint(record)) ids.push(id);
  }
  return ids;
}

if (require.main === module) {
  const [base, head = 'HEAD'] = process.argv.slice(2);
  if (!base) {
    console.error('Uso: node scripts/changed-lp-ids.cjs <commit-base> [commit-final]');
    process.exit(2);
  }
  process.stdout.write(changedIds(base, head).join(','));
}

module.exports = { changedIds, fingerprint };
