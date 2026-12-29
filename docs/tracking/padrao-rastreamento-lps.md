# PADRÃO DE RASTREAMENTO — LPs InvestSmart / be.smart / BeTratus (v1.3, 29/12/2026)

**Orientação de Compliance (28/12/2026):** as LPs seguem o padrão das LPs da XP/Blue3. O Meta Pixel e o advanced matching rodam para todo visitante; o aviso de cookies é só informativo; os dados de todo lead podem ir à Meta pela CAPI. Esta versão substitui a v1.2 (banner de aceite/recusa, GPC e proibição de dados pessoais à Meta deixaram de valer).

**LP NOVA DE CAPTAÇÃO = SEMPRE PRONTA PARA CAPI.** Ao criar qualquer landing page nova que capte leads, siga a skill do workspace `lp-pronta-para-capi` (Pixel para todo visitante, Lead único com event_id, advanced matching e envio do lead ao hub de leads do n8n no contrato v2, com fbp/fbc/IP/user agent). Isso vale mesmo que o pedido não mencione CAPI. Se faltar Pixel/dataset ou LP_ID, pergunte antes de publicar. Em LP existente, aplique a skill só quando pedido.

**REMIX / CÓPIA / DUPLICAÇÃO = LP NOVA.** Projeto criado por remix ou cópia de outra LP (ou cujo código, títulos, LP_ID, planilha ou evento ainda são os da LP original) conta como LP nova. Na primeira edição desse projeto, mesmo que o pedido seja só de conteúdo:
- aplique a skill `lp-pronta-para-capi` (no mínimo: Lead único com eventID só após o servidor confirmar o envio e página de obrigado protegida por marcador em sessionStorage);
- pergunte qual Pixel/dataset usar se o herdado for de outro produto, e o LP_ID da nova página;
- confirme que o destino dos leads (planilha, hub, LP_ID) é o da nova LP e não o da original; nunca altere o destino sem instrução, apenas pergunte;
- aponte textos herdados que não combinam com a nova LP (nome do evento, data, local, title/description);
- informe no resumo o que foi herdado e o que foi ajustado.

O Health Check do Growth Ops verifica estas regras automaticamente a cada 4 h e logo após o cadastro/sync da LP. LP fora do padrão aparece como "Não conforme" no painel.

1. **Meta Pixel:** use o Pixel/dataset informado para o produto da LP. Nunca reutilize o Pixel de outra marca/produto sem instrução explícita. Inicialize uma única vez por carregamento (um módulo de tracking, efeito no componente raiz), nunca em várias rotas. Antes do init, chame fbq('set','autoConfig',false,PIXEL_ID).
2. **Pixel para todo visitante:** carregue o Pixel e dispare o PageView na chegada, sem depender de aceite nem de GPC. Não use banner de "Aceitar/Rejeitar" nem "Configurações de cookies". Use só o aviso informativo de cookies (texto padrão abaixo), com um botão "Entendi" que apenas fecha o aviso e não controla nenhum script.
3. **Formulário:** mantenha o checkbox obrigatório de contato comercial e coloque, acima do botão de envio, o aviso padrão de uso dos dados (texto abaixo). Não crie checkbox de cookies de marketing.
4. **Conversão:** dispare fbq('track','Lead',{}, {eventID}) UMA vez, somente depois que o servidor confirmar o envio do formulário, usando o mesmo event_id (UUID) enviado ao hub e gravado junto com o lead. Nunca use apenas trackCustom para a conversão.
5. **Advanced matching:** no obrigado, antes do Lead, chame fbq('init', PIXEL_ID, { em, ph, fn }) com e-mail em minúsculas, telefone só números com 55 e primeiro nome em minúsculas (o Pixel faz o hash). Apague e-mail e telefone do sessionStorage logo depois do Lead.
6. **Página de obrigado:** grave um marcador em sessionStorage no envio; no obrigado, dispare o Lead só se o marcador existir e remova-o antes de disparar. Recarga, voltar ou acesso direto não disparam Lead. Se o Lead já foi disparado no envio, NÃO dispare outro no obrigado. Dispare os eventos dentro de useEffect, nunca em script inline do head da rota (head.scripts).
7. **Envio ao hub (contrato v2):** o lead vai da função de servidor da LP para o hub de leads do n8n institucional (POST https://n8n.investsmart.com.br/webhook/lp-leads, cabeçalho x-lp-token guardado em Secrets, nunca no navegador), com versao "2" e, além dos campos do v1: fbp, fbc (cookie _fbc ou fb.1.<ms da chegada>.<fbclid>), client_ip_address (primeiro IP válido em true-client-ip, cf-connecting-ip, x-real-ip e todos os itens de x-forwarded-for, descartando faixas da Cloudflare e IPs privados; se nenhum servir, vazio, nunca o IP de um servidor ou proxy. Referência: src/lib/client-ip.ts da LP bs-consorcio-geral), client_user_agent (cabeçalho user-agent), gclid, wbraid, gbraid. Campos ausentes vão como string vazia. Quem envia à Meta pela CAPI é o hub.
8. **Dados à Meta:** permitidos e-mail, telefone e primeiro nome (em hash, via advanced matching e pelo hub), fbp, fbc, IP e user agent. Nunca envie à Meta respostas financeiras (renda, parcela, patrimônio, aporte), valores, nem o nome do segmento de qualificação. Token da Meta nunca no código da LP; a LP nunca chama graph.facebook.com nem outro endpoint de CAPI.
9. **Ao terminar, informe no resumo:** Pixel usado, onde o Lead dispara, onde o event_id é gravado, se há obrigado protegido, se o advanced matching está ativo e se o envio ao hub usa o contrato v2.

**Textos padrão (aprovados, modelo das LPs da XP):**
- Aviso de cookies: "Este site usa cookies e dados pessoais de acordo com a nossa Política de Privacidade." (link para a política da marca)
- Aviso do formulário: "Ao prosseguir, seus dados podem ser usados pela {marca} e pelo Grupo InvestSmart para promover suas atividades, incluindo o envio de ofertas de produtos e serviços. Você pode se opor a esse uso a qualquer momento pelos nossos canais de privacidade e no momento do contato. Acesse a Política de Privacidade clicando aqui para mais detalhes." (link na expressão "clicando aqui")

Observações: datasets em Core Setup (seguros, finanças) têm a URL cortada pela própria Meta; campanhas devem otimizar pelo evento padrão Lead, não por conversão personalizada de URL. No Events Manager, "Rastrear eventos automaticamente sem código" deve ficar desligado.

Exceções (LP sem anúncios, Pixel compartilhado aprovado) são registradas pelo Marketing em data/tracking-policy.json do Growth Ops, não no código.

## Atualização de 29/12/2026 (fim do dia)
- A CAPI do Lead está em produção pelo hub desde 29/12, 17:13 (versão 69ba2350 do workflow), com deduplicação pelo event_id confirmada no Gerenciador de Eventos. A LP de consórcio (bs-consorcio-geral) é a referência do padrão.
- Regra do IP atualizada no item 7 do padrão: no domínio publicado o IP do visitante não chega à LP (proxy da Cloudflare). A LP descarta IPs da Cloudflare e manda vazio. No Health Check, IP vazio é aceitável; IP da Cloudflare (ex.: 2a06:98c0::/29) é "Não conforme".
- Ordem do Pixel: fbq('set','autoConfig',false,PIXEL_ID) ANTES do init.

## Core Setup e eventos automáticos da Meta

**Core Setup (dados protegidos da Meta).** Datasets de categorias restritas (seguros, serviços financeiros, saúde etc.) podem estar em *Core Setup*. Nesse modo, a própria Meta remove da URL de todos os eventos tudo o que vem depois do domínio. Exemplo confirmado em 30/11/2026: Pixel `350426613958835` (BeTratus). Nesses datasets:
- a checagem "evento na URL do obrigado" não se aplica;
- **conversão personalizada por URL nunca conta**, e a campanha deve otimizar pelo evento padrão `Lead`.

O Health Check lê a configuração do Pixel (`ProtectedDataMode`) e mostra isso como informação, não como defeito do código. Para conferir, use *Events Manager → dataset → Configurações → Restrições de dados*.

**Eventos automáticos da Meta.** Com "Rastrear eventos automaticamente sem código" ligado no Events Manager (padrão para Pixels novos desde 03/08/2026), a Meta pode disparar `Lead` sozinha no clique do botão do formulário, sem `eventID` e mesmo quando o envio falha. Isso duplica as conversões; foi confirmado na BeTratus em 30/11/2026. Mantenha a opção **desligada** em todos os Pixels das LPs. O Health Check aponta o padrão (um `Lead` com `eventID` e outro sem).

## Exceções e severidades

Ficam em [`data/tracking-policy.json`](../../data/tracking-policy.json):

- `lpsMidiaPaga`: LPs com tráfego pago. Nelas, sem Pixel ou sem Lead vira **Crítico**.
- `pixelsEsperados`: Pixel esperado quando o cadastro ainda não tem `extra.pixelId`.
- `compartilhamentoAprovado`: grupos de LPs autorizados a usar o mesmo Pixel, ou um Pixel aprovado por inteiro (`regra: "pixel"`). Desde 29/12/2026, o Pixel `328736425190714` (I2W) é compartilhado aprovado para LPs InvestSmart e be.smart, atuais e futuras. LPs da BeTratus continuam fora. Para os demais Pixels, vale a regra de Pixel exclusivo.
- `severities`: `critical`, `attention` ou `neutral` para cada regra. As chaves `pixelAntesDoConsentimento` e `pixelSemBannerDeConsentimento` são da v1.0 e hoje são ignoradas.

Como cada regra é verificada: [`docs/health-check.md`](../health-check.md).

## Onde ver o resultado

- **Painel Growth Ops → Health Check**: a coluna de tracking mostra "Padrão: conforme" ou "Padrão: N falha(s)", mais a quantidade de regras não verificáveis. Passando o mouse, aparecem o Pixel, as regras que falharam (✗) e as não verificáveis (?). Os motivos também entram no diagnóstico da LP.
- **`data/health-check.json`**: `items[].tracking.conformity.checks` (uma linha por regra) e `trackingSummary.pixels` (Pixel → LPs que o usam).
- **Teste sem publicar:** *Actions → Growth Ops - Health Check LPs → Run workflow*, com `publicar = não`. O resultado sai só como artefato.

Segurança: o Health Check intercepta todos os eventos do Pixel e todos os envios. Nada chega à Meta nem aos destinos de lead. São guardados apenas o nome do evento, o Pixel, se havia `eventID` e o caminho da URL, nunca a query string ou dados pessoais.

## Google Tag Manager padrão (desde 21/12/2026)

Todas as LPs da InvestSmart, be.smart e BeTratus usam o container **`GTM-KXR298D`** como GTM padrão. Registro no painel: **GTM Padrão para Landing Pages** (`gtm-padrao-landing-pages` em `data/registros.json`). Exceção já existente: as LPs do Planeja Brasil usam `GTM-TSMQ7JH` (registro *GTM - Planeja Brasil*) até o Marketing decidir a migração.

### Código base recebido (referência, não instalar como está)

```html
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-KXR298D"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
```

Três ajustes antes de instalar:

- **Falta o evento `gtm.js`.** O código carrega o container, mas não envia `{'gtm.start': ..., event: 'gtm.js'}` ao `dataLayer`. Sem ele, acionadores de *Inicialização* e *Todas as páginas* podem não disparar, e as tags que dependem deles ficam mudas.
- **`gtag('js', new Date())` é do gtag.js (GA4 direto), não do GTM.** Não atrapalha, mas não faz nada aqui.
- **Falta o `noscript`** logo após a abertura do `<body>`.

### Código recomendado

No `<head>` (em LP Lovable: `index.html`, ou a rota raiz, **uma única vez**):

```html
<!-- Google Tag Manager (padrão LPs) -->
<script>
  window.dataLayer = window.dataLayer || [];
  (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-KXR298D');
</script>
<!-- End Google Tag Manager -->
```

Logo após `<body>`:

```html
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KXR298D" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
```

### Regras do GTM

> **Alterado em 29/12/2026:** o padrão deixa de começar com o consentimento negado nas LPs com aviso informativo de cookies. As tags do Google disparam na chegada, sem banner, como nas LPs da XP, em linha com a orientação de Compliance de 28/12/2026. Decisão de Eduardo Amaral (Performance & Growth), que **vai comunicar a mudança ao Compliance**; até esta data a comunicação ainda não foi registrada aqui. As menções abaixo à "regra 5" e à "regra 7" do Pixel são da numeração da v1.0.

| # | Regra | Por que importa |
|---|---|---|
| G1 | **Um GTM por página**, `GTM-KXR298D`, instalado uma vez (head + noscript). Nunca por rota. | Container duplicado duplica page views e conversões. |
| G2 | **Sem consentimento negado por padrão** nas LPs com aviso informativo: não declarar `gtag('consent','default',{...:'denied'})` no código nem condicionar as tags do container a um aceite. | Sem banner, nada mudaria o estado para `granted`, e GA4 e Google Ads ficariam limitados ou bloqueados. Mesma lógica das regras 2 e 3 da v1.3. |
| G3 | **Meta Pixel em um lugar só**: no código (`src/lib/meta-pixel.ts`, padrão acima) **ou** no GTM, nunca nos dois. | Pixel em dobro gera `PageView` e `Lead` duplicados (regra 5). |
| G4 | **Page view em SPA** pelo acionador *Alteração no histórico* do GTM, não reinjetando o container. | LPs Lovable trocam de rota sem recarregar. |
| G5 | **Conversão:** `dataLayer.push({ event: 'lead_conversion', event_id })` **uma vez**, só depois de o servidor confirmar o envio, com o mesmo `event_id` do `Lead` do Pixel. | Mantém GA4/Google Ads alinhados com a Meta e permite deduplicar. |
| G6 | **Nada pessoal no `dataLayer`**: sem nome, e-mail, telefone, respostas financeiras ou URL com query string. | Mesma regra 7 do Pixel. |
| G7 | **Registrar no Growth Ops** o GTM de cada LP na ficha (`GTM ID`). LP com outro container = exceção documentada. | Hoje a maioria das fichas está com GTM "A VALIDAR". |

O Health Check ainda **não** verifica as regras G1–G7 automaticamente; ele só intercepta as requisições de GA4/Google Ads. Incluir essa checagem é uma pendência.

## Histórico: skill e endpoint central de CAPI de 30/11/2026 (SUBSTITUÍDO em 29/12/2026)

> **Substituído em 29/12/2026. Não usar em LP nova nem existente.** O desenho abaixo (banner de aceite, pacote assinado `lp-capi-event/v1`, `CAPI_GATEWAY_URL`, `CAPI_GATEWAY_SECRET`) foi descartado. Vale o padrão v1.3 no início deste documento: a skill `lp-pronta-para-capi` v2.0 e o envio pela função de servidor ao hub de leads do n8n (contrato v2), que manda o Lead à Meta. Mantido só como registro.


Desde 30/11/2026, o workspace da Lovable tem a skill **`lp-pronta-para-capi`**. O conhecimento do workspace manda usá-la em **toda LP nova de captação**. Ela gera o código-padrão:
- banner de consentimento com os textos aprovados (nunca inventados);
- Pixel único com `autoConfig` desligado;
- `Lead` único no obrigado, com `eventID`;
- `event_id` gravado junto com o lead;
- fbp/fbc lidos só com aceite, e IP e user agent capturados pelo servidor da LP;
- pacote `lp-capi-event/v1`, assinado com HMAC, para o endpoint central de CAPI.

O token da Meta nunca fica na LP. Sem os segredos `CAPI_GATEWAY_URL` e `CAPI_GATEWAY_SECRET`, a LP não envia nada e segue normalmente: fica pronta para ser ligada quando o endpoint central existir.

Contrato do pacote (allowlist): `schema`, `lp_id`, `dataset_id`, `event_name` = `Lead`, `event_id`, `event_time`, `action_source` = `website`, `event_source_url` (só a origem), `user_data.client_ip_address`, `user_data.client_user_agent`, `user_data.fbp`, `user_data.fbc` e `consent` (versão, origem e horário do aceite). Nome, e-mail, telefone, respostas e valores são proibidos. Cabeçalhos: `x-lp-id`, `x-timestamp` e `x-signature` = HMAC-SHA256 de `timestamp.corpo`.

**Pendente para ligar a CAPI:** o endpoint central (workflow novo, separado do hub de leads) recebe o pacote, valida a assinatura e o consentimento, guarda os tokens por dataset, envia à Meta, refaz o envio quando falha e registra o retorno. Ele depende de autorização do responsável pelo n8n e dos tokens de cada dataset.

## Changelog

- **v1.3 (29/12/2026):** orientação de Compliance de 28/12/2026 (padrão das LPs da XP/Blue3). Pixel e advanced matching para todo visitante; aviso de cookies só informativo; envio ao hub no contrato v2, que manda o Lead à Meta pela CAPI. Deixam de valer o banner de aceite/recusa, o GPC como recusa, a proibição de e-mail, telefone e nome à Meta e o endpoint central de CAPI. Segue proibido enviar dado financeiro, valor ou segmento de qualificação.
- **29/12/2026, complemento da v1.3:** GTM sem consentimento negado por padrão nas LPs com aviso informativo (regra G2); Pixel `328736425190714` como compartilhado aprovado para InvestSmart e be.smart.
- **v1.1 e v1.2:** não foram registradas neste repositório; o arquivo passou da v1.0 direto para a v1.3.
- **v1.0 (30/11/2026):** primeira versão. O texto completo está no histórico do Git.
