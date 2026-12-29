// Testes das regras de conformidade de rastreamento do Health Check.
// Rodar: node --test scripts/tests/  (requer playwright instalado, como o próprio Health Check)
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  trackingConformity, parseMetaHit, buildPixelUsage, verdictFor, loadTrackingPolicy, isThankYouUrl, detectsCoreSetup,
  inspectMetaHit, inspectHubPayload, classifyClientIp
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
      consent: { bannerDetected: false, accepted: false },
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

test('Betratus (caso real 30/11): Lead duplicado, URL errada, Lead em acesso direto', () => {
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
  assert.equal(byId(r, 'consentimento'), undefined, 'v1.3: não existe mais a regra de consentimento');
  assert.equal(byId(r, 'pageview_chegada').result, 'ok', 'Pixel na carga passou a ser o esperado');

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
  assert.equal(r.reasons.find(x => x.check === 'pixel_presente').severity, 'attention');

  const paid = { ...policy, lpsMidiaPaga: ['lp-recruta-day-betratus'] };
  const v = verdictFor(noPixel(), {}, { policy: paid });
  assert.equal(v.verdict, 'Crítico');
});

test('Sem Pixel na página, envio feito mas sem confirmação = inconclusivo (Pixel pode carregar só no obrigado)', () => {
  const item = baseItem({ funnel: { status: 'Envia lead', destinations: [], endpointProbes: [] },
    tracking: { pixels: [], fbq: false, meta: { hits: [], pixelIds: [] } } });
  const r = trackingConformity(item, {}, { policy });
  assert.equal(byId(r, 'pixel_presente').result, 'nao_verificavel');
  assert.equal(r.checks.some(c => c.result === 'falha' && c.id === 'pixel_presente'), false);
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

const DOC = '1|/';
const DOC2 = '2|/obrigado';
const PID = '648474480088837';
const off = doc => ({ phase: 'load', doc, command: 'set', key: 'autoConfig', off: true, pixelId: PID });
const init = (doc, extra = {}) => ({ phase: 'load', doc, command: 'init', pixelId: PID, matching: [], badFormat: [], ...extra });
const call = (doc, event, extra = {}) => ({ phase: 'load', doc, command: 'track', event, hasEventId: false, financial: [], ...extra });
const submit = c => ({ ...c, phase: 'submit' });

/** LP dentro da v1.3: cada teste muda só o que quer provar. */
function conformingItem(tracking = {}, overrides = {}) {
  return baseItem({
    ...overrides,
    tracking: {
      meta: {
        pixelIds: [PID],
        hits: [
          hit('load', 'PageView', { pixelId: PID }),
          hit('submit', 'PageView', { pixelId: PID, dlPath: `${ORIGIN}/obrigado` }),
          hit('submit', 'Lead', { pixelId: PID, hasEventId: true, dlPath: `${ORIGIN}/obrigado`, beforeConfirmation: false, matching: [], financial: [] })
        ]
      },
      fbqCalls: [
        off(DOC), init(DOC), call(DOC, 'PageView'),
        submit(off(DOC2)), submit(init(DOC2)), submit(call(DOC2, 'PageView')),
        submit(init(DOC2, { matching: ['em', 'ph', 'fn'] })), submit(call(DOC2, 'Lead', { hasEventId: true }))
      ],
      cookieNotice: { found: true, oldControls: [] },
      formNotice: { scanned: true, found: true, above: true, hasButton: true },
      code: { hub: true, v2: true, missing: [], ipFilter: true },
      urlTrail: [{ phase: 'submit', url: `${ORIGIN}/obrigado` }],
      consent: { bannerDetected: true, accepted: true, label: 'Entendi' },
      thankYouProbe: { url: `${ORIGIN}/obrigado`, leadOnDirectVisit: false, events: ['PageView'], error: null },
      ...tracking
    }
  });
}
const record = { extra: { pixelId: PID } };
const ctx = { policy, pixelUsage: { [PID]: ['lp-teste'] } };
const check = (tracking, id, overrides) => byId(trackingConformity(conformingItem(tracking, overrides), record, ctx), id);

test('v1.3: LP conforme passa em todas as regras, sem banner de aceite', () => {
  const item = conformingItem();
  const r = trackingConformity(item, record, ctx);
  assert.deepEqual(r.checks.filter(c => c.result !== 'ok'), []);
  assert.equal(r.reasons.length, 0);
  verdictFor(item, record, ctx);
  assert.equal(item.tracking.conformity.status, 'Conforme');
  assert.equal(item.tracking.conformity.standard, '1.3');
  assert.equal(item.tracking.conformity.unverifiable, 0);
});

test('v1.3: o que não dá para observar é "não verificável", nunca "Não conforme"', () => {
  const item = conformingItem({ fbqCalls: [], cookieNotice: null, formNotice: null, code: null, thankYouProbe: null, urlTrail: [],
    meta: { pixelIds: [PID], hits: [hit('load', 'PageView', { pixelId: PID })] } });
  verdictFor(item, record, ctx);
  const c = item.tracking.conformity;
  assert.equal(c.status, 'Conforme');
  const ids = c.checks.filter(x => x.result === 'nao_verificavel').map(x => x.id).sort();
  assert.deepEqual(ids, ['advanced_matching', 'autoconfig_desligado', 'aviso_cookies', 'aviso_formulario', 'envio_hub_v2',
    'ip_visitante', 'lead_apos_confirmacao', 'lead_padrao', 'obrigado_acesso_direto', 'pixel_init_unico']);
  assert.equal(c.unverifiable, ids.length);
});

test('v1.3: PageView só depois de clique no aviso é falha', () => {
  const r = check({ fbqCalls: [], meta: { pixelIds: [PID], hits: [hit('consent', 'PageView', { pixelId: PID })] } }, 'pageview_chegada');
  assert.equal(r.result, 'falha');
});

test('v1.3: Pixel inicializado duas vezes no mesmo carregamento é falha; init do advanced matching não conta', () => {
  assert.equal(check({ fbqCalls: [off(DOC), init(DOC), init(DOC)] }, 'pixel_init_unico').result, 'falha');
  assert.equal(check({ fbqCalls: [off(DOC), init(DOC), init(DOC, { matching: ['em'] })] }, 'pixel_init_unico').result, 'ok');
});

test('v1.3: autoConfig precisa vir antes do init e valer para o mesmo Pixel', () => {
  assert.equal(check({ fbqCalls: [init(DOC), off(DOC)] }, 'autoconfig_desligado').result, 'falha');
  assert.equal(check({ fbqCalls: [{ ...off(DOC), pixelId: '111111111111111' }, init(DOC)] }, 'autoconfig_desligado').result, 'falha');
  assert.equal(check({ fbqCalls: [{ ...off(DOC), pixelId: '' }, init(DOC)] }, 'autoconfig_desligado').result, 'ok');
  assert.equal(check({ fbqCalls: [], meta: { pixelIds: [PID], hits: [hit('load', 'SubscribedButtonClick', { pixelId: PID })] } }, 'autoconfig_desligado').result, 'falha');
});

test('v1.3: aviso de cookies ausente ou com controles antigos é falha', () => {
  assert.equal(check({ cookieNotice: { found: false, oldControls: [] } }, 'aviso_cookies').result, 'falha');
  const old = check({ cookieNotice: { found: true, oldControls: ['Rejeitar'] } }, 'aviso_cookies');
  assert.equal(old.result, 'falha');
  assert.match(old.detail, /Rejeitar/);
});

test('v1.3: aviso de uso dos dados precisa estar acima do botão', () => {
  const f = extra => ({ formNotice: { scanned: true, found: false, above: false, hasButton: true, ...extra } });
  assert.equal(check(f(), 'aviso_formulario').result, 'falha');
  assert.match(check(f({ found: true }), 'aviso_formulario').detail, /não está acima/);
  assert.equal(check(f(), 'aviso_formulario', { funnel: { status: 'Formulário não alcançado', destinations: [], endpointProbes: [] } }).result, 'nao_verificavel');
});

test('v1.3: Lead antes da resposta do servidor é falha', () => {
  const meta = { pixelIds: [PID], hits: [hit('load', 'PageView'), hit('submit', 'Lead', { hasEventId: true, beforeConfirmation: true })] };
  assert.equal(check({ meta }, 'lead_apos_confirmacao').result, 'falha');
});

test('v1.3: advanced matching é exigido (antes era proibido), completo, no formato e antes do Lead', () => {
  const lead = submit(call(DOC2, 'Lead', { hasEventId: true }));
  const am = extra => submit(init(DOC2, extra));
  assert.match(check({ fbqCalls: [lead] }, 'advanced_matching').detail, /em, ph, fn/);
  assert.match(check({ fbqCalls: [am({ matching: ['em', 'ph'] }), lead] }, 'advanced_matching').detail, /falta: fn/);
  assert.equal(check({ fbqCalls: [lead, am({ matching: ['em', 'ph', 'fn'] })] }, 'advanced_matching').result, 'falha', 'depois do Lead não vale');
  assert.match(check({ fbqCalls: [am({ matching: ['em', 'ph', 'fn'], badFormat: ['ph'] }), lead] }, 'advanced_matching').detail, /formato \(ph\)/);
  assert.equal(check({}, 'advanced_matching').result, 'ok');
});

test('v1.3: envio ao hub no contrato v2, lido do código; envio direto do navegador é falha', () => {
  const code = extra => ({ code: { hub: true, v2: true, missing: [], ipFilter: true, ...extra } });
  assert.match(check(code({ v2: false }), 'envio_hub_v2').detail, /sem versao "2"/);
  assert.match(check(code({ missing: ['gbraid'] }), 'envio_hub_v2').detail, /faltam: gbraid/);
  assert.equal(check(code({ hub: false }), 'envio_hub_v2').result, 'nao_verificavel');
  assert.equal(check({ hubFromBrowser: { v2: true, missing: [], ip: 'vazio' } }, 'envio_hub_v2').result, 'falha');
});

test('v1.3: IP vazio é aceito; IP da Cloudflare é falha; sem filtro no código é não verificável', () => {
  const direct = ip => ({ hubFromBrowser: { v2: true, missing: [], ip } });
  assert.equal(check(direct('vazio'), 'ip_visitante').result, 'ok');
  assert.equal(check(direct('cloudflare'), 'ip_visitante').result, 'falha');
  assert.equal(check({ code: { hub: true, v2: true, missing: [], ipFilter: false } }, 'ip_visitante').result, 'nao_verificavel');

  assert.equal(classifyClientIp(''), 'vazio');
  assert.equal(classifyClientIp('2a06:98c0:3600::103'), 'cloudflare');
  assert.equal(classifyClientIp('172.68.10.1'), 'cloudflare');
  assert.equal(classifyClientIp('192.168.0.1'), 'privado');
  assert.equal(classifyClientIp('200.10.20.30'), 'visitante');
  assert.equal(classifyClientIp('abc'), 'invalido');
});

test('v1.3: contrato v2 do hub exige todos os campos, aceitando string vazia, e não devolve dados do lead', () => {
  const body = { versao: '2', email: 'a@b.c', fbp: '', fbc: '', client_ip_address: '', client_user_agent: 'x', gclid: '', wbraid: '', gbraid: '' };
  assert.deepEqual(inspectHubPayload(JSON.stringify(body)), { v2: true, missing: [], ip: 'vazio' });
  const { gbraid, ...without } = body;
  assert.deepEqual(inspectHubPayload(JSON.stringify({ ...without, versao: '1' })), { v2: false, missing: ['gbraid'], ip: 'vazio' });
  assert.equal(inspectHubPayload('não é json'), null);
});

test('v1.3: dado financeiro, valor ou segmento em evento do Pixel é falha; o resultado guarda só o nome do campo', () => {
  const url = extra => `https://www.facebook.com/tr/?id=${PID}&ev=Lead&dl=https%3A%2F%2Fx.app%2F${extra}`;
  const found = inspectMetaHit(url('&cd%5Brenda%5D=Acima%20de%20R%24%2010.000&cd%5Bcontent_name%5D=consorcio_imovel&ud%5Bem%5D=abc'));
  assert.deepEqual(found, { matching: ['em'], financial: ['renda'] });
  assert.deepEqual(inspectMetaHit(url('&cd%5Bfaixa_x%5D=1&cd%5Bvalue%5D=0&cd%5Bcurrency%5D=BRL')).financial, ['faixa_x']);
  assert.deepEqual(inspectMetaHit(url('&cd%5Bcontent_name%5D=R%24%20600%20a%20R%24%201.000')).financial, ['content_name']);
  assert.deepEqual(inspectMetaHit(url('')).financial, []);
  const meta = { pixelIds: [PID], hits: [hit('load', 'PageView'), hit('submit', 'Lead', { hasEventId: true, financial: ['renda'] })] };
  assert.equal(check({ meta }, 'sem_dado_financeiro').result, 'falha');
  assert.equal(check({ fbqCalls: [call(DOC, 'lead_qualificado', { financial: ['evento lead_qualificado'] })] }, 'sem_dado_financeiro').result, 'falha');
});

test('v1.3: política com severidades antigas de consentimento continua válida e é ignorada', () => {
  const p = loadTrackingPolicy(require('node:path').join(__dirname, '../../data/tracking-policy.json'));
  assert.equal(p.severities.pixelAntesDoConsentimento, undefined);
  assert.equal(p.severities.semAdvancedMatching, 'attention');
  assert.equal(JSON.stringify(p).includes('consorciobesmartgeral'), false, 'a LP de consórcio não tem exceção');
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

test('Pixel aprovado por inteiro: vale para InvestSmart e be.smart sem listar LPs; BeTratus e os demais Pixels seguem na regra', () => {
  const real = loadTrackingPolicy(require('node:path').join(__dirname, '../../data/tracking-policy.json'));
  const APPROVED = '328736425190714';
  const lp = (id, ...pixelIds) => baseItem({ id, ativo: id, tracking: { meta: { hits: [], pixelIds } } });
  const items = [lp('lp-consorciobesmartgeral', APPROVED), lp('lp-planeja-brasil', APPROVED, '335022500542433'),
    lp('lp-outra', '335022500542433'), lp('lp-betratus-x', APPROVED)];
  const pixelUsage = buildPixelUsage(items);
  const [consorcio, planeja, , betratus] = items.map(i => byId(trackingConformity(i, {}, { policy: real, pixelUsage }), 'pixel_compartilhado'));
  assert.equal(consorcio.result, 'ok');
  assert.equal(planeja.result, 'falha', 'o segundo Pixel não está aprovado');
  assert.ok(!planeja.detail.includes(APPROVED));
  assert.equal(betratus.result, 'falha');
  assert.match(betratus.detail, /outra marca: betratus/);
});

test('Sem Lead e sem chegar à confirmação = inconclusivo (não acusa defeito)', () => {
  const noConfirmation = baseItem({ tracking: { meta: { pixelIds: ['328736425190714'], hits: [hit('consent', 'PageView')] } } });
  const r = trackingConformity(noConfirmation, {}, { policy });
  assert.equal(byId(r, 'lead_padrao').result, 'nao_verificavel');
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
