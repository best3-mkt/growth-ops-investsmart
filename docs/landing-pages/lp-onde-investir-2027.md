> **ID canônico no Growth Ops:** `lp-onde-investir-2027`
> **Fonte:** cadastro pelo motor oficial `syncProject` + auditoria de código do repositório em 14/12/2026, atualizado no mesmo dia após a integração com o hub n8n e o teste real de envio.

# Auditoria técnica: InvestSmart - Onde Investir em 2027

- **ID de documentação:** `lp-onde-investir-2027`
- **Project ID Lovable:** `f3112547-7350-420b-a5f6-b78cb70cefaf`
- **URL pública:** https://onde-investir-2027.lovable.app (confirmada em 14/12/2026)
- **URL de preview:** https://id-preview--f3112547-7350-420b-a5f6-b78cb70cefaf.lovable.app
- **Status de publicação:** A validar
- **Último commit visto:** `e26dd05af5966e9c7cf673f643f0e553aaa6686f` (entrega pelo WhatsApp, ainda não publicado). Em produção: `d30c4139e28029351604a4a74d90d90b220859e4` (formato do hub n8n), publicado em 14/12/2026 às 14:50.
- **Data de sincronização:** 14/12/2026, 13:10

## 1. Identificação e relação de versões
- **Campanha/família:** Landing Page / InvestSmart / Geração de Leads
- **Oferta:** e-book gratuito "Onde Investir em 2027" (Research XP, 68 páginas) como isca de lead, **entregue pelo WhatsApp** informado no cadastro (sem download na LP).
- **Tráfego previsto:** mídia paga (Meta Ads e Google Ads), majoritariamente mobile.
- **Variação/relação:** projeto individual; sem remix ou cópia conhecida.
- **Editor Lovable:** https://lovable.dev/projects/f3112547-7350-420b-a5f6-b78cb70cefaf
- **Projeto oficial:** sim (único projeto Lovable desta campanha).

## 2. Tecnologia e arquivos críticos
- **Repositório GitHub:** `best3-mkt/screenshot-perfect-11` (nome gerado automaticamente pela Lovable; sugerido renomear para `onde-investir-2027`).
- **Stack:** TanStack Start + React + TypeScript + Tailwind (template Lovable `tanstack_start_ts_current`).
- **Rotas:** `/` (landing) e `/obrigado` (agradecimento, `noindex, nofollow`).
- **Arquivos críticos:**
  - `src/lib/lead.functions.ts`: função de servidor `submitLead` (único ponto de envio do lead).
  - `src/lib/lead.server.ts`: POST ao webhook com uma nova tentativa e timeout de 8 s; autenticação pelo header `x-lp-token`.
  - `src/services/lead.ts`: montagem do payload.
  - `src/lib/lead-schema.ts`: validação Zod (navegador e servidor).
  - `src/lib/capi.server.ts`: pacote `lp-capi-event/v1` com HMAC.
  - `src/lib/capi-config.ts`: `LP_ID`, `PIXEL_ID` e versão dos textos de consentimento.
  - `src/lib/site-config.ts`: configurações públicas (GTM, WhatsApp, CNPJ, links legais, PDF).
  - `src/lib/consent.ts` e `src/lib/consent-texts.ts`: aviso de cookies.
  - `src/lib/meta-pixel.ts`: Pixel único com `autoConfig` desligado.
  - `src/routes/__root.tsx`: instalação de Pixel e GTM; lugar reservado para script do Growth Ops.
  - `src/routes/obrigado.tsx`: Lead e `lead_success` protegidos.
- **Testes:** `src/test/lead.test.ts` e `src/test/app-routing.test.tsx` (`vitest run`).

## 3. Formulário, campos e validações
- **Provedor do formulário:** formulário React (react-hook-form + Zod) com envio por função de servidor (`submitLead`).
- **Campos:** nome, e-mail, WhatsApp (DDD obrigatório), patrimônio investido (faixa), consentimento LGPD (obrigatório) e "quero falar com um assessor" (opcional).
- **Validações:** Zod no navegador e no servidor; e-mail com checagem do domínio por DNS (falha aberta); WhatsApp brasileiro.
- **Anti-spam:** honeypot `website` e tempo mínimo de preenchimento (`MIN_FILL_MS`).
- **Quiz:** respostas opcionais `quiz_objetivo`, `quiz_perfil`, `quiz_alocacao` enviadas com o lead.
- **Status do formulário:** implementado e funcionando; envio real testado de ponta a ponta em 14/12/2026 (ver seção 4).

## 4. Fluxo real do lead e persistência
1. O navegador chama `submitLead`.
2. O servidor da LP faz `POST` JSON para o segredo `GROWTHOPS_WEBHOOK_URL` (hub n8n InvestSmart, `https://n8n.investsmart.com.br/webhook/lp-leads`), com o segredo `GROWTHOPS_TOKEN` no header `x-lp-token`. Em caso de falha, tenta mais uma vez.
3. No n8n, o workflow **[Marketing] Hub de leads das LPs** valida o lead no nó "Valida e normaliza" (cadastro `onde-investir-2027`, frente InvestSmart) e responde à LP.
4. Só com HTTP 2xx o visitante vai para `/obrigado`.
5. Em seguida o hub envia a conversão ao **RD Station** (`investsmart-onde-investir-2027`, com consentimento de comunicação) e o lead à **Findor InvestSmart** (campanha `growth_onde_investir_2027`), que faz o contato e a **entrega do e-book pelo WhatsApp**.
6. Depois da confirmação, e só com aceite de publicidade, a LP envia o pacote de CAPI (seção 7).

- **Destino do lead:** hub n8n → RD Station + Findor InvestSmart. Segredos `GROWTHOPS_WEBHOOK_URL` e `GROWTHOPS_TOKEN` configurados em 14/12/2026 (valores não registrados).
- **Teste real (14/12/2026):** execuções n8n 1518820, 1518839 e 1518872 com validação OK, RD 200 e Findor 200 (`accepted`); `origem` com a URL da LP.
- **Persistência própria:** nenhuma (sem banco na LP). O histórico permanente fica no RD Station; as execuções do n8n expiram.
- **Risco de duplicidade (RD/Findor):** a LP reenvia uma vez em erro ou timeout de 8 s (mesmo `event_id`), gera um novo `event_id` em "Tentar novamente" e o hub não deduplica por `event_id`. Correção proposta e pendente de decisão: `event_id` estável nas novas tentativas, sem reenvio em 4xx e deduplicação por `event_id` no hub.

## 5. Payload e identificadores
- **Lovable Project ID:** `f3112547-7350-420b-a5f6-b78cb70cefaf`
- **Growth Ops Record ID:** `lp-onde-investir-2027`
- **Campo `origem` no payload:** `lp-onde-investir-2027` (igual ao ID canônico).
- **Campo `lp_id` no payload e na CAPI:** `onde-investir-2027`.
- **Campos enviados ao webhook (formato do hub, commit `d30c413`):** `lp_id, event_id, submitted_at, nome, email, telefone, consentimento, page_url, origem, utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, fbclid` e `respostas {patrimonio, quer_assessor, quiz_objetivo, quiz_perfil, quiz_alocacao}`. `referrer` e `device` deixaram de ser enviados.
- **`event_id`:** UUID gerado no envio; é o mesmo do evento Lead do Pixel e do pacote de CAPI. O destino deve gravá-lo com o lead.

## 6. Atribuição e UTMs
- **Captura de UTMs:** sim. `utm_*`, `gclid` e `fbclid` são lidos na primeira visita e guardados em `sessionStorage` (`src/lib/tracking.ts`).
- A URL de entrada (`landing_url`) segue como `page_url` e vira a `origem` na Findor.

## 7. Tracking e eventos
> **Substituído em 29/12/2026:** o pacote `lp-capi-event/v1` com HMAC (`CAPI_GATEWAY_URL`, `CAPI_GATEWAY_SECRET`) e o Pixel só após aceite, descritos nesta ficha (seções 2, 4, 5, 7, 10 e 12), são da arquitetura antiga. Vale o [padrão v1.3](../tracking/padrao-rastreamento-lps.md). A ficha descreve o código como estava; esta LP ainda não foi migrada.

- **GTM ID:** `NÃO CONFIGURADO` (`VITE_GTM_ID` vazio; sem ele o GTM não carrega). GTM entra com Consent Mode negado e é atualizado pela escolha no aviso.
- **GA4 ID:** via GTM (não configurado).
- **Meta Pixel:** `328736425190714`.
  - Atenção (regra 3 do padrão): este Pixel já é usado por 29 LPs no Health Check. Sem um Pixel próprio do produto, ou a inclusão em `compartilhamentoAprovado`, a LP gera alerta de Pixel compartilhado.
- **Eventos do Pixel:** `PageView` por rota; `Lead` **uma única vez, no `/obrigado`**, com `eventID`, só se houve envio confirmado nesta aba (marcador `lp_lead_pending` em `sessionStorage`). Recarga, voltar e acesso direto não disparam. `autoConfig` desligado; sem `noscript`.
- **dataLayer:** `page_view, scroll_50, scroll_90, cta_click, quiz_start, quiz_complete, form_open, form_step_2, form_submit, lead_success`. `ebook_download` e `whatsapp_click` saem com a página de obrigado nova (commit `e26dd05`). Nenhum evento leva dados pessoais nem respostas financeiras.
- **Atenção:** `form_submit` vai marcado como `generate_lead` e dispara a cada clique em enviar, inclusive em tentativas que falham. A conversão no GTM/GA4/Google Ads deve usar `lead_success` (uma vez, no `/obrigado`).
- **CAPI:** pacote `lp-capi-event/v1` (allowlist do padrão, HMAC-SHA256, IP e user agent capturados no servidor, fbp/fbc só com aceite). **Desligada:** faltam `CAPI_GATEWAY_URL` e `CAPI_GATEWAY_SECRET`. Sem eles, nada é enviado e o fluxo comercial segue normal.
- **Conformidade esperada com `docs/tracking/padrao-rastreamento-lps.md`:** regras 2, 4, 5, 6, 7, 8 e 9 atendidas no código; regra 3 pendente (Pixel compartilhado); regra 1 depende do Pixel definitivo. Confirmar pelo Health Check.

## 8. Página de obrigado
- **Existe:** sim, `/obrigado`, com `noindex, nofollow`.
- **Conteúdo (commit `e26dd05`, pendente de publicação):** apenas confirma que o e-book chegará pelo WhatsApp informado ("Seu e-book está a caminho!"). Sem download, sem CTA de assessor e sem barra inferior. Até a publicação, a versão no ar ainda mostra o botão de download.
- **Primeiro nome:** passado por `sessionStorage`, nunca pela URL.

## 9. SEO
- **Title:** "Onde Investir em 2027 | InvestSmart XP"; descrição e Open Graph definidos por rota.
- **og:image:** injetada pela hospedagem da Lovable.
- **Status:** adequado para LP de mídia paga; `/obrigado` fora do índice.

## 10. LGPD e segurança
- **Termo de consentimento do formulário:** checkbox obrigatório, desmarcado por padrão; links de Privacidade e Termos via `VITE_PRIVACY_URL` e `VITE_TERMS_URL` (**ainda vazios**).
- **Aviso de cookies:** textos da Política IS nº 04 (versão `politica-cookies-is04-v01-rev-2025-05-12`), com Aceitar, Rejeitar e Configuração de cookies; GPC conta como recusa; Pixel só após aceite de Marketing.
- **Segredos:** webhook, token e CAPI ficam só no servidor (nunca `VITE_`).
- **Compliance de conteúdo:** rodapé com aviso CVM 178/2023 e "não constitui recomendação"; CNPJ via `VITE_CNPJ` (**vazio**).
- **Direitos do e-book:** o disclaimer do material da XP proíbe redistribuição sem consentimento expresso da XP. Confirmar a autorização antes de veicular.

## 11. Riscos
- **Classificação:** Médio. O envio ao hub está funcionando; restam os pontos abaixo.
- Conversão duplicada no RD e contato duplicado na Findor (ver seção 4).
- Entrega do e-book depende da campanha Findor `growth_onde_investir_2027` enviar o PDF.
- Pixel compartilhado com 29 LPs (mistura de conversões na otimização).
- Configurações públicas vazias (GTM, CNPJ, links legais).

## 12. O que não pode quebrar
- Não alterar `lp-onde-investir-2027` / `onde-investir-2027` sem reconciliar no manifesto.
- Envio de lead só por `submitLead`, no servidor; redirecionar para `/obrigado` só após confirmação do webhook.
- Um único `Lead` por envio, com o mesmo `event_id` do lead e da CAPI.
- Pixel e GTM só depois do consentimento; nada de dados pessoais ou query string para Meta e dataLayer.
- Textos do aviso de cookies só com versão aprovada pelo Compliance.

## 13. Pendências e próxima ação
1. Publicar o commit `e26dd05` (entrega pelo WhatsApp) e confirmar que a campanha Findor `growth_onde_investir_2027` envia o PDF.
2. Decidir a proteção contra conversão duplicada (seção 4).
3. Revisar com o Compliance se o texto de consentimento deve citar o WhatsApp.
4. Conferir no GTM que a conversão usa `lead_success`, não `form_submit`.
5. Definir o Pixel do produto (ou aprovar o compartilhamento em `data/tracking-policy.json`) e registrar em `extra.pixelId`.
6. Preencher `VITE_GTM_ID`, `VITE_CNPJ`, `VITE_PRIVACY_URL` e `VITE_TERMS_URL`.
7. Incluir `lp-onde-investir-2027` em `lpsMidiaPaga` (`data/tracking-policy.json`) e rodar o Health Check.
8. Confirmar a autorização da XP para distribuir o e-book e os números da InvestSmart exibidos (R$ 31 bi, NPS 94,4, G20).
9. Atualizar o teste `src/test/lead.test.ts` (ainda espera o header `Bearer`) e o README do projeto Lovable.
10. Opcional: renomear o repositório para `best3-mkt/onde-investir-2027` e adicionar ao README do projeto o link `lovable.dev/projects/<uuid>` e a linha `**Live app**:`, para a descoberta automática reconhecer o repositório.
