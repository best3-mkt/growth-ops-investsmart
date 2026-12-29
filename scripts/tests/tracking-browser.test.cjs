// Verificações v1.3 num navegador real, contra LPs fictícias servidas localmente. Sem rede externa:
// um SDK de mentira faz o papel do fbevents.js, e todo evento é interceptado pelo próprio Health Check.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const { chromium } = require('playwright');
const { checkLandingPage, verdictFor, loadTrackingPolicy } = require('../health-check-lps.cjs');

const PID = '648474480088837';
// Como o SDK real: assume o callMethod, repete a fila e envia cada evento a facebook.com/tr.
const SDK = `(() => { const f = window.fbq; let ud = {};
  f.callMethod = function (c, a, b, d) {
    if (c === 'init') { ud = Object.assign({}, ud, b); return; }
    if (!/^track/.test(c)) return;
    const q = new URLSearchParams({ id: '${PID}', ev: a, dl: location.href });
    if (d && d.eventID) q.set('eid', d.eventID);
    Object.entries(b || {}).forEach(([k, v]) => q.set('cd[' + k + ']', v));
    Object.entries(ud).forEach(([k, v]) => q.set('ud[' + k + ']', 'hash'));
    new Image().src = 'https://www.facebook.com/tr/?' + q;
  };
  while (f.queue.length) f.callMethod.apply(f, f.queue.shift());
})();`;
const SNIPPET = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;
s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','/sdk.js');`;
const PAD = '<p>Landing page fictícia usada só nos testes do Health Check, com texto suficiente para contar como renderizada.</p>';
const FORM = `<input name="nome" placeholder="Nome"><input type="email" name="email"><input type="tel" name="telefone">`;
const DATA_NOTICE = '<p>Ao prosseguir, seus dados podem ser usados pela marca e pelo Grupo InvestSmart.</p>';
const page = body => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>LP</title></head><body>${body}</body></html>`;

const PAGES = {
  '/ok': page(`<script>${SNIPPET} fbq('set','autoConfig',false,'${PID}'); fbq('init','${PID}'); fbq('track','PageView');</script>${PAD}
    <form id="f">${FORM}${DATA_NOTICE}<button type="submit">Quero minha simulação</button></form>
    <div id="c" style="position:fixed;bottom:0;left:0;right:0;background:#fff"><p>Este site usa cookies e dados pessoais de acordo com a nossa <a href="/p">Política de Privacidade</a>.</p>
    <button type="button" onclick="document.getElementById('c').remove()">Entendi</button></div>
    <script>f.onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(f));
      const r=await fetch('/api/lead',{method:'POST',body:JSON.stringify(d)});if(!r.ok)return;
      sessionStorage.setItem('lead',JSON.stringify({id:'abc',em:d.email.toLowerCase(),ph:'55'+d.telefone.replace(/\\D/g,''),fn:d.nome.split(' ')[0].toLowerCase()}));
      location.href='/ok/obrigado';}</script>`),
  '/ok/obrigado': page(`<script>${SNIPPET} fbq('set','autoConfig',false,'${PID}'); fbq('init','${PID}'); fbq('track','PageView');
      const l=JSON.parse(sessionStorage.getItem('lead')||'null');sessionStorage.removeItem('lead');
      if(l){fbq('init','${PID}',{em:l.em,ph:l.ph,fn:l.fn});fbq('track','Lead',{},{eventID:l.id});}</script>${PAD}<h1>Obrigado</h1>`),
  // Padrão antigo: Pixel só após aceite, dois inits, Lead antes da resposta, com faixa de renda, aviso ausente no formulário.
  '/antiga': page(`${PAD}<form id="f">${FORM}<button type="submit">Quero minha simulação</button></form>
    <div id="c"><p>Usamos cookies para melhorar sua experiência. Veja a política.</p>
    <button type="button" onclick="ligar()">Aceitar</button><button type="button">Rejeitar</button></div>
    <script>function ligar(){c.remove();${SNIPPET} fbq('init','${PID}');fbq('init','${PID}');fbq('track','PageView');}
      f.onsubmit=async e=>{e.preventDefault();if(window.fbq)fbq('track','Lead',{renda:'Acima de R$ 10.000'},{eventID:'x'});
        await fetch('/api/lead',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(f)))});}</script>`),
};

async function run(path) {
  const server = http.createServer((req, res) => {
    const key = req.url.split('?')[0];
    if (key === '/sdk.js') { res.setHeader('content-type', 'text/javascript'); return res.end(SDK); }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.statusCode = PAGES[key] ? 200 : 404;
    res.end(PAGES[key] || 'nada');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.HEALTHCHECK_CHROME_PATH || undefined });
  try {
    const item = await checkLandingPage(browser, { id: 'lp-teste', ativo: 'LP - Teste', url: `http://127.0.0.1:${server.address().port}${path}`, extra: { pixelId: PID } });
    verdictFor(item, { extra: { pixelId: PID } }, { policy: loadTrackingPolicy('/inexistente') });
    const results = Object.fromEntries(item.tracking.conformity.checks.map(c => [c.id, c.result]));
    return { item, results };
  } finally {
    await browser.close();
    server.close();
  }
}

const skip = !fs.existsSync(process.env.HEALTHCHECK_CHROME_PATH || chromium.executablePath()) && 'Chromium ausente';

test('navegador: LP no padrão v1.3 é reconhecida como conforme', { skip }, async () => {
  const { item, results } = await run('/ok');
  assert.equal(item.funnel.status, 'Envia lead');
  assert.deepEqual(Object.entries(results).filter(([, v]) => v !== 'ok'),
    [['envio_hub_v2', 'nao_verificavel'], ['ip_visitante', 'nao_verificavel']], JSON.stringify(item.tracking.conformity.checks, null, 1));
  assert.equal(item.tracking.conformity.status, 'Conforme');
  const saved = JSON.stringify(item.tracking);
  assert.ok(!/healthcheck\.|987654321|teste health/i.test(saved), 'nenhum dado do formulário fica no resultado');
});

test('navegador: LP no padrão antigo é apontada regra a regra', { skip }, async () => {
  const { item, results } = await run('/antiga');
  for (const id of ['pageview_chegada', 'pixel_init_unico', 'autoconfig_desligado', 'aviso_cookies', 'aviso_formulario',
    'lead_apos_confirmacao', 'advanced_matching', 'sem_dado_financeiro']) {
    assert.equal(results[id], 'falha', `${id}: ${JSON.stringify(item.tracking.conformity.checks.find(c => c.id === id))}`);
  }
  assert.ok(!/10\.000/.test(JSON.stringify(item.tracking)), 'o valor financeiro não é guardado');
});
