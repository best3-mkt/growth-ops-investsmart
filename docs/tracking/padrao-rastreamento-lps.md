# Padrão de rastreamento das Landing Pages (v1.0)

Padrão único para Meta Pixel e Google Tag Manager em todas as LPs da InvestSmart, be.smart e BeTratus feitas na Lovable.
Existe por um motivo prático: em 30/11/2026, uma auditoria encontrou LPs sem Pixel, Lead duplicado,
Lead disparado em qualquer visita ao obrigado, eventos com a URL errada e o mesmo Pixel em 9 LPs de
produtos diferentes. Tudo isso passava como "OK" no Health Check anterior.

Este documento é a fonte das regras. O **Health Check** verifica cada uma a cada 4 horas e logo após
qualquer cadastro ou sincronização da LP no Growth Ops. A **Lovable** recebe o mesmo texto como
conhecimento do workspace (seção final), para construir as páginas já conformes.

## Regras

| # | Regra | Por que importa | Como o Health Check verifica |
|---|---|---|---|
| 1 | **Toda LP com anúncio Meta tem Meta Pixel.** | Sem Pixel, a campanha pontua zero. | Carrega a página (e aceita cookies, se houver banner) e procura o Pixel. LP em `lpsMidiaPaga` sem Pixel = **Crítico**. |
| 2 | **O Pixel no ar é o Pixel cadastrado.** Registrar `extra.pixelId` no Growth Ops. | Eventos indo para outro dataset não aparecem na campanha. | Compara o `id` das requisições do Pixel com `extra.pixelId` (ou `pixelsEsperados` na política). |
| 3 | **Um Pixel por produto/marca**, ou compartilhamento aprovado explicitamente. | Pixel compartilhado mistura conversões de produtos diferentes na otimização e na atribuição por clique. | Cruza os Pixels de todas as LPs. Compartilhamento fora de `compartilhamentoAprovado` = alerta. |
| 4 | **O envio do formulário dispara o evento padrão `Lead`**, só depois de o envio ser confirmado. | Eventos personalizados (`trackCustom`) não servem para campanhas otimizadas para Lead. | Envio simulado e interceptado; exige `Lead` no envio. |
| 5 | **Exatamente um `Lead` por envio.** | Lead duplicado infla conversões e subestima o custo por lead. | Conta os eventos `Lead` de um único envio. |
| 6 | **`Lead` com `eventID`** igual ao `event_id` enviado ao servidor/hub. | Necessário para deduplicar com a Conversions API. | Verifica o parâmetro `eid` do evento. (Recomendação; não rebaixa o veredito por padrão.) |
| 7 | **Se existe página de obrigado, os eventos dela registram a URL do obrigado.** Disparar o Pixel depois que a rota mudou (efeito do componente), nunca em script inline do `<head>` da rota. | Conversão personalizada por "URL contém obrigado" nunca conta se o evento sai com a URL da home. | Compara a URL (`dl`) dos eventos com a URL do obrigado alcançada no envio. |
| 8 | **O obrigado só dispara `Lead` se houve envio nesta sessão** (marcador em `sessionStorage` gravado no envio e consumido uma vez). | Recarga, botão voltar, link compartilhado e robôs viram conversão falsa. | Abre o obrigado diretamente, sem envio, e verifica se sai `Lead`. |
| 9 | **Pixel só depois do consentimento de publicidade**, com banner e opção de recusar. O consentimento comercial do formulário não autoriza publicidade. | LGPD e consistência da medição entre LPs. | Detecta banner, Pixel antes do aceite, ou Pixel sem nenhum banner. |

**Core Setup (dados protegidos da Meta).** Datasets de categorias restritas (seguros, serviços financeiros, saúde etc.) podem estar em *Core Setup*. Nesse modo, a própria Meta remove da URL de todos os eventos tudo o que vem depois do domínio. Exemplo confirmado em 30/11/2026: Pixel `350426613958835` (BeTratus). Nesses datasets:
- a regra 7 não se aplica;
- **conversão personalizada por URL nunca conta**, e a campanha deve otimizar pelo evento padrão `Lead`.

O Health Check lê a configuração do Pixel (`ProtectedDataMode`) e mostra isso como informação, não como defeito do código. Para conferir, use *Events Manager → dataset → Configurações → Restrições de dados*.

**Eventos automáticos da Meta.** Com "Rastrear eventos automaticamente sem código" ligado no Events Manager (padrão para Pixels novos desde 03/08/2026), a Meta pode disparar `Lead` sozinha no clique do botão do formulário, sem `eventID` e mesmo quando o envio falha. Isso duplica as conversões; foi confirmado na BeTratus em 30/11/2026. Mantenha a opção **desligada** em todos os Pixels das LPs. O Health Check aponta o padrão (um `Lead` com `eventID` e outro sem).

Exceções e severidades ficam em [`data/tracking-policy.json`](../../data/tracking-policy.json):

- `lpsMidiaPaga`: LPs com tráfego pago. Nelas, sem Pixel ou sem Lead vira **Crítico**.
- `pixelsEsperados`: Pixel esperado quando o cadastro ainda não tem `extra.pixelId`.
- `compartilhamentoAprovado`: grupos de LPs autorizados a usar o mesmo Pixel (por exemplo, com conversões personalizadas por domínio).
- `severities`: `critical`, `attention` ou `neutral` para cada regra.

## Onde ver o resultado

- **Painel Growth Ops → Health Check**: a coluna de tracking mostra "Padrão: conforme" ou "Padrão: N falha(s)". Passando o mouse, aparecem o Pixel e as regras que falharam. Os motivos também entram no diagnóstico da LP.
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
  function gtag(){dataLayer.push(arguments);}
  gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    analytics_storage: 'denied', wait_for_update: 500
  });
  (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-KXR298D');
</script>
<!-- End Google Tag Manager -->
```

Logo após `<body>`:

```html
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-KXR298D" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
```

### Regras do GTM

| # | Regra | Por que importa |
|---|---|---|
| G1 | **Um GTM por página**, `GTM-KXR298D`, instalado uma vez (head + noscript). Nunca por rota. | Container duplicado duplica page views e conversões. |
| G2 | **Consent Mode v2 negado por padrão.** O banner de cookies chama `gtag('consent','update',{...:'granted'})` no aceite e volta para `denied` na revogação. Tags de publicidade dentro do container respeitam o consentimento. | Mesma regra 9 do Pixel: LGPD e medição consistente. Se a LP ainda não tem banner, vale a mesma ressalva da Lovable: não condicionar a um aceite impossível; registrar a pendência. |
| G3 | **Meta Pixel em um lugar só**: no código (`src/lib/meta-pixel.ts`, padrão acima) **ou** no GTM, nunca nos dois. | Pixel em dobro gera `PageView` e `Lead` duplicados (regra 5). |
| G4 | **Page view em SPA** pelo acionador *Alteração no histórico* do GTM, não reinjetando o container. | LPs Lovable trocam de rota sem recarregar. |
| G5 | **Conversão:** `dataLayer.push({ event: 'lead_conversion', event_id })` **uma vez**, só depois de o servidor confirmar o envio, com o mesmo `event_id` do `Lead` do Pixel. | Mantém GA4/Google Ads alinhados com a Meta e permite deduplicar. |
| G6 | **Nada pessoal no `dataLayer`**: sem nome, e-mail, telefone, respostas financeiras ou URL com query string. | Mesma regra 7 do Pixel. |
| G7 | **Registrar no Growth Ops** o GTM de cada LP na ficha (`GTM ID`). LP com outro container = exceção documentada. | Hoje a maioria das fichas está com GTM "A VALIDAR". |

O Health Check ainda **não** verifica as regras G1–G7 automaticamente; ele só intercepta as requisições de GA4/Google Ads. Incluir essa checagem é uma pendência.

## Skill da Lovable: `lp-pronta-para-capi`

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

## Texto para a Lovable (conhecimento do workspace)

Cole no *Workspace knowledge* da Lovable, para que toda LP nova ou editada já nasça conforme:

```text
PADRÃO DE RASTREAMENTO — LPs InvestSmart / be.smart / BeTratus (v1.0)
Fonte: growth-ops-investsmart/docs/tracking/padrao-rastreamento-lps.md. O Health Check do Growth Ops verifica estas regras automaticamente.

1. Meta Pixel: use o Pixel/dataset informado para o produto da LP. Nunca reutilize o Pixel de outra marca/produto sem instrução explícita. Inicialize uma única vez por carregamento (um módulo src/lib/meta-pixel.ts), nunca em várias rotas.
2. Consentimento: carregue o Pixel só depois do aceite de publicidade (banner com "Aceitar" e "Rejeitar" e acesso permanente a "Configurações de cookies"). Respeite o GPC. O checkbox de contato comercial do formulário NÃO autoriza publicidade. Na revogação, chame fbq('consent','revoke').
3. Conversão: dispare fbq('track','Lead',{}, {eventID}) UMA vez, somente depois de o servidor confirmar o envio do formulário. Use o mesmo event_id (UUID) enviado ao servidor/hub. Nunca use apenas trackCustom para a conversão.
4. Página de obrigado: grave um marcador em sessionStorage no envio. No obrigado, dispare o Lead só se o marcador existir, e então remova-o. Recarga, voltar ou acesso direto não disparam Lead. Se o Lead já foi disparado no envio, NÃO dispare outro no obrigado.
5. Dispare eventos do obrigado dentro de useEffect do componente, depois de a rota mudar. Nunca em script inline do head da rota (head.scripts), porque o evento sai com a URL da página anterior.
6. Não coloque noscript/img do Pixel quando houver consentimento, porque ele não respeita a escolha do visitante.
7. Não envie à Meta dados pessoais, respostas financeiras (renda, parcela, patrimônio) ou URLs com query string.
8. Ao terminar, informe no resumo: Pixel usado, onde o Lead dispara, se há obrigado protegido e como o consentimento funciona.
```
