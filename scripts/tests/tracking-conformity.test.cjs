// Testes das regras de conformidade de rastreamento do Health Check.
// Rodar: node --test scripts/tests/  (requer playwright instalado, como o próprio Health Check)
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  trackingConformity, parseMetaHit, buildPixelUsage, verdictFor, loadTrackingPolicy, isThankYouUrl, detectsCoreSetup
} = require('../health-check-lps.cjs');

const ORIGIN = 'https://exemplo.lovable.app';
const policy = loadTrackingPolicy('/caminho/inexistente.json'); // política padrão

function baseItem(overrides = {}) {
  const item = {
    id: 'lp-teste',
    url: ORIGIN,
    page: { online: true, rendered: true, jsErrors: [], failedResources: 0 },
    funnel: { status: 'Envia lead', destinations: ['Google Sheets'], endpointProbes: [] },
    tracking: {
      tags: [], pixels: ['Meta Pixel'], pageEvents: [], submitEvents: [], fbq: true,
      meta: { hits: [], pixelIds: ['350426613958835'] },
      urlTrail: [],
      consent: { bannerDetected: false, accepted: false, pixelBeforeConsent: false },
      thankYouProbe: null
    },
    conversion: null
  };
  return { ...item, ...overrides, tracking: { ...item.tracking, ...(overrides.tracking || {}) } };
}
const hit = (phase, event, extra = {}) => ({ phase, event, pixelId: '350426613958835', hasEventId: false, dlPath: ORIGIN, ...extra });
const byId = (result, id) => result.checks.find(c => c.id === id);

test('parseMetaHit lê GET e POST e nunca guarda query string da URL da página', () => {
  const get = parseMetaHit('https://www.facebook.com/tr/?id=350426613958835&ev=Lead&eid=abc&dl=https%3A%2F%2Fx.app%2Fobrigado%3Futm_source%3Dfb%26email%3Da%40b.c');
  assert.deepEqual(get, { event: 'Lead', pixelId: '350426613958835', hasEventId: true, dlPath: 'https://x.app/obrigado' });
  const post = parseMetaHit('https://www.facebook.com/tr/', 'id=111111111111111&ev=PageView&dl=https%3A%2F%2Fx.app%2F');
  assert.equal(post.event, 'PageView');
  assert.equal(post.pixelId, '111111111111111');
  assert.equal(post.hasEventId, false);
  assert.equal(post.dlPath, 'https://x.app');
});

test('isThankYouUrl reconhece rotas de obrigado', () => {
  assert.equal(isThankYouUrl('https://x.app/obrigado'), true);
  assert.equal(isThankYouUrl('https://x.app/obrigada?x=1'), true);
  assert.equal(isThankYouUrl('https://x.app/thank-you'), true);
  assert.equal(isThankYouUrl('https://x.app/'), false);
  assert.equal(isThankYouUrl('https://x.app/obrigadores'), false);
});

test('Betratus (caso real 30/11): Lead duplicado, URL errada, Lead em acesso direto, sem consentimento', () => {
  const item = baseItem({
    tracking: {
      meta: {
        pixelIds: ['350426613958835'],
        hits: [
          hit('load', 'PageView'),
          hit('submit', 'Lead'),           // trackLead() no envio
          hit('submit', 'PageView'),       // script inline do /obrigado, com URL da home
          hit('submit', 'Lead')            // script inline do /obrigado, com URL da home
        ]
      },
      urlTrail: [{ phase: 'load', url: ORIGIN }, { phase: 'submit', url: `${ORIGIN}/obrigado` }],
      thankYouProbe: { url: `${ORIGIN}/obrigado`, leadOnDirectVisit: true, events: ['PageView', 'Lead'], error: null }
    }
  });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'pixel_presente').result, 'ok');
  assert.equal(byId(r, 'pixel_cadastro').result, 'alerta');
  assert.equal(byId(r, 'lead_padrao').result, 'ok');
  assert.equal(byId(r, 'lead_unico').result, 'falha');
  assert.match(byId(r, 'lead_unico').detail, /2 eventos Lead/);
  assert.equal(byId(r, 'lead_event_id').result, 'falha');
  assert.equal(byId(r, 'url_obrigado').result, 'falha');
  assert.equal(byId(r, 'obrigado_acesso_direto').result, 'falha');
  assert.equal(byId(r, 'consentimento').result, 'falha');

  // Antes: Health Check dava OK. Agora: Atenção, com os motivos visíveis no painel.
  const v = verdictFor(item, {}, { policy });
  assert.equal(v.verdict, 'Atenção');
  assert.ok(v.reasons.some(x => /Lead para um único envio/.test(x.text)));
  assert.ok(v.reasons.some(x => /acesso direto|diretamente/.test(x.text)));
  assert.equal(item.tracking.conformity.status.startsWith('Não conforme'), true);
});

test('LP sem Pixel (Recruta Day Betratus): atenção; com mídia paga vira crítico', () => {
  const confirmedFunnel = { status: 'Envia lead', destinations: ['Supabase'], endpointProbes: [], successMessage: true };
  const noPixel = () => baseItem({ id: 'lp-recruta-day-betratus', funnel: confirmedFunnel, tracking: { pixels: [], fbq: false, meta: { hits: [], pixelIds: [] } } });
  const r = trackingConformity(noPixel(), {}, { policy });
  assert.equal(byId(r, 'pixel_presente').result, 'falha');
  assert.equal(r.reasons[0].severity, 'attention');

  const paid = { ...policy, lpsMidiaPaga: ['lp-recruta-day-betratus'] };
  const v = verdictFor(noPixel(), {}, { policy: paid });
  assert.equal(v.verdict, 'Crítico');
});

test('Sem Pixel na página, envio feito mas sem confirmação = inconclusivo (Pixel pode carregar só no obrigado)', () => {
  const item = baseItem({ funnel: { status: 'Envia lead', destinations: [], endpointProbes: [] },
    tracking: { pixels: [], fbq: false, meta: { hits: [], pixelIds: [] } } });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'pixel_presente').result, 'alerta');
  assert.equal(r.reasons.length, 0);
  // Envio não concluído e nenhum Pixel (Recruta Day): continua falha
  const notSent = baseItem({ funnel: { status: 'Inconclusivo (envio não concluído)', destinations: [], endpointProbes: [] },
    tracking: { pixels: [], fbq: false, meta: { hits: [], pixelIds: [] } } });
  assert.equal(byId(trackingConformity(notSent, {}, { policy }), 'pixel_presente').result, 'falha');
});

test('Só eventos personalizados no envio não contam como Lead', () => {
  const item = baseItem({ tracking: { meta: { pixelIds: ['350426613958835'], hits: [hit('load', 'PageView'), hit('submit', 'lead_generated')] } } });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'lead_padrao').result, 'falha');
  assert.match(byId(r, 'lead_padrao').detail, /eventos personalizados \(lead_generated\)/);
});

test('LP conforme: consentimento antes, um Lead com eventID na URL do obrigado, obrigado protegido', () => {
  const item = baseItem({
    tracking: {
      meta: {
        pixelIds: ['648474480088837'],
        hits: [
          hit('consent', 'PageView', { pixelId: '648474480088837' }),
          hit('submit', 'PageView', { pixelId: '648474480088837', dlPath: `${ORIGIN}/obrigado` }),
          hit('submit', 'Lead', { pixelId: '648474480088837', hasEventId: true, dlPath: `${ORIGIN}/obrigado` })
        ]
      },
      urlTrail: [{ phase: 'submit', url: `${ORIGIN}/obrigado` }],
      consent: { bannerDetected: true, accepted: true, pixelBeforeConsent: false },
      thankYouProbe: { url: `${ORIGIN}/obrigado`, leadOnDirectVisit: false, events: ['PageView'], error: null }
    }
  });
  const record = { extra: { pixelId: '648474480088837' } };
  const r = trackingConformity(item, record, { policy, pixelUsage: { '648474480088837': ['lp-teste'] } });
  assert.deepEqual(r.checks.filter(c => c.result === 'falha'), []);
  assert.equal(r.reasons.length, 0);
  verdictFor(item, record, { policy, pixelUsage: { '648474480088837': ['lp-teste'] } });
  assert.equal(item.tracking.conformity.status, 'Conforme');
});

test('Pixel compartilhado gera alerta, exceto quando o compartilhamento é aprovado', () => {
  const items = [
    baseItem({ id: 'lp-consorcio', tracking: { meta: { hits: [], pixelIds: ['328736425190714'] } } }),
    baseItem({ id: 'lp-isday', tracking: { meta: { hits: [], pixelIds: ['328736425190714'] } } }),
    baseItem({ id: 'lp-maracana', tracking: { meta: { hits: [], pixelIds: ['328736425190714'] } } })
  ];
  const usage = buildPixelUsage(items);
  assert.deepEqual(usage, { '328736425190714': ['lp-consorcio', 'lp-isday', 'lp-maracana'] });

  const r = trackingConformity(items[0], {}, { policy, pixelUsage: usage });
  assert.equal(byId(r, 'pixel_compartilhado').result, 'falha');
  assert.match(byId(r, 'pixel_compartilhado').detail, /\+2 LP: lp-isday, lp-maracana/);

  // Só IS Day + Maracanã aprovados, mas o consórcio também usa: todos alertam (a mistura afeta as três).
  const partial = { ...policy, compartilhamentoAprovado: { '328736425190714': ['lp-isday', 'lp-maracana'] } };
  assert.equal(byId(trackingConformity(items[0], {}, { policy: partial, pixelUsage: usage }), 'pixel_compartilhado').result, 'falha');
  const isday = byId(trackingConformity(items[1], {}, { policy: partial, pixelUsage: usage }), 'pixel_compartilhado');
  assert.equal(isday.result, 'falha');
  assert.match(isday.detail, /\+1 LP: lp-consorcio/);

  // Com o grupo inteiro aprovado, nenhuma alerta.
  const full = { ...policy, compartilhamentoAprovado: { '328736425190714': ['lp-consorcio', 'lp-isday', 'lp-maracana'] } };
  for (const item of items) {
    assert.equal(byId(trackingConformity(item, {}, { policy: full, pixelUsage: usage }), 'pixel_compartilhado').result, 'ok');
  }
});

test('Sem Lead e sem chegar à confirmação = inconclusivo (não acusa defeito)', () => {
  const noConfirmation = baseItem({ tracking: { meta: { pixelIds: ['328736425190714'], hits: [hit('consent', 'PageView')] } } });
  const r = trackingConformity(noConfirmation, {}, { policy });
  assert.equal(byId(r, 'lead_padrao').result, 'alerta');
  assert.equal(r.reasons.some(x => x.check === 'lead_padrao'), false);

  // Chegou ao obrigado e não houve Lead: aí é falha (ex.: Dolarização com Lead desligado)
  const reached = baseItem({
    tracking: {
      meta: { pixelIds: ['328736425190714'], hits: [hit('consent', 'PageView'), hit('submit', 'PageView', { dlPath: `${ORIGIN}/obrigado` })] },
      urlTrail: [{ phase: 'submit', url: `${ORIGIN}/obrigado` }]
    }
  });
  assert.equal(byId(trackingConformity(reached, {}, { policy }), 'lead_padrao').result, 'falha');

  // Mensagem de sucesso na própria página também conta como confirmação
  const inline = baseItem({ funnel: { status: 'Envia lead', destinations: [], endpointProbes: [], successMessage: true },
    tracking: { meta: { pixelIds: ['1'], hits: [hit('load', 'PageView')] } } });
  assert.equal(byId(trackingConformity(inline, {}, { policy }), 'lead_padrao').result, 'falha');
});

test('Core Setup da Meta (caso real BeTratus): URL sem caminho não é acusada como defeito de código', () => {
  const config = 'fbq.registerPlugin(...);instance.optIn("350426613958835","ProtectedDataMode", true);instance.optIn("350426613958835","UnwantedData", true)';
  assert.equal(detectsCoreSetup(config, '350426613958835'), true);
  assert.equal(detectsCoreSetup(config, '328736425190714'), false);
  assert.equal(detectsCoreSetup('optIn("350426613958835","ProtectedDataMode", false)', '350426613958835'), false);

  const item = baseItem({
    tracking: {
      meta: {
        pixelIds: ['350426613958835'], coreSetup: ['350426613958835'],
        hits: [hit('load', 'PageView'), hit('submit', 'PageView'), hit('submit', 'Lead', { hasEventId: true })]
      },
      urlTrail: [{ phase: 'submit', url: `${ORIGIN}/obrigado` }],
      thankYouProbe: { url: `${ORIGIN}/obrigado`, leadOnDirectVisit: false, events: ['PageView'], error: null }
    }
  });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'url_obrigado').result, 'alerta');
  assert.match(byId(r, 'url_obrigado').detail, /Core Setup/);
  assert.ok(r.reasons.some(x => x.check === 'core_setup' && x.severity === 'neutral'));
  assert.equal(r.reasons.some(x => x.check === 'url_obrigado'), false);
});

test('Lead do código (com eventID) + Lead automático da Meta (sem eventID) = duplicado com orientação', () => {
  const item = baseItem({
    tracking: {
      meta: { pixelIds: ['350426613958835'], hits: [hit('load', 'PageView'), hit('submit', 'Lead'), hit('submit', 'Lead', { hasEventId: true })] }
    }
  });
  const d = byId(trackingConformity(item, {}, { policy }), 'lead_unico');
  assert.equal(d.result, 'falha');
  assert.match(d.detail, /eventos automáticos/);
});

test('Pixel no ar diferente do cadastrado', () => {
  const item = baseItem({ tracking: { meta: { hits: [], pixelIds: ['328736425190714'] } } });
  const r = trackingConformity(item, { extra: { pixelId: '350426613958835' } }, { policy });
  assert.equal(byId(r, 'pixel_cadastro').result, 'falha');
  // Valores não numéricos no cadastro ("NÃO LOCALIZADO") são tratados como ausentes
  assert.equal(byId(trackingConformity(item, { extra: { pixelId: 'NÃO LOCALIZADO' } }, { policy }), 'pixel_cadastro').result, 'alerta');
});

test('Banner presente mas Pixel dispara antes do aceite', () => {
  const item = baseItem({
    tracking: {
      meta: { pixelIds: ['350426613958835'], hits: [hit('load', 'PageView'), hit('submit', 'Lead', { hasEventId: true })] },
      consent: { bannerDetected: true, accepted: true, pixelBeforeConsent: true }
    }
  });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'consentimento').result, 'falha');
  assert.match(byId(r, 'consentimento').detail, /antes do aceite/);
});

test('Página fora do ar ou em branco não gera falsos alertas de rastreamento', () => {
  const item = baseItem({ page: { online: false, jsErrors: [] } });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(r.checks[0].result, 'n/a');
  assert.equal(r.reasons.length, 0);
});

test('Política inválida cai no padrão', () => {
  const p = loadTrackingPolicy('/caminho/inexistente.json');
  assert.equal(p.severities.leadDuplicado, 'attention');
  assert.deepEqual(p.lpsMidiaPaga, []);
});
