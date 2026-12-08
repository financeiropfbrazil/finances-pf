# Blocos técnicos Supabase/Postgres para automações de FP&A (limites, padrões, armadilhas)

Escopo: app de orçamento em Supabase (Postgres + RLS, escrita só por RPC `SECURITY DEFINER` com gate de papel, pg_cron, Edge Functions em Deno), segundo projeto Supabase ("Financial Hub") espelhando o ERP, balancete mensal como terceira fonte; 10–50 usuários BR + AT; dono não-desenvolvedor. Pesquisa feita em 08/12/2026, priorizando a documentação oficial atual da Supabase. Quando a doc não cobre um ponto, isso aparece em "Gaps"; o que vem de conhecimento geral (não verificado nesta sessão) está marcado em "Inferences".

## 1. Jobs agendados: pg_cron, Supabase Cron, pg_net, Queues (pgmq), Edge Functions agendadas, tarefas em segundo plano

### Takeaway
Para jobs que são só SQL (recalcular agregados, checagens de qualidade, limpezas), o caminho mais simples e observável é o pg_cron rodando função SQL direto (sem rede). Edge Function agendada (pg_cron + pg_net + Vault) só quando precisa de rede (e-mail, API externa, LLM). Os limites que importam: até 8 jobs simultâneos (o recomendado; o teto técnico é 32), cada job com no máximo 10 min; Edge Function com 256 MB de memória, 2 s de CPU e 150 s/400 s de relógio (Free/Pro); pg_net sem retry e com timeout padrão de 2 s; horários em UTC/GMT.

### Cited Findings
**Supabase Cron / pg_cron**
- O Supabase Cron é um módulo construído sobre o `pg_cron` (cria o schema `cron`). Os jobs podem ser criados por SQL ou no Dashboard (Integrations → Cron) e rodar "anywhere from every second to once a year" (portanto aceita agendamento por segundo). — [Supabase Cron](https://supabase.com/docs/guides/cron)
- Recomendação oficial de desempenho: "no more than 8 Jobs run concurrently" e "Each Job should run no more than 10 minutes". — [Supabase Cron](https://supabase.com/docs/guides/cron)
- Um job pode rodar um trecho de SQL ou uma função do banco ("zero network latency") ou fazer uma requisição HTTP, por exemplo para chamar uma Edge Function. — [Supabase Cron](https://supabase.com/docs/guides/cron)
- Os jobs ficam em `cron.job`; cada execução e seu status vão para `cron.job_run_details`, que dá para ver no Dashboard ou consultar por SQL. — [Supabase Cron](https://supabase.com/docs/guides/cron)
- "pg_cron supports up to 32 concurrent jobs, each using a database connection". Convém espaçar os jobs, porque cada execução simultânea segura uma conexão. — [pg_cron debugging guide](https://supabase.com/docs/guides/troubleshooting/pgcron-debugging-guide-n1KTaz)
- Para saber se o agendador está vivo: `pg_stat_activity` com `application_name ILIKE 'pg_cron scheduler'`. Se não voltar nenhuma linha, o worker morreu, e a correção é um "fast reboot" em General Settings. — [pg_cron debugging guide](https://supabase.com/docs/guides/troubleshooting/pgcron-debugging-guide-n1KTaz)
- Para ver falhas: consultar `cron.job_run_details` com status diferente de `succeeded`/`running`. Para detalhes, filtrar os logs do Postgres por ERROR/FATAL/PANIC com o application name do pg_cron. Dá para usar `raise log` dentro da função do job para deixar mensagens próprias. — [pg_cron debugging guide](https://supabase.com/docs/guides/troubleshooting/pgcron-debugging-guide-n1KTaz)
- Causas comuns de falha: timeout em job longo (a sugestão é envolver em função com timeout próprio), excesso de jobs simultâneos, banco sob pressão (CPU/memória/IO/conexões) e extensão desatualizada (versão atual 1.6.4; Postgres abaixo de 15.6.1.122 deve ser atualizado para ter o pg_cron 1.6.4+ com "auto-revive"). — [pg_cron debugging guide](https://supabase.com/docs/guides/troubleshooting/pgcron-debugging-guide-n1KTaz)
- O `cron.job_run_details` cresce sem limite, porque ninguém apaga os registros automaticamente. Limpeza recomendada: `cron.schedule('cleanup-cron-history', '0 2 * * *', $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$$)` ("2:00 AM UTC daily"). Alternativa para quem precisa do histórico: arquivar numa tabela própria (chave `runid`, índices em `jobid` e `end_time`), copiando as linhas com mais de 30 dias às 03:00 e apagando-as da origem. Num upgrade de Postgres essa tabela é duplicada, então tabela grande aumenta tempo e disco do upgrade. — [Supabase KB: cron troubleshooting](https://supabase.com/kb/troubleshooting/supabase_troubleshooting_cron)
- Fuso: o pg_cron usa GMT por padrão (configurável por `cron.timezone` no postgresql.conf), e os exemplos da Supabase escrevem os horários em GMT/UTC. Não achei confirmação de que a Supabase deixe o cliente mudar `cron.timezone`. — [pg_cron (Supabase docs)](https://supabase.com/docs/guides/database/extensions/pgcron); [AWS RDS pg_cron](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL_pg_cron.html); [pgEdge: extension settings](https://docs.pgedge.com/pg-cron/development/extension-settings/)

**pg_net (HTTP a partir do SQL)**
- É assíncrono: a requisição entra numa fila e um background worker a envia. "HTTP requests are not started until the transaction is committed." Cada chamada devolve um id (bigint). A API está em beta ("function signatures may change"). — [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)
- Funções: `net.http_get`, `net.http_post` (corpo JSON) e `net.http_delete`, todas com `timeout_milliseconds` padrão de **2000 ms**. Só aceita POST com JSON; PATCH e PUT não existem. — [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)
- As respostas ficam em `net._http_response` por **6 horas** (padrão, ajustável por `pg_net.ttl` + `net.worker_restart()`, a partir da v0.12.0+). A fila e as respostas são tabelas *unlogged*, então se perdem em crash. Foi pensado para até **200 req/s**. A doc não descreve retry: a falha tem de ser detectada por `status_code >= 400` ou `error_msg` não nulo. Recriar a extensão apaga a fila. — [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)
- O schema `net` concede USAGE a PUBLIC (a doc ressalva que ele não sai pela Data API e que `anon`/`authenticated` são NOLOGIN). — [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)

**Edge Function agendada (padrão oficial)**
- Padrão: guardar a URL do projeto e a chave no Vault (`vault.create_secret('<url>','project_url')`, `vault.create_secret('<secret-key>','secret_key')`) e agendar um `cron.schedule(...)` que roda `net.http_post(url := (select decrypted_secret from vault.decrypted_secrets where name='project_url') || '/functions/v1/<fn>', headers := jsonb_build_object('Content-type','application/json','apikey',(select decrypted_secret ... 'secret_key')), body := ...)`. — [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)
- Use a **secret key** no header `apikey`, nunca a publishable (que é pública). Na função: `verify_jwt` desligado e `auth: 'secret'`. — [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)
- Aviso oficial: "Any database role that can log in can read the secret key while the request is pending", porque o pg_net grava a chave já decifrada em `net.http_request_queue` até enviar. — [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions)

**Limites de Edge Functions (doc atual)**
- Memória: 256 MB. Relógio: **Free 150 s; Pro e acima 400 s**. CPU: **2 s por worker** (sem contar I/O assíncrono). Request idle timeout: 150 s; sem resposta nesse prazo, a chamada volta 504. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits)
- Tamanho da função: 20 MB empacotada pela CLI, 5 MB empacotada no servidor. Funções por projeto: Free 100, Pro 1.000, Team 2.000. Linha de log: até 10.000 caracteres; taxa de log: 100 eventos por 10 s. Chamadas recursivas: 30 por trace em 60 s. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits)
- Secrets: 100 por projeto, até 48 KiB cada, e o prefixo `SUPABASE_` é reservado. **Saída para as portas 25 e 587 bloqueada**, ou seja, não dá para enviar e-mail por SMTP de dentro da Edge; tem de ser API HTTP. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits)

**Tarefas em segundo plano (`EdgeRuntime.waitUntil`)**
- `EdgeRuntime.waitUntil(promise)` mantém a instância viva até a promise terminar, e a resposta volta na hora (não se dá `await` nela). Não existe limite próprio: vale o mesmo relógio/CPU/memória do worker, que é desligado quando bate num deles. O evento `beforeunload` (com `ev.detail?.reason`) avisa o desligamento. Recomenda-se `try/catch` e um listener de `unhandledrejection`. Localmente, a CLI encerra a instância a cada request, a não ser com `policy = "per_worker"`. — [Background tasks](https://supabase.com/docs/guides/functions/background-tasks); [limits](https://supabase.com/docs/guides/functions/limits)

**Supabase Queues (pgmq)**
- "Postgres-native durable Message Queue system with guaranteed delivery built on the pgmq database extension". Cada mensagem chega a um consumidor uma vez dentro de uma janela de visibilidade configurável, e as mensagens podem ser arquivadas (análise/auditoria). O acesso é controlado por permissões da API e por RLS. — [Supabase Queues](https://supabase.com/docs/guides/queues)
- Wrappers no schema `pgmq_public` (expostos à Data API se você quiser): `send(queue_name, message jsonb, sleep_seconds)`, `send_batch`, `read(queue_name, sleep_seconds /*visibility timeout*/, n)`, `pop`, `archive`, `delete`. Esse schema não expõe criação nem remoção de filas. — [Queues API](https://supabase.com/docs/guides/queues/api)
- Existe um lint de segurança específico, **0019 `insecure_queue_exposed_in_api` (ERROR)**: fila exposta pela API sem proteção. — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)

### Inferences
- Para o orçamento, um desenho de baixo risco é: (a) jobs "só SQL" chamando uma função `private.job_<nome>()` que grava o resultado numa tabela de execução própria (`job_runs`: início, fim, status, linhas, erro), em vez de depender só do `cron.job_run_details`, que precisa de limpeza e não é uma tabela "sua"; (b) jobs com rede chamam uma Edge Function e a própria função registra o resultado, já que o pg_net não tem retry e guarda a resposta só por 6 h.
- Idempotência (prática geral, não é afirmação da doc Supabase): todo job deve poder rodar duas vezes sem efeito duplicado. Por exemplo, `INSERT ... ON CONFLICT` por (período, chave), uma tabela de "execuções processadas" com UNIQUE (job, competência) e `pg_try_advisory_lock` para não sobrepor execuções. Isso pesa mais porque o pg_cron pode atrasar ou repetir após reboot e o pg_net perde a fila em crash.
- Horários: como o cron roda em UTC/GMT, um job "às 07h de Brasília" é `0 10 * * *`. O Brasil está sem horário de verão desde 2019 (conhecimento geral), mas a Áustria tem CET/CEST: um job "às 08h de Viena" muda de 07:00 para 06:00 UTC duas vezes por ano. Para jobs pensando em Viena, ou o horário é escolhido para não importar, ou se agenda de hora em hora e a função decide se é hora de rodar.
- O pipeline do projeto Financial Hub já segue esse padrão (cron chamando Edge, kill-switch em `sync_settings`, `sync_runs`) — ver `/home/user/finances-pf/CLAUDE.md`. Reaproveitar o padrão no orçamento reduz a curva para o dono.
- pgmq só compensa se houver fan-out real (por exemplo, centenas de e-mails ou chamadas a LLM com retry). Com 10–50 usuários, uma tabela `outbox` com status (pendente/enviado/erro, tentativas) é mais legível para um não-desenvolvedor e faz o mesmo papel.

### Gaps
- A doc atual não traz limite de tamanho de payload de request/response de Edge Function ("The page doesn't specify").
- Não achei na doc oficial se o `cron.timezone` pode ser alterado pelo cliente no Supabase hospedado.
- Não achei números oficiais de tempo de graça após o `beforeunload`.
- A página de Queues não traz limites nem preço.

## 2. Notificações por eventos, Realtime × e-mail, envio de e-mail transacional e entregabilidade

### Takeaway
Gatilho → Database Webhook (trigger + pg_net) → Edge Function → API HTTP de e-mail (Resend/Postmark/SES) é o padrão oficial. O SMTP do Auth não é canal de produção para e-mail de negócio (2 msg/h no padrão e só para membros do time) e SMTP direto de dentro da Edge está bloqueado (portas 25/587). Para digest, o melhor é cron diário/semanal lendo uma tabela de eventos, não um e-mail por trigger.

### Cited Findings
- Database Webhooks são um "convenience wrapper" sobre triggers que usam o pg_net (`supabase_functions.http_request`). Eventos INSERT/UPDATE/DELETE, todos AFTER. Payload `{type, table, schema, record, old_record}`. Assíncronos, então não bloqueiam a transação. Só HTTP (POST/GET JSON). O histórico das chamadas fica no schema `net`. — [Database Webhooks](https://supabase.com/docs/guides/database/webhooks)
- Webhook criado pelo Dashboard grava a secret key na definição do trigger, e ela aparece em dumps. A recomendação é guardar URL e chave no Vault e lê-las num trigger `security definer`. — [Database Webhooks](https://supabase.com/docs/guides/database/webhooks)
- Envio por Resend a partir de uma Edge: `fetch('https://api.resend.com/emails', {POST, Bearer RESEND_API_KEY, {from,to,subject,html}})`. O `RESEND_API_KEY` vai em Edge Function Secrets e o domínio tem de estar verificado no Resend. — [Send emails (Resend)](https://supabase.com/docs/guides/functions/examples/send-emails)
- SMTP padrão do Auth: só entrega para endereços do time do projeto ("Email address not authorized" para os demais), "2 messages per hour", "not meant for production use", sem SLA. Com SMTP próprio, o limite inicial é de 30 msg/h, ajustável na página de Rate Limits. — [Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- Provedores citados: Resend, AWS SES, Postmark, Twilio SendGrid, ZeptoMail, Brevo. SPF, DKIM e DMARC "will significantly increase the deliverability". A doc recomenda domínios e remetentes separados para auth e para marketing e um provedor reserva. — [Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
- Portas 25 e 587 de saída bloqueadas nas Edge Functions. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits)
- Realtime, por sua vez, transmite as mudanças do Postgres para clientes conectados (não mantém cópia). — [Replication](https://supabase.com/docs/guides/database/replication)

### Inferences
- Realtime só serve para quem está com o app aberto (badge "nova pendência"). Aprovações de orçamento, alertas de desvio e fechamento pedem e-mail (ou e-mail + notificação dentro do app), porque o usuário de Viena não está com a tela aberta.
- Padrão recomendado para notificação de negócio: o trigger (ou a RPC de escrita) grava em `notificacoes_outbox (id, tipo, destinatario, idioma, payload, status, tentativas, enviado_em, erro)`. Um cron a cada 5–15 min chama uma Edge que lê o pendente, envia por API e marca enviado/erro. Ganhos: retry natural, auditoria do que saiu, digest fácil (agrupar por destinatário/dia) e nenhuma chave em definição de trigger.
- i18n: guardar o idioma preferido no perfil (o app já tem seletor PT/EN) e escolher o template na Edge. Valores em BRL/EUR formatados pelo locale (`Intl.NumberFormat('pt-BR' | 'de-AT' | 'en-GB')`). Datas no fuso do destinatário (America/Sao_Paulo × Europe/Vienna).
- Entregabilidade (conhecimento geral): usar um subdomínio de envio (ex.: `notify.<dominio>`) com SPF + DKIM do provedor e DMARC começando em `p=none` com relatórios. Como o domínio é corporativo, a mudança de DNS precisa do responsável pelo DNS da P&F.

### Gaps
- Não verifiquei nesta sessão os limites e preços atuais de Resend/Postmark/SES (planos gratuitos, req/s); confirmar no site do provedor antes de escolher.
- A doc de webhooks não documenta retry nem o significado do timeout `'1000'` do exemplo.

## 3. Acesso entre projetos Supabase (orçamento ↔ Financial Hub)

### Takeaway
As opções técnicas são postgres_fdw/dblink (consulta ao vivo), replicação lógica (cópia contínua), pull por Edge Function via REST/RPC e snapshot materializado. A Supabase documenta o postgres_fdw de forma genérica, mas **não** tem orientação oficial específica para ligar dois projetos Supabase. Para este caso (dono não-dev, Hub é produção crítica, dados mudam ~3×/dia), o de menor risco é **pull agendado por Edge Function chamando RPCs de leitura dedicadas no Hub**, gravando snapshots datados no projeto do orçamento.

### Cited Findings
- postgres_fdw no Supabase: habilitar a extensão, `create server`, `create user mapping` (usuário e senha do banco remoto), `import foreign schema` (todas ou algumas tabelas) e consultar como se fosse tabela local. Opções `fetch_size` e `batch_size`. A doc não menciona o uso entre projetos Supabase nem dá alertas sobre credenciais. — [postgres_fdw](https://supabase.com/docs/guides/database/extensions/postgres_fdw)
- Comunidade: há thread mostrando `dblink_connect` contra o host de outro projeto Supabase (precisou resetar a senha do banco remoto), e um tutorial no DEV Community liga dois projetos via postgres_fdw. São fontes não oficiais. A orientação geral (AWS/Alibaba) é postgres_fdw para integração contínua e dblink para consultas ad hoc. — [Answeroverflow: dblink](https://www.answeroverflow.com/m/1019469329491824651); [DEV/Supabase: FDW](https://dev.to/supabase/how-to-boost-supabase-reliability-a-guide-to-using-postgres-foreign-data-wrappers-43i7); [AWS prescriptive guidance](https://docs.aws.amazon.com/prescriptive-guidance/latest/aurora-postgresql-integration/remote-postgresql-databases.html)
- Replicação lógica: publicação (tabelas, colunas, filtros de linha) + slot de replicação + consumidor (outro Postgres pode usar subscription). O slot retém WAL até o consumidor confirmar: consumidor parado faz o disco crescer, e se o WAL sumir antes, o slot fica inutilizável e exige cópia inicial nova. Parâmetros (`max_replication_slots`, `max_slot_wal_keep_size`...) são configurados pela CLI. Read replicas existem para escala de leitura dentro do próprio projeto. Pipelines (CDC gerenciado, alpha pública) levam dados só para BigQuery/ClickHouse/DuckLake/Snowflake. — [Replication](https://supabase.com/docs/guides/database/replication)
- Restaurar backup exige derrubar subscriptions e slots de replicação antes e recriá-los depois (o slot do Realtime é a exceção). — [Backups](https://supabase.com/docs/guides/platform/backups)
- O Hub tem histórico de migrations divergente, Lovable/MCP escrevendo direto e 196 de 284 funções de `public` chamáveis por `anon` (medido em 08/08/2026). — [CLAUDE.md do projeto](/home/user/finances-pf/CLAUDE.md)

### Inferences
- **postgres_fdw/dblink:** a senha de um usuário do banco do Hub fica gravada no user mapping do orçamento. Se o mapping usar `postgres` (ou outro superusuário), qualquer comprometimento do orçamento vira acesso total ao Hub e passa por cima de RLS e gates. Se usar, deve ser um role dedicado, só leitura e só nas views necessárias. Também acopla a disponibilidade: consulta do orçamento falha ou fica lenta quando o Hub está ocupado.
- **Replicação lógica:** cria um slot no Hub, e se o orçamento parar de consumir, o disco do Hub (produção) cresce. DDL não é replicado (conhecimento geral de Postgres), o que conflita com o Hub, onde o schema muda com frequência. Risco desproporcional para 10–50 usuários.
- **Pull via Edge (recomendado):** no Hub, um schema/RPCs de leitura "contrato" (ex.: `api_orcamento.realizado_mensal(p_competencia)`) com gate próprio. No orçamento, uma Edge agendada chama com uma chave/JWT de serviço guardada em Edge Secrets e grava em `realizado_snapshot (competencia, conta, centro, valor_brl, valor_eur, origem, carregado_em, hash)`. Vantagens: contrato explícito (mudança no Hub não quebra em silêncio), histórico de cargas, reconciliação e nenhum segredo de banco cruzado. Desvantagem: latência de horas, que é aceitável para FP&A.
- Como os crons de sync do Hub estão desligados de propósito desde 06/10/2026 (CLAUDE.md), qualquer automação que dependa de "realizado do Hub" deve **checar a frescura** (`max(atualizado_em)`/`sync_runs`) e avisar "dados até DD/MM" em vez de reportar desvio com espelho parado (a mesma armadilha LIVRO × ESPELHO do CLAUDE.md).

### Gaps
- Não encontrei recomendação oficial da Supabase para "projeto A lendo projeto B" nem orientação sobre pooler × conexão direta / IPv4 para FDW entre projetos.

## 4. Log de auditoria no Postgres

### Takeaway
Para "quem mudou o quê no orçamento", o melhor é uma tabela de auditoria por trigger (ou gravação explícita dentro das RPCs `SECURITY DEFINER`), append-only. O supa_audit está **arquivado desde 16/02/2025**, e o pgAudit registra comandos SQL nos logs, que expiram em 7 dias no Pro: é complemento, não histórico de negócio.

### Cited Findings
- supa_audit: `select audit.enable_tracking('public.tabela'::regclass)` grava em `audit.record_version` (id, record_id uuid derivado da PK, old_record_id, op, ts, table_oid, table_schema, table_name, record jsonb, old_record jsonb). Reduz a vazão de escrita, e o README desaconselha usá-lo em tabelas com pico acima de ~3.000 ops/s. O repositório "was archived by the owner on Feb 16, 2025. It is now read-only." — [supabase/supa_audit](https://github.com/supabase/supa_audit)
- pgAudit no Supabase: categorias `read`, `write`, `function`, `role`, `ddl`, `misc`, `all`. Configuração por sessão, por role (`alter role ... set pgaudit.log`) ou por objeto (`pgaudit.role`). Os registros vão para os logs do Postgres (Dashboard → Logs, filtrar por `AUDIT`). Por padrão grava as queries, não as linhas. `pgaudit.log_rows` pode expor dados sensíveis, e `pgaudit.log_parameter` não é suportado. Aviso de volume: "if not configured mindfully, can log all database events, including background tasks". — [pgAudit](https://supabase.com/docs/guides/database/extensions/pgaudit)
- Retenção dos logs: Free 1 dia, Pro 7, Team 28, Enterprise 90. Log drains para exportação contínua. — [Logs](https://supabase.com/docs/guides/telemetry/logs)

### Inferences
- Desenho recomendado (prática geral de Postgres): `audit_log (id bigserial, ocorrido_em timestamptz default now(), usuario_id uuid, papel text, acao text, tabela text, chave text, antes jsonb, depois jsonb, motivo text, origem text /*tela|job|conector*/)`, gravada por trigger AFTER genérico ou dentro das RPCs. Com escrita só por RPC, gravar dentro delas dá contexto de negócio (motivo, "publicou versão X"), e o trigger pega escritas fora das RPCs (SQL editor, MCP).
- Imutabilidade: `revoke update, delete, truncate on audit_log from public, anon, authenticated, service_role`, mais um trigger BEFORE UPDATE/DELETE que dá `raise exception`. Nem o dono via app consegue apagar. O `postgres` ainda consegue (superusuário/owner), por isso:
- Cadeia de hash (opcional): `hash = sha256(hash_anterior || row_to_json(nova))` calculado no trigger (pgcrypto/`digest`) torna adulteração detectável. Para 10–50 usuários costuma bastar append-only + backup. A cadeia ajuda se houver exigência de auditor (SOX-like) e exige serializar as inserções (lock), o que custa pouco nesse volume.
- Retenção: com o volume de um orçamento (milhares de linhas/ano), manter tudo é viável. Se crescer, particionar por ano ou mover para `audit_log_arquivo`.

### Gaps
- Não verifiquei se o supa_audit ainda aparece como extensão instalável no catálogo atual da Supabase.

## 5. Validação de dados e relatórios de qualidade

### Takeaway
Use constraints declarativas para o que nunca pode acontecer (CHECK, NOT NULL, FK, UNIQUE, pg_jsonschema em jsonb) e "testes" estilo dbt como views que devolvem as linhas problemáticas, rodadas por cron, com resultado gravado e alerta quando a contagem é > 0. É o padrão mais legível para um dono não-dev.

### Cited Findings
- pg_jsonschema: `jsonb_matches_schema(schema json, instance jsonb)` / `json_matches_schema`, tipicamente dentro de um CHECK constraint (o exemplo valida `metadata.tags` como array de strings ≤16 chars; insert inválido falha com check violation). Instalar em `extensions`. — [pg_jsonschema](https://supabase.com/docs/guides/database/extensions/pg_jsonschema)
- Lint 0014 `extension_in_public` (WARN): extensão instalada em `public`. — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)

### Inferences
- Fatos gerais de Postgres (não verificados nesta sessão; ref. [CREATE TABLE](https://www.postgresql.org/docs/current/sql-createtable.html), [CREATE TRIGGER](https://www.postgresql.org/docs/current/sql-createtrigger.html)): `ALTER TABLE ... ADD CONSTRAINT ... NOT VALID` seguido de `VALIDATE CONSTRAINT` adiciona regra nova sem travar nem reprovar o legado de uma vez. `DEFERRABLE INITIALLY DEFERRED` (UNIQUE/FK) e `CREATE CONSTRAINT TRIGGER ... DEFERRABLE` validam no COMMIT, útil para "a soma das linhas do rateio = 100%" numa RPC que grava várias linhas. CHECK não pode consultar outras tabelas (para isso, trigger).
- Padrão "testes como views": `dq.t_<regra>` devolve as linhas que violam (ex.: lançamento sem centro de custo; orçamento EUR com câmbio 0 — o padrão F3 do CLAUDE.md; conta do realizado sem mapeamento no plano orçamentário; balancete que não fecha débito = crédito; realizado do Hub com idade > N dias). Uma função `dq.rodar_testes()` percorre as views, grava `dq_resultado (rodada, teste, severidade, qtd, amostra jsonb)` e um cron diário dispara e-mail quando aparece falha nova de severidade "erro". Uma tela "Qualidade dos dados" lê `dq_resultado`.
- Severidade em dois níveis, `erro` (bloqueia publicar versão do orçamento, checado dentro da RPC de publicar) e `aviso` (só aparece no relatório), evita o bloqueio excessivo que faz o usuário burlar a regra.

### Gaps
- Não busquei documentação de ferramentas dbt/Great Expectations para Postgres. O padrão acima é prática geral, sem fonte específica nesta sessão.

## 6. Materialized views, refresh agendado e agregação incremental (~1M linhas)

### Takeaway
Na escala de ~1M linhas, uma view comum com índices certos ou uma tabela-resumo atualizada por job resolve. Materialized view com `REFRESH ... CONCURRENTLY` por cron é a opção simples quando a leitura é pesada. Atenção: matview exposta na API é lint de segurança, porque não tem RLS.

### Cited Findings
- `REFRESH MATERIALIZED VIEW CONCURRENTLY` exige ao menos um índice UNIQUE só de colunas (sem expressão nem WHERE), a matview já populada, e não combina com `WITH NO DATA`. Não bloqueia SELECTs. Só um refresh por matview de cada vez. É mais rápido quando poucas linhas mudam; o refresh comum é mais barato para mudanças grandes, mas bloqueia leitores. Requer o privilégio `MAINTAIN`. — [PostgreSQL: REFRESH MATERIALIZED VIEW](https://www.postgresql.org/docs/current/sql-refreshmaterializedview.html)
- Lints 0016/0017: "Materialized or foreign tables exposed in the API" (WARN). — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)
- Lint 0001 `unindexed_foreign_keys` e outros lints de desempenho (índice não usado, duplicado, bloat). — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)

### Inferences
- Matviews não suportam RLS (conhecimento geral de Postgres), então ficam fora dos schemas expostos (ex.: `private`) e são lidas por RPC `SECURITY DEFINER` que aplica o gate de papel. O mesmo vale para foreign tables do FDW.
- Agregação incremental: para "realizado mensal por conta × centro", um `INSERT ... ON CONFLICT (competencia, conta, centro) DO UPDATE` recalculando só as competências tocadas desde a última carga (marca d'água `carregado_em`) é mais barato e auditável que refresh total. Meses fechados viram imutáveis (flag `fechado`), o que bate com o processo de fechamento.
- Agendar refresh e carga fora dos horários de uso de BR e AT. As janelas de cron do Hub (07h30/12h30/16h30 BRT) aparecem no CLAUDE.md; a carga do orçamento deveria rodar **depois** delas.

### Gaps
- Sem benchmark específico de Supabase para 1M linhas; o tamanho do compute do projeto vai dominar.

## 7. Chamar LLMs a partir de Edge Functions (segredos, limites, custo, logs) e Supabase AI/pgvector

### Takeaway
A chave do LLM vai em Edge Function Secrets (nunca no frontend nem em tabela) e a chamada sai de uma Edge com gate de papel. O controle de custo/abuso é feito no próprio banco (tabela de uso + limite por usuário/dia + kill-switch). O limite de 150 s/400 s de relógio e 150 s de idle pede respostas curtas ou streaming. A IA embutida (`gte-small`) é só embedding e só em inglês, de pouca utilidade para PT/DE.

### Cited Findings
- Secrets de Edge: 100 por projeto, até 48 KiB, definidos por `supabase secrets set` / Dashboard. Localmente ficam em `supabase/functions/.env`. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits); [AI models](https://supabase.com/docs/guides/functions/ai-models)
- `Supabase.ai.Session('gte-small')` gera embeddings "only with English text", com truncamento em 512 tokens. LLMs maiores exigem servidor Ollama/Llamafile próprio (`AI_INFERENCE_API_HOST`), e o acesso hospedado está em "early rollout". Há streaming via `stream: true` → `text/event-stream`. Sem dados de preço ou rate limit. — [AI models](https://supabase.com/docs/guides/functions/ai-models)
- Wall clock de 150 s (Free) / 400 s (Pro+), CPU de 2 s (sem contar I/O; espera de rede não conta), idle de 150 s → 504. Chamadas recursivas limitadas a 30 por trace em 60 s. — [Edge Function limits](https://supabase.com/docs/guides/functions/limits)
- Rate limit na Data API pode ser feito com `pgrst.db_pre_request` + tabela `private.rate_limits` (exemplo: 100 escritas/5 min por IP, HTTP 420), com limpeza por pg_cron. — [Securing your API](https://supabase.com/docs/guides/api/securing-your-api)

### Inferences
- Para não estourar CPU nem relógio: montar o contexto (números agregados) por RPC/SQL antes, mandar ao LLM só o resumo (não as linhas cruas) e, para a narrativa mensal de desvios, rodar em lote por cron com `waitUntil` ou outbox, gravando o resultado numa tabela.
- Log de prompts e respostas: tabela `llm_chamadas (usuario, finalidade, modelo, tokens_in, tokens_out, custo_estimado, prompt_hash, prompt_resumo, resposta, latencia_ms, erro)`. Não guardar dado pessoal desnecessário e definir retenção (ex.: 90 dias). Teto mensal de custo checado antes de cada chamada, mais kill-switch em tabela de configuração (o mesmo padrão do `sync_settings` do Hub).
- Separação de dados: o LLM deve receber só o que o papel do usuário pode ver. A Edge chama as mesmas RPCs com o JWT do usuário (e não a service key) ao montar o contexto, para herdar os gates.
- Texto gerado por LLM é sugestão: marcar como "rascunho gerado automaticamente" até um humano aprovar, coerente com "nada destrutivo sem aprovação".
- pgvector/RAG não parece necessário para FP&A estruturado com 10–50 usuários. Números vêm de SQL, não de busca semântica.

### Gaps
- Não verifiquei nesta sessão os rate limits e preços atuais da API Anthropic/OpenAI, nem se a Supabase oferece um proxy de LLM hospedado em GA em dez/2026 (a doc fala em "early rollout").
- A doc de AI models não cobre chamada direta a OpenAI/Anthropic em nuvem.

## 8. Observabilidade, alertas de falha, advisors, backups/PITR, branching

### Takeaway
Retenção curta de logs (7 dias no Pro) e ausência de alerta nativo documentado de falha de cron significam que é preciso **um job "vigia"** que lê `cron.job_run_details` + `net._http_response` + as tabelas de execução próprias e manda e-mail. Rodar os Advisors (security/performance) após cada mudança. Backups diários de 7 dias no Pro; PITR é add-on pago (~US$100/mês por 7 dias). Branching existe, mas começa sem dados.

### Cited Findings
- Logs: Free 1 dia, Pro 7, Team 28, Enterprise 90 dias. Tipos: API Gateway, Postgres, Auth, Storage, PostgREST, Edge Function, Realtime, pooler. Exportação de até 1.000 linhas CSV/JSON. Log drains para exportação contínua. A página não menciona alertas. — [Logs](https://supabase.com/docs/guides/telemetry/logs)
- Advisors: disponíveis no Studio (Security/Performance/Health Advisor), na CLI `supabase db advisors`, no MCP `get_advisors` e na Management API. Alguns achados podem ser intencionais. A doc não menciona notificação por e-mail. — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)
- Lints de segurança relevantes: 0013 `rls_disabled_in_public` (ERROR); 0010 `security_definer_view` (ERROR); 0011 `function_search_path_mutable` (WARN); **0028/0029 `security_definer_function_executable` — função SECURITY DEFINER executável por `anon`/`authenticated` (WARN)**; 0031/0032 função que executa SQL dinâmico vindo do chamador; 0024 `permissive_rls_policy`; 0003 `auth_rls_initplan`. — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)
- Backups: Pro com 7 dias de diários, Team 14, Enterprise até 30. Free sem backup diário listado (recomenda `supabase db dump`). PITR é add-on (Pro+): 7 dias ≈ US$100/mês, 14 ≈ US$200, 28 ≈ US$400; WAL a cada 2 min (RPO pior caso de 2 min); ligar o PITR substitui os diários. O restore deixa o projeto inacessível e **substitui** o estado atual (para preservar, restaurar num projeto novo). Objetos de Storage não entram no backup. — [Backups](https://supabase.com/docs/guides/platform/backups)
- Branching: branches preview (efêmeros) e persistentes (staging/QA). **Sem dados de produção** por padrão (seed.sql ou "Include data" no dashboard). O schema é construído a partir das migrations do repositório (GitHub) ou do histórico de migrations do projeto base (dashboard; em beta). Secrets do Auth viram placeholders. As Edge Functions do projeto base vêm junto. A página não traz custo por branch. — [Branching](https://supabase.com/docs/guides/deployment/branching)

### Inferences
- Job vigia (diário 08h BRT, ou após cada janela crítica):
  `select j.jobname, d.status, d.return_message, d.start_time from cron.job_run_details d join cron.job j using(jobid) where d.start_time > now()-interval '1 day' and d.status <> 'succeeded'`
  + `net._http_response where created > now()-interval '6 hours' and (status_code >= 400 or error_msg is not null or timed_out)`
  + `job_runs` próprios com status de erro ou "não rodou quando deveria" (comparar a última execução com a periodicidade esperada: o "silêncio" é o defeito mais comum, como os crons desligados do Hub).
  Grava num outbox e manda e-mail ao dono. Também deve alertar se o **próprio vigia** não rodou (heartbeat checado pela Edge na próxima rodada, ou um serviço externo de heartbeat).
- Branching tem utilidade limitada onde o histórico de migrations não corresponde ao banco (caso do Hub, por CLAUDE.md). Para o orçamento, se as migrations estiverem em dia no repo, um branch persistente "staging" com seed sintético permite testar jobs e RPCs antes da produção, incluindo o teste "com usuário **sem** admin" que o CLAUDE.md exige.
- Para um app financeiro de produção, o PITR (~US$100/mês) é barato perto do custo de perder um dia de edições do orçamento durante o ciclo orçamentário. Vale ao menos na janela de elaboração/fechamento.

### Gaps
- Não achei documentação oficial de alertas nativos (e-mail/Slack) para falha de cron ou Edge Function. Os planos que incluem Log drains não aparecem na página consultada.
- Custo por branch não aparece na página de branching consultada.

## 9. Armadilhas de segurança: EXECUTE padrão para anon, RLS em tabelas novas, service role, Vault

### Takeaway
No Supabase hospedado, **toda função nova em `public` nasce executável por `anon`** e toda tabela nova em `public` nasce com todos os privilégios para `anon`/`authenticated` (em projetos existentes). RLS e gates internos são a única barreira. Para automações: funções de job em schema não exposto (`private`), `revoke execute ... from anon` (e de PUBLIC) com assinatura completa, `search_path = ''`, RLS em toda tabela nova e segredos só no Vault/Edge Secrets, cientes de que o pg_net expõe a chave decifrada na fila.

### Cited Findings
- Projetos existentes: tabela nova em `public` recebe select/insert/update/delete/truncate/references/trigger (e maintain no PG17) para `anon`, `authenticated` e `service_role`. **Funções novas recebem `execute`**. Desligar "Automatically expose new tables" remove só os privilégios da Data API, e "functions remain callable by every role because of a global PUBLIC default". As mudanças valem só para objetos novos. Receita: `alter default privileges for role postgres revoke execute on functions from public;` (atenção aos helpers de RLS, que depois precisam de grant explícito). A Supabase anunciou que vai mudar o padrão da plataforma para grants opt-in, sem data na página. — [Securing your API](https://supabase.com/docs/guides/api/securing-your-api)
- No projeto Hub, medido em 08/08/2026: o `pg_default_acl` tem `GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role`. Revogar de PUBLIC **não** alcança esse grant nominal a `anon`, e é preciso `revoke execute on function public.f(<assinatura>) from anon` após o `create`. 196/284 funções eram chamáveis por `anon`, e 8 `call_sync_*_cron` não tinham gate. — [CLAUDE.md do projeto](/home/user/finances-pf/CLAUDE.md)
- RLS: "Enable RLS on every table in an exposed schema". Policies não removem grants. Funções security definer **nunca** em schema exposto ("Never create one in a schema listed under Exposed schemas"), com `search_path` vazio e nomes qualificados. Para ligar RLS automaticamente em tabelas novas, a doc aponta event triggers. Secret key / `service_role` tem `bypassrls` ("bypasses RLS only when the request carries no user access token"), e a recomendação é preferir secret keys ao JWT `service_role` e nunca usá-las no browser. Performance: `using ((select auth.uid()) = user_id)`. — [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Vault: AEAD (libsodium), com a chave raiz fora do banco, gerenciada pela Supabase por projeto. `vault.create_secret`, `vault.update_secret`, view `vault.decrypted_secrets`; "Anyone who can query vault.decrypted_secrets can read plaintext secrets", então é preciso restringir. Backups e replicação mantêm os segredos cifrados. Um `pg_dump`/`pg_restore` manual para projeto novo gera chave nova (exige transferir a chave raiz pela Management API). — [Vault](https://supabase.com/docs/guides/database/vault)
- pg_net grava a chave decifrada em `net.http_request_queue` até enviar: "Any database role that can log in can read the secret key while the request is pending". Webhook criado pelo Dashboard expõe a chave na definição do trigger e em dumps. — [Scheduling Edge Functions](https://supabase.com/docs/guides/functions/schedule-functions); [Database Webhooks](https://supabase.com/docs/guides/database/webhooks)
- Lints 0028/0029 detectam SECURITY DEFINER executável por anon/authenticated; 0013 detecta tabela pública sem RLS. — [Database advisors](https://supabase.com/docs/guides/database/database-advisors)

### Inferences
- Checklist por automação nova (cabe num PR):
  1. Tabela nova → `enable row level security`, `revoke all ... from anon`, conceder só o necessário.
  2. Função de job ou de trigger → schema `private`, `security definer set search_path = ''`, `revoke execute ... from public, anon, authenticated` com assinatura completa (jobs do cron rodam como `postgres` e não precisam de grant).
  3. RPC de usuário → gate `user_has_permission`, `revoke ... from anon`.
  4. Segredos → Vault (SQL) ou Edge Secrets (Deno), nunca em `cron.job.command` nem em migration.
  5. Rodar os Advisors e testar com um usuário sem admin.
- Edge Functions chamadas pelo cron devem validar a secret key (`auth: 'secret'`) e ser idempotentes, porque qualquer um que descubra a URL pode chamar uma função com `verify_jwt` desligado se ela não checar a chave.
- Uma event trigger que ligue RLS e revogue `anon` automaticamente em tabelas novas (sugerida pela doc) reduz a dependência de disciplina manual do dono. Testar antes em branch, porque mexe em todo DDL.

### Gaps
- A página de segurança da API não dá data para a mudança anunciada de padrão (grants opt-in), nem diz se projetos criados em 2026 já nascem sem os grants automáticos. Conferir no projeto do orçamento com `select * from pg_default_acl`.
