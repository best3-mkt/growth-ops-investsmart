> **ID canônico no Growth Ops:** `lp-onde-investir-2027`
> **Fonte:** cadastro pelo motor oficial `syncProject` + auditoria de código do repositório em 14/12/2026.

# Auditoria técnica: InvestSmart - Onde Investir em 2027

- **ID de documentação:** `lp-onde-investir-2027`
- **Project ID Lovable:** `f3112547-7350-420b-a5f6-b78cb70cefaf`
- **URL registrada:** https://id-preview--f3112547-7350-420b-a5f6-b78cb70cefaf.lovable.app (preview; domínio público A CONFIRMAR)
- **Status de publicação:** A validar
- **Último commit visto:** `163dc19d9078768b03311361b501488d07b91766`
- **Data de sincronização:** 14/12/2026, 13:10

## 1. Identificação e relação de versões
- **Campanha/família:** Landing Page / InvestSmart / Geração de Leads
- **Oferta:** e-book gratuito "Onde Investir em 2027" (Research XP, 68 páginas) como isca de lead.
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
  - `src/lib/lead.server.ts`: POST ao webhook com uma nova tentativa e timeout de 8 s.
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
- **Status do formulário:** implementado; **envio bloqueado** até configurar `GROWTHOPS_WEBHOOK_URL` (ver seção 4).

## 4. Fluxo real do lead e persistência
1. O navegador chama `submitLead`.
2. O servidor da LP faz `POST` JSON para o segredo `GROWTHOPS_WEBHOOK_URL`, com `Authorization: Bearer` do segredo opcional `GROWTHOPS_TOKEN`. Em caso de falha, tenta mais uma vez.
3. Só com HTTP 2xx o visitante vai para `/obrigado`.
4. Depois da confirmação, e só com aceite de publicidade, a LP envia o pacote de CAPI (seção 7).

- **Destino do lead:** webhook `GROWTHOPS_WEBHOOK_URL` — **NÃO CONFIGURADO** (pendência registrada no `roadmap.md` do projeto).
- **Efeito atual:** sem o segredo, `submitLead` responde `not_configured`. O visitante vê erro, **nenhum lead é gravado** e o Lead não dispara. A LP não pode receber tráfego pago neste estado.
- **Recomendação:** apontar o segredo para o hub n8n InvestSmart (padrão das LPs validadas, ex.: `n8n.investsmart.com.br/webhook/...`), com planilha ou CRM de destino definidos e um envio real testado.
- **Persistência própria:** nenhuma (sem banco na LP).

## 5. Payload e identificadores
- **Lovable Project ID:** `f3112547-7350-420b-a5f6-b78cb70cefaf`
- **Growth Ops Record ID:** `lp-onde-investir-2027`
- **Campo `origem` no payload:** `lp-onde-investir-2027` (igual ao ID canônico).
- **Campo `lp_id` no payload e na CAPI:** `onde-investir-2027`.
- **Campos enviados ao webhook:** `nome, email, whatsapp, patrimonio, quer_assessor, consentimento_lgpd, quiz_objetivo, quiz_perfil, quiz_alocacao, utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, fbclid, landing_url, referrer, device, timestamp, event_id, origem, lp_id`.
- **`event_id`:** UUID gerado no envio; é o mesmo do evento Lead do Pixel e do pacote de CAPI. O destino deve gravá-lo com o lead.

## 6. Atribuição e UTMs
- **Captura de UTMs:** sim. `utm_*`, `gclid` e `fbclid` são lidos na primeira visita e guardados em `sessionStorage` (`src/lib/tracking.ts`).
- Também seguem `landing_url`, `referrer` e `device` (mobile, tablet ou desktop).

## 7. Tracking e eventos
- **GTM ID:** `NÃO CONFIGURADO` (`VITE_GTM_ID` vazio; sem ele o GTM não carrega). GTM entra com Consent Mode negado e é atualizado pela escolha no aviso.
- **GA4 ID:** via GTM (não configurado).
- **Meta Pixel:** `328736425190714`.
  - Atenção (regra 3 do padrão): este Pixel já é usado por 29 LPs no Health Check. Sem um Pixel próprio do produto, ou a inclusão em `compartilhamentoAprovado`, a LP gera alerta de Pixel compartilhado.
- **Eventos do Pixel:** `PageView` por rota; `Lead` **uma única vez, no `/obrigado`**, com `eventID`, só se houve envio confirmado nesta aba (marcador `lp_lead_pending` em `sessionStorage`). Recarga, voltar e acesso direto não disparam. `autoConfig` desligado; sem `noscript`.
- **dataLayer:** `page_view, scroll_50, scroll_90, cta_click, quiz_start, quiz_complete, form_open, form_step_2, form_submit, lead_success, ebook_download, whatsapp_click`. Nenhum evento leva dados pessoais nem respostas financeiras.
- **CAPI:** pacote `lp-capi-event/v1` (allowlist do padrão, HMAC-SHA256, IP e user agent capturados no servidor, fbp/fbc só com aceite). **Desligada:** faltam `CAPI_GATEWAY_URL` e `CAPI_GATEWAY_SECRET`. Sem eles, nada é enviado e o fluxo comercial segue normal.
- **Conformidade esperada com `docs/tracking/padrao-rastreamento-lps.md`:** regras 2, 4, 5, 6, 7, 8 e 9 atendidas no código; regra 3 pendente (Pixel compartilhado); regra 1 depende do Pixel definitivo. Confirmar pelo Health Check.

## 8. Página de obrigado
- **Existe:** sim, `/obrigado`, com `noindex, nofollow`.
- **Conteúdo:** botão de download do e-book (PDF do projeto ou `VITE_EBOOK_URL`), CTA de WhatsApp para assessor (`VITE_WHATSAPP`, ainda vazio) e capítulos sugeridos.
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
- **Classificação:** Alto enquanto o webhook não estiver configurado (perda total de leads se a LP receber tráfego).
- Pixel compartilhado com 29 LPs (mistura de conversões na otimização).
- Configurações públicas vazias (GTM, WhatsApp, CNPJ, links legais).
- Domínio público não registrado no Growth Ops (Health Check usa a URL do cadastro).

## 12. O que não pode quebrar
- Não alterar `lp-onde-investir-2027` / `onde-investir-2027` sem reconciliar no manifesto.
- Envio de lead só por `submitLead`, no servidor; redirecionar para `/obrigado` só após confirmação do webhook.
- Um único `Lead` por envio, com o mesmo `event_id` do lead e da CAPI.
- Pixel e GTM só depois do consentimento; nada de dados pessoais ou query string para Meta e dataLayer.
- Textos do aviso de cookies só com versão aprovada pelo Compliance.

## 13. Pendências e próxima ação
1. Configurar o segredo `GROWTHOPS_WEBHOOK_URL` (e `GROWTHOPS_TOKEN`, se o hub exigir) na Lovable e testar um envio real até o destino.
2. Definir o Pixel do produto (ou aprovar o compartilhamento em `data/tracking-policy.json`) e registrar em `extra.pixelId`.
3. Preencher `VITE_GTM_ID`, `VITE_WHATSAPP`, `VITE_CNPJ`, `VITE_PRIVACY_URL` e `VITE_TERMS_URL`.
4. Registrar o domínio público da LP publicada.
5. Depois dos itens 1 e 2, incluir `lp-onde-investir-2027` em `lpsMidiaPaga` (`data/tracking-policy.json`) e rodar o Health Check.
6. Confirmar a autorização da XP para distribuir o e-book e os números da InvestSmart exibidos (R$ 31 bi, NPS 94,4, G20).
7. Opcional: renomear o repositório para `best3-mkt/onde-investir-2027` e adicionar ao README do projeto o link `lovable.dev/projects/<uuid>` e a linha `**Live app**:`, para a descoberta automática reconhecer o repositório.
