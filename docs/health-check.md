# Health Check das Landing Pages (v2)

Responde três perguntas por LP, a cada 4 horas (07h–23h de Brasília):

| Pergunta | Como é verificado |
|---|---|
| **A página está no ar?** | HTTP, página renderizada de fato (SPA em branco ou 404 conta como falha), erros de JavaScript, recursos quebrados, LCP/tempo de carga |
| **O formulário entrega o lead?** | Um navegador preenche e envia o formulário (inclusive quiz/modal em várias etapas). A requisição é **interceptada e respondida localmente**: nenhum lead chega à produção. O painel mostra para onde o lead iria (n8n, Supabase, Bitrix24, HubSpot, Apps Script, WhatsApp…). Se nada sai da página, o formulário é *mock* e está perdendo leads. Webhooks n8n e Edge Functions recebem uma sonda sem dados para saber se estão ativos |
| **Está convertendo ultimamente?** | Lê os leads reais da fonte (Google Sheets, Supabase, Bitrix24 ou endpoint JSON) e compara com o próprio histórico da LP |

Pixels (Meta, GA4, Google Ads, TikTok) também são interceptados: o painel mostra quais eventos disparariam (ex.: `Meta Pixel: Lead` no envio) sem enviá-los, para não sujar a otimização das campanhas.

### Conformidade de rastreamento (desde 30/11/2026)

Uma quarta pergunta: **o rastreamento segue o padrão?** As regras estão em [`docs/tracking/padrao-rastreamento-lps.md`](tracking/padrao-rastreamento-lps.md) (v1.3, desde 29/12/2026):

| Verificação | Como é feita | Quando fica "não verificável" |
|---|---|---|
| Meta Pixel instalado | Requisições do Pixel e `window.fbq` | Nenhum Pixel na página e o envio simulado não chegou à confirmação |
| Pixel igual ao cadastro e exclusivo | Compara com `extra.pixelId` e com as outras LPs | - |
| Pixel inicializado uma vez | Observa as chamadas `fbq('init')` por carregamento (o init com em/ph/fn não conta) | Chamadas não observáveis |
| autoConfig desligado | `fbq('set','autoConfig',false)` antes do init | Chamadas não observáveis |
| PageView na chegada | PageView antes de qualquer clique | - |
| Aviso informativo de cookies | Texto na chegada; falha se faltar ou se tiver Aceitar, Rejeitar ou Configurações de cookies | Leitura não concluída |
| Aviso de uso dos dados | "dados podem ser usados" acima do botão de envio | O robô não chegou ao envio |
| Lead padrão, único e com `eventID` | Eventos do envio simulado | A LP não chegou à confirmação com a resposta simulada |
| Lead após confirmação | A resposta simulada demora 1,5 s; Lead antes dela é falha | Nenhum Lead observado |
| Advanced matching antes do Lead | init com em, ph e fn antes do Lead (só presença e formato) | Nenhum Lead observado |
| Evento na URL do obrigado | URL dos eventos do envio | Alerta em Core Setup |
| Obrigado sem Lead em acesso direto | Abre o obrigado num navegador limpo | Obrigado não alcançado nem cadastrado |
| Envio ao hub no contrato v2 | Código da LP no GitHub (`discover-lead-sources.mjs`): `versao: "2"` e os 7 campos. Envio direto do navegador é falha | Código não lido ou envio não localizado |
| IP do visitante | Descarte de IP da Cloudflare no código. Vazio é aceito | Código sem o filtro ou não lido |
| Sem dado financeiro no Pixel | Nomes de parâmetros e eventos, e valores em R$ | Envio simulado não concluído |

"Não verificável" não conta como "Não conforme": pede conferência manual. O contrato v2 e o IP são lidos do código, porque o envio sai do servidor da LP; a versão publicada pode ser anterior à do GitHub.

O robô fecha o aviso de cookies antes do envio simulado, para que ele não cubra o formulário, e abre a página de obrigado num navegador limpo, sem enviar nada. O resultado guarda só nomes de campos, formatos e sim/não, nunca dados do lead.

Severidades, LPs com mídia paga e compartilhamentos aprovados ficam em `data/tracking-policy.json`. Quando uma LP é cadastrada ou alterada (Issue do Growth Ops ou sync da Lovable), o Health Check roda imediatamente só para ela.

## Veredito

- **Crítico** — fora do ar, em branco, formulário que não envia, destino do lead inativo, ou **conversão parada**.
- **Atenção** — lentidão, erros de JS, sem pixel ou sem evento de Lead, teste de envio inconclusivo, queda de conversão (> 50% vs semana anterior) ou sem leads recentes.
- **OK** — tudo acima saudável.

**Conversão parada** não é um limite fixo de horas. O script calcula quantos leads a LP costuma receber *na mesma janela de horário* nos 28 dias anteriores. Assim a madrugada e o fim de semana são respeitados. Se o esperado era 4 ou mais leads e a chance de zero ter sido acaso é menor que 1% (Poisson), a LP vira crítica. Uma LP de 50 leads/dia alarma em poucas horas; uma de 2/dia, só depois de alguns dias.

## Alertas

- LP crítica → abre (ou atualiza) a issue **🚨 Health Check: landing pages críticas** e comenta quando surge uma nova; fecha sozinha quando tudo normaliza.
- O próprio monitor falhou → issue **⚠️ Health Check das LPs não está rodando**. O painel também mostra "Monitor parado" quando os dados têm mais de 10 h.

## Conversão real (automática)

O health check descobre sozinho de onde ler os leads de cada LP, nesta ordem:

1. **n8n (principal):** o envio simulado captura o webhook que a LP usa (`/webhook/...`). O script acha o workflow do n8n dono desse webhook e conta as execuções dos últimos 28 dias. Sucesso conta como lead processado; erro conta como lead possivelmente perdido. Um workflow desativado vira crítico na hora. LPs novas entram sozinhas, sem cadastro.
   - **Configuração única:** no n8n, crie uma chave em *Settings → n8n API → Create an API key*. Salve no repositório em *Settings → Secrets and variables → Actions* com o nome `N8N_API_KEY`. Se o n8n não estiver em `https://n8n.investsmart.com.br`, crie a variável `N8N_API_URL`.
2. **Planilha Google documentada no cadastro:** usada quando a LP não passa pelo n8n. Precisa do segredo `GOOGLE_SERVICE_ACCOUNT_JSON` e da planilha compartilhada com a conta de serviço.
3. **Outras fontes** (Supabase, Bitrix24, endpoint JSON): entrada em `data/conversion-sources.json`. Tokens vão no segredo `LEAD_SOURCE_SECRETS`, nunca no arquivo, porque o repositório é público.

Sem nenhuma credencial, a coluna "Conversão real" mostra *Não monitorada*. Os testes de página, envio do formulário, webhook ativo e pixels continuam funcionando sem nenhuma configuração.

## Integridade dos dados

Toda atualização segue estas regras:

- **Escopo fechado:** o Health Check só escreve `data/health-check.json` e `data/health-history.json`. O workflow falha se qualquer outro arquivo, como o cadastro, tiver sido alterado.
- **Validação antes de gravar:** ids únicos, todas as LPs do inventário presentes, veredito coerente com a severidade, score entre 0 e 100, contagens de leads inteiras e não negativas, totais que somam. Se algo falhar, nada é gravado e o dado anterior fica intacto.
- **Escrita atômica:** o arquivo é gravado num temporário, relido, validado e só então substitui o original. Nunca fica um JSON pela metade.
- **Falha confirmada:** página fora do ar, em branco ou formulário que não envia só vira "Crítico" se a falha se repetir numa segunda checagem 15 s depois. Instabilidade momentânea fica registrada, mas não gera alarme.
- **Trava de rede:** se mais da metade das LPs ficar inacessível ao mesmo tempo, o problema é do runner. A execução é abortada sem gravar e abre a issue de monitor quebrado.
- **Rodada parcial** (`only` no disparo manual): atualiza só as LPs pedidas e preserva o resultado das demais.
- **Inventário como fonte de verdade:** LPs removidas do cadastro saem do resultado e do histórico. O cadastro nunca é alterado pelo Health Check.
- **Sem sobrescrever trabalho alheio:** se outro workflow commitou ao mesmo tempo, o resultado é rebaseado. Um conflito nunca é resolvido automaticamente: a publicação falha e o dado anterior é mantido.
- **Sem dados sensíveis:** o envio simulado usa dados fictícios e é interceptado. O resultado guarda só a URL do endpoint, nunca dados de lead. Tokens ficam apenas nos segredos do GitHub.

## Resumo por IA (opcional)

Com o segredo `ANTHROPIC_API_KEY`, cada execução gera um resumo executivo priorizando perda de leads. Sem a chave, o painel usa um resumo por regras.

## Rodar localmente

```bash
npm install --no-save playwright@1.55.0 && npx playwright install chromium
HEALTHCHECK_ONLY=lp-planeja-brasil-organico node scripts/health-check-lps.cjs
```

## Dias sem conversão automático (fonte de leads lida do código)

Desde 01/12/2026, a rodada de sincronização (`sync-lovable-growth-ops.yml`) roda `scripts/discover-lead-sources.mjs`:

1. lista os repositórios da conta no GitHub (token somente leitura `GROWTH_OPS_DISCOVERY_TOKEN`);
2. liga cada repositório à LP pelo ID do projeto Lovable (cadastro/manifesto, README ou `.lovable`); se o repositório não tiver ID, usa o **endereço publicado**: o nome do repositório igual ao subdomínio da LP (`is-day-atibaia-vinhedo` ↔ `is-day-atibaia-vinhedo.lovable.app`). Primeiro o nome exato; a forma sem hífens só vale quando uma única LP tem aquela forma. Essa ligação só define de onde ler leads: não cria, funde nem altera cadastros (a reconciliação de projetos continua estritamente por `lovableProjectId`). Fica marcada como `matchedBy: "url-publicada"` e listada no resumo da execução;
3. lê apenas os arquivos de envio/servidor e identifica onde o lead cai: **planilha Google** (ID e aba, ex.: `SPREADSHEET_ID` + `SHEET_RANGE`/`SHEET_NAME` da função de envio) ou **webhook n8n**;
4. grava `data/lead-sources.auto.json` (sem tokens e sem dados de leads). Repositório sem push novo não é relido.

O Health Check usa essa fonte quando a LP não tem fonte em `data/conversion-sources.json` (que continua tendo prioridade) nem no cadastro, e calcula último lead, dias sem conversão, queda e "conversão parada". O painel mostra, para cada LP ainda não monitorada, o que falta.

### Ativação da leitura das planilhas (uma vez)

Sem custo: usa uma conta de serviço do Google Cloud apenas para **ler** planilhas. Alternativas avaliadas: o conector de planilhas da Lovable não é acessível pelo GitHub Actions, e o n8n exigiria uma chave de API com autorização do time institucional.

1. Google Cloud Console → criar (ou escolher) um projeto → ativar a **Google Sheets API**.
2. IAM → Contas de serviço → criar conta (ex.: `growth-ops-leitura`), sem papéis no projeto → Chaves → Adicionar chave → JSON.
3. No GitHub, repositório `best3-mkt/growth-ops-investsmart` → Settings → Secrets and variables → Actions → New repository secret: nome `GOOGLE_SERVICE_ACCOUNT_JSON`, valor = conteúdo do JSON. Não salvar o JSON em nenhum outro lugar.
4. Compartilhar cada planilha de leads como **Leitor** com o e-mail da conta de serviço (`...@...iam.gserviceaccount.com`). A lista de planilhas a compartilhar aparece no resumo da execução "Sync Lovable Growth Ops".

LPs que gravam só em banco (Supabase), CRM (Bitrix, HubSpot) ou e-mail continuam como "não demonstráveis" até terem a fonte configurada em `data/conversion-sources.json` (ver exemplos no próprio arquivo).
