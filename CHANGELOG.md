# Changelog

## 2026-12-29 — Padrão de rastreamento v1.3 e Health Check

- `docs/tracking/padrao-rastreamento-lps.md` passa à v1.3 (orientação de Compliance de 28/12/2026). O endpoint central de CAPI (`lp-capi-event/v1`) fica marcado como substituído.
- Health Check, removido: regra "Pixel só após consentimento" (Pixel antes do aceite e Pixel sem banner).
- Health Check, novo: PageView na chegada, Pixel inicializado uma vez, `autoConfig` desligado, aviso informativo de cookies, aviso no formulário, Lead após confirmação do servidor, advanced matching, envio ao hub no contrato v2, IP do visitante e nenhum dado financeiro no Pixel.
- Novo resultado "não verificável", que não conta como "Não conforme" e aparece no painel.
- `scripts/discover-lead-sources.mjs` também lê do código da LP o contrato v2 e o filtro de IP. A primeira rodada relê todos os repositórios uma vez.
- `data/tracking-policy.json`: Pixel `328736425190714` como compartilhado aprovado para InvestSmart e be.smart (novo formato por Pixel; BeTratus fora). Severidades e demais regras não mudaram.
- GTM padrão (`GTM-KXR298D`): sem consentimento negado por padrão nas LPs com aviso informativo. Eduardo Amaral vai comunicar ao Compliance.
- Onde Investir em 2027: `capiStatus` passa a "pendente: migrar para o hub, contrato v2".

## 2026-12-21 — GTM padrão para todas as landing pages

- Definido `GTM-KXR298D` como Google Tag Manager padrão de todas as LPs (InvestSmart, be.smart, BeTratus). Planeja Brasil mantém `GTM-TSMQ7JH` até decisão de migração.
- Novo registro **GTM Padrão para Landing Pages** (`gtm-padrao-landing-pages`), status "A validar", com o código base recebido e o código recomendado.
- `docs/tracking/padrao-rastreamento-lps.md`: nova seção "Google Tag Manager padrão" com regras G1–G7 (instalação única, Consent Mode negado por padrão, Pixel em um lugar só, page view em SPA, `lead_conversion` com `event_id`).
- Código base recebido não envia o evento `gtm.js` nem tem `noscript`; o código recomendado corrige isso. Nenhuma LP foi alterada.

## 2026-12-01 — Mais LPs com "dias sem conversão": ligação pelo endereço publicado e data na planilha do Glow

- Descoberta de fontes: repositório sem ID Lovable passa a ser ligado à LP pelo endereço publicado (nome do repositório = subdomínio `*.lovable.app`/`*.workers.dev`), nome exato primeiro e forma sem hífen só sem ambiguidade. Não cria nem funde cadastros; marcado como `matchedBy: "url-publicada"`. Cobre ~26 LPs que estavam "não monitoradas" (Atibaia orgânico, Vinhedo, Matriz 14/11, Maracanã, Meu Novo Lar, Bancários, Recruit Day etc.).
- Aba declarada em constante (`SHEET_NAME = 'Página1'`) agora é reconhecida.
- Maracanã Glow: a planilha "Campanha IS - Maracana" não tinha data do lead. Criada a coluna F "Data do lead" e a função `submit-to-sheets` passou a gravar data/hora de São Paulo nela (e deixou de registrar nome/e-mail/telefone em log). Leads anteriores a 01/12/2026 ficam sem data. Fonte fixada em `conversion-sources.json`.
- Consórcio Geral: monitor lê a aba "Backup n8n" (ver entrada abaixo no mesmo PR).

## 2026-12-01 — "Dias sem conversão" automático para todas as LPs

- Motivo: o painel mostrava "Não demonstrável" para as 64 LPs: 46 sem fonte de leads documentada, 15 com planilha mas sem credencial Google e 3 dependentes de `N8N_API_KEY`.
- Novo `scripts/discover-lead-sources.mjs` (rodada de sync): lê o código de cada LP no GitHub e identifica a planilha Google (com a aba) ou o webhook n8n para onde o lead vai; grava `data/lead-sources.auto.json` (sem tokens e sem dados de leads). Só relê repositórios com push novo.
- Health Check: usa essa fonte quando a LP não tem `conversion-sources.json` nem planilha no cadastro; prefere a planilha quando não há `N8N_API_KEY`. `conversion-sources.json` continua com prioridade.
- Painel: para cada LP não monitorada, mostra o que falta (conta de serviço Google, compartilhar planilha, `N8N_API_KEY` ou fonte manual).
- Requer o segredo `GOOGLE_SERVICE_ACCOUNT_JSON` e compartilhar as planilhas como Leitor com a conta de serviço (passo a passo em `docs/health-check.md`).

## 2026-12-01 — Conta do GitHub renomeada para best3-mkt

- A conta dona dos repositórios passou de `gestaobankrio-code` para `best3-mkt`.
- Atualizados os caminhos de repositório no cadastro (`registros.json`, `landing-pages.json`, `lovable-projects.json`), nas fichas das LPs, nos links do painel (Actions, Issues, GitHub Pages) e na documentação.
- Histórico preservado: `data/auditoria.json` e `data/health-check.json` não foram reescritos (o Health Check se regenera sozinho).
- Descoberta automática: o dono vem de `GITHUB_REPOSITORY_OWNER` no Actions e a comparação com o cadastro usa só o nome do repositório, para que uma nova troca de nome da conta não quebre o cadastro automático nem gere duplicidade.
- Painel agora em https://best3-mkt.github.io/growth-ops-investsmart/ (o endereço antigo do GitHub Pages deixa de funcionar com a troca de nome).

## 2026-11-30 — Cadastro automático de LPs novas da Lovable

- Motivo: a LP `isday-lesgars` (30/11) não entrou no Growth Ops. A Lovable não instala o aviso `notify-growth-ops.yml` nos repositórios, e a rodada agendada do sync rodava sem dados e não fazia nada. Todas as LPs cadastradas até hoje entraram manualmente.
- Novo `scripts/discover-lovable-repos.mjs`: lista os repositórios da organização, reconhece projetos Lovable pelo README/`.lovable` e cadastra os que faltam pelo motor oficial (`syncProject`), com status "A validar".
- Só cadastra repositórios criados a partir de 30/11/2026. Os antigos fora do Growth Ops aparecem no resumo, sem cadastro automático. Não altera nem apaga registros existentes.
- Workflow de sync passa a rodar de hora em hora, com testes da descoberta antes de executar; o Health Check das LPs novas é disparado em seguida.
- Requer o segredo `GROWTH_OPS_DISCOVERY_TOKEN` (token só leitura). Sem ele, a descoberta fica desligada. Passo a passo em `docs/automacao-sincronizacao-lovable.md`, seção 4.

## 2026-11-30 — Health Check: conformidade de rastreamento

- Novo bloco de conformidade (Meta Pixel), com regras em `docs/tracking/padrao-rastreamento-lps.md`:
  - Pixel presente, igual ao cadastro e não compartilhado.
  - Um `Lead` padrão por envio, com `eventID`.
  - URL do obrigado nos eventos.
  - Obrigado sem `Lead` em acesso direto.
  - Pixel só após consentimento.
- Motivo: a auditoria de 30/11 encontrou Lead duplicado, Lead em qualquer visita ao obrigado, eventos com a URL da home e Pixel compartilhado entre 9 LPs. Todas essas LPs estavam como "OK".
- O robô passa a aceitar o banner de cookies antes do envio simulado. LPs com opt-in deixam de parecer "sem pixel".
- Os eventos são registrados com contagem (antes eram deduplicados, o que escondia Lead duplicado).
- Política editável em `data/tracking-policy.json`: severidades, `lpsMidiaPaga` (sem Pixel/Lead = Crítico), `pixelsEsperados`, `compartilhamentoAprovado`.
- Cadastro (Issue) e sync da Lovable disparam o Health Check só das LPs afetadas (`scripts/changed-lp-ids.cjs`).
- Workflow: testes das regras antes de rodar, opção `publicar = não` para validar sem mexer no painel nem nas issues, resultado salvo como artefato.
- Painel: a coluna de tracking mostra "Padrão: conforme" ou "N falha(s)", com detalhes ao passar o mouse.

## 2026-11-25 — Health Check v2 (saúde + conversão)

- Corrigido: o Health Check falhava todo dia desde 12/11 (`ubuntu-latest` → 26.04, sem suporte no Playwright 1.55). Runner fixado em `ubuntu-24.04`.
- Envio simulado do formulário com interceptação: detecta formulário mock, destino do lead e webhook n8n inativo, sem gerar lead.
- Detecção de página em branco, erros de JS, LCP, pixels e evento de Lead no envio.
- Conversão real lida automaticamente do n8n (workflow descoberto pelo webhook da LP, execuções com erro = leads perdidos), além de Sheets/Supabase/Bitrix/JSON, com alarme estatístico de "conversão parada" sensível ao horário.
- Execução a cada 4 h, histórico (`data/health-history.json`), issues automáticas de alerta e de monitor quebrado, resumo opcional por IA.
- Integridade: validação antes de gravar, escrita atômica, falha confirmada em 2 checagens, trava de rede, rodada parcial sem perda, workflow restrito aos arquivos do Health Check.
- Painel refeito: veredito por LP, frescor dos dados, filtros, conversão com tendência; removida a animação que simulava uma validação.

## 2026-08-18 — v4 definitiva

- Removido uso de dados de demonstração como fonte inicial.
- Removido Bitrix da base padrão para evitar reaparecimento após refresh.
- Fonte oficial passa a ser exclusivamente `data/registros.json`.
- Arquivar passa a ser ação persistente via Issue + GitHub Actions.
- Excluir passa a ser ação oficial suportada pela automação.
- Painel deixa claro que a confirmação no GitHub é necessária para salvar no repositório.
- Workflow único `Processar Growth Ops` processa Issues com bloco `GROWTH_OPS_JSON`.
- Regeneração automática de inventário, pendências, documentação e CSVs.
- Inclusão de auditoria em `data/auditoria.json`.
