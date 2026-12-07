# CLAUDE.md — Financial Hub (finances-pf)

App de gestão financeira da P&F Brasil (Lovable + React + TypeScript). Banco e auth em **Supabase externo** (project ref `hbtggrbauguukewiknew`). Gateway ERP em repo separado (`erp-proxy`, Node + Express, deploy no Render, `https://erp-proxy.onrender.com`). ERP corporativo: Alvo (Riosoft).

**Produção é protegida. Não existe staging — este app É produção, usado por 7 pessoas (Brasil + Áustria).**

Responda sempre em português brasileiro.

## Início de TODA sessão (obrigatório, antes de qualquer outra coisa)

1. Identifique qual prompt está executando (ex.: "Prompt 43.1 — Diagnóstico"). Se o usuário não colou um prompt identificado, pergunte. **Nunca retome tarefa de conversa anterior sem confirmação explícita.**
2. Rode `git remote -v`, `git branch --show-current` e `git log -1 --oneline`. O remote DEVE ser `github.com/financeiropfbrazil/finances-pf`. Se divergir, PARE e avise — não edite nem faça push.
3. `git pull origin main`. Se vierem commits originados no Lovable, mostre a lista antes de seguir.
4. Se a sessão for usar Supabase (MCP ou CLI): o projeto DEVE ser `hbtggrbauguukewiknew` (`https://hbtggrbauguukewiknew.supabase.co`). Confirme por evidência — URL do MCP com `project_ref=hbtggrbauguukewiknew&read_only=true`, e fingerprint query antes de qualquer outra (ver seção 0.5 do plano do módulo). CLI sempre com `--project-ref hbtggrbauguukewiknew` explícito. Projeto divergente = PARE e avise.

## Método de trabalho

- **Uma tarefa por vez.** Explique **problema → causa → impacto → solução → risco** ANTES de executar.
- Nada destrutivo sem aprovação explícita do Pedro. Em dúvida, pergunte.
- Etapas pequenas e reversíveis. Sempre declare o caminho de rollback.
- **Nunca assuma schema.** Leia antes de escrever (information_schema, \d, SELECT de amostra).
- **Nunca altere um prompt já registrado no plano.** Mudanças entram como prompts novos (Ajuste/Correção), preservando o original.

## Git / Lovable (pipeline de código — validado no piloto 43.0-B)

- Edição de código é **direta neste repo** (você edita → build → push → Lovable puxa via GitHub sync no `main`).
- **PROIBIDO** usar `send_message`, `create_project` ou `deploy_project` do MCP do Lovable. Do MCP do Lovable, apenas tools de **leitura** (`read_file`, `list_files`, `get_diff`, `list_edits`) — e só se necessário.
- **Um escritor por vez:** enquanto você estiver ativo neste repo, ninguém prompta no Lovable.
- `bun run build` DEVE passar limpo antes de todo push. **Mas `build` é só `vite build` e NÃO faz type-check** — erro de tipo e código morto passam batido. Verificado em 31/07/2026: `tsconfig.json` e `tsconfig.app.json` têm `noUnusedLocals: false`, `noUnusedParameters: false`, `strict: false`. Não existe a "rede de proteção do TS estrito" que este arquivo afirmava antes.
- **Type-check é passo separado e manual:** `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json`. ⚠️ **Nunca confie em `tsc --noEmit` na raiz** — o `tsconfig.json` é solution-style (`"files": []`, só `references`), então checa **zero** arquivos e sai **0 enganosamente**. `npx tsc` também não serve nesta máquina (pega o pacote errado); use o binário local via `node`.
- Lint (`npx eslint <arquivo>`) tem ~13 erros pré-existentes de `no-explicit-any` em vários arquivos. Antes de culpar sua mudança, compare com o HEAD (`git stash push -- <arquivo>` → lint → `git stash pop`).
- Commits pequenos e descritivos. **Nunca** push forçado. Rollback = `git revert` + push.
- Push no `main` atualiza o preview do Lovable; o app **publicado** só muda com Publish manual no Lovable.
- Package manager deste repo: **bun** (`bun.lock` é o lockfile vigente; `package-lock.json` está obsoleto). Nesta máquina, `bun install` exige `--backend=copyfile` (antivírus bloqueia o padrão com EPERM).

## Supabase (banco)

## MCP Supabase — modo de acesso (atualizado 20/08/2026, provado por canário)
O MCP do Supabase opera em MODO ESCRITA (URL sem read_only), apontado ao projeto
hbtggrbauguukewiknew (Financial Hub), features=database (execute_sql, apply_migration,
list_tables, list_migrations, list_extensions).
Regras de conduta obrigatórias:
1. Escrita SOMENTE sob plano explícito com guardrails próprios (ex.: plano-salas/PLANO-SALAS.md §1).
   Fora de plano, comporte-se como se fosse read-only: nenhum DDL/DML sem ordem expressa do Pedro.
2. Antes de qualquer escrita, pré-voo de conteúdo do plano vigente (fingerprint por objetos
   conhecidos do projeto) — current_database() NÃO identifica o projeto.
3. Proibições permanentes: DROP/DELETE/TRUNCATE fora de plano; objetos fora do escopo do plano
   vigente; qualquer GRANT a anon; policy de INSERT/UPDATE para authenticated fora de plano.- **Migration antes de qualquer query de teste** (causa nº 1 de falso erro "function/column does not exist").
- O editor SQL do Supabase roda **sem autenticação**: RPCs com gate `auth.uid()` lançam "Não autenticado" ali. Conferências leem as tabelas direto.
- **Nunca** `DELETE FROM storage.objects` (bloqueado) — usar Storage API ou o painel.
- RPCs novas com escrita nascem `SECURITY DEFINER` com gate explícito de permissão (`user_has_permission`), nunca abertas.
- 🔴 **`revoke ... from public` NÃO tranca RPC nova — use `revoke ... from anon` com a assinatura completa.** Medido em 08/08/2026: `pg_default_acl` tem um `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role` (padrão do Supabase) ⇒ **toda função nova em `public` nasce com EXECUTE concedido NOMINALMENTE a `anon`**, não herdado de PUBLIC — e revogar de PUBLIC não alcança um grant nominal. Toda RPC nova precisa de `revoke execute on function public.<nome>(<assinatura completa>) from anon;` **depois** do `create` (um `create or replace` sobre função existente preserva o ACL; só a criação pega o default). Aconteceu na OP-2.7 e teve de ser corrigido à mão. **Dimensão do passivo, medida:** **196 das 284 funções não-trigger de `public` são chamáveis por `anon` hoje** — na maioria o gate interno (`user_has_permission` com `auth.uid()` null) recusa, mas as 8 `call_sync_*_cron` **não têm gate** (é o BL-27 do PLANO-OP). Detalhe em PLANO-OP.md §6.3-N.
- UPDATE/DELETE sempre com WHERE revisado; ao alterar view (`CREATE OR REPLACE`), salvar o DDL anterior para rollback imediato.
- **NUNCA `supabase db push` neste projeto:** histórico de migrations divergente do banco (Lovable/MCP escrevem direto — 58 arquivos locais constam como não-aplicados; push tentaria rodar migrations de fev/mar em produção). DDL pontual = SQL editor (Pedro cola) ou psql com connection string.
- **4 projetos Supabase na conta** (`Hub de IA`, `IBBIC`, `Inveentory`, `financeiropfbrazil's Project` = este). Só `hbtggrbauguukewiknew` está `linked`, mas comando sem `--project-ref` explícito ou MCP mal configurado cai no projeto errado. SEMPRE fingerprint (`count` em `compras_pedidos` — ~2.300 em out/2026; cresce ~200/mês) antes de qualquer escrita.
- `status_local` é enum `public.compras_pedido_status_local` (não texto livre). Novos valores exigem `ALTER TYPE` aplicado por fora **antes** do código usá-los.

## Gateway erp-proxy (repo separado — mudanças de PDF, mappers, sync)

- Vive fora deste repo; deploy no Render. Não misturar mudanças dos dois repos numa mesma tarefa.
- Deploys que afetam o sync saem **fora das janelas do cron** (07h30 / 12h30 / 16h30 BRT, dias úteis; e também fora do minuto **:20** entre 07h20 e 20h20 — Vendas, job 37 — e do **:40** entre 07h40 e 19h40 — Contratos, job 47; e das 02h00–02h15, varreduras de Vendas) ou com o kill-switch do `sync_settings` acionado. Antes de dar horário a alguém, conferir o `cron.job` ativo: o texto dos planos envelhece.
- Chamadas ao Alvo a partir do frontend: **sempre via gateway** (direto do navegador dá CORS). `alvoService` é browser-side.

## Armadilhas conhecidas do projeto

- **Konto em duas colunas com nomes diferentes:** `konto_at_numero` (em `intercompany_invoices_master_blocos`) vs `konto_austria_numero` (em `..._blocos_manual`). Mesmo conceito, nomes distintos — fonte do Finding F2.
- Mexer na view `v_intercompany_master_unificado` afeta **lista E export Excel ao mesmo tempo** — validação dupla obrigatória (tela + relatório reconciliando).
- `numero_invoice` tem UNIQUE no master (`uq_master_numero_invoice`) — correções de número podem colidir.
- Câmbio 0 em invoice EUR ⇒ `valor_eur = 0` silencioso (padrão do Finding F3).
- 🔴 **Onde há LIVRO e ESPELHO, todo filtro de UI declara qual dos dois está perguntando.** Módulos que espelham o Alvo têm dois eixos com nomes parecidos, e ler um pelo outro dá erro **silencioso e plausível** — nada falha, o número continua parecendo certo. Três ocorrências já: `status_envio` ("o ERP aceitou?") × presença no espelho ("o Hub já viu?"); `ausente_desde` (o espelho sabia da exclusão, a tela não perguntava); `item.BaixaEstoque` (regra) × `cabecalho.BaixouEstoque` (fato). Tabela completa em PLANO-OP.md §6.3-N.
- 🔴 **Um caminho feliz que nunca rodou não é caminho validado.** O defeito da OP-2.8 só apareceu no primeiro estado terminal (`confirmado`) da história do módulo — os testes anteriores paravam antes. Vale também para permissão: **o Pedro é o único `is_admin` de 52** e tem bypass, então **erro de permissão nunca aparece para ele**; tela ou RPC nova só está validada depois de um teste com usuário **sem** a flag.
- Falhas de sync podem ser **silenciosas** (`persistence?.updated ?? 0`) — sempre conferir `sync_runs` após mexer no sync.
- Cache do Vite após instalar dependência pode dar tela branca fantasma (`useLocation` fora de Router) — hard refresh antes de caçar bug de código.
- Padrão de serviço frontend: `(supabase as any).rpc("nome", {params})` via `@/integrations/supabase/client`; todo acesso a dados passa pelos services em `src/services/`.
- `payload_alvo` na bruta **NÃO é o DocFin/Load direto** — é um wrapper `{docfin, nfe, nfse}`; todos os campos (UserInvoice, CotacaoIndice, ParcDocFinChildList...) vivem sob `payload_alvo->'docfin'`.
- Existem DOIS formatos de `payload_alvo` no banco: na bruta intercompany é wrapper `{docfin, nfe, nfse}` (campos sob `payload_alvo->'docfin'`); em `desp_docfin_doc` o DocFin está direto na raiz (`ParcDocFinChildList` na raiz).
- `sync_runs` tem colunas em inglês (`started_at`, `job_type='intercompany'`, `total_*`).
- Códigos de situação do Alvo vistos até hoje: `01.001` (aberta), `01.002` (paga) e `02.001` (projeção em aberto — títulos espécie `CT` gerados pelas parcelas de contrato, `Projecao = Sim`; visto em 04/12/2026, PLANO-CONTRATOS §3.5); código desconhecido = tratar conservadoramente, **nunca** marcar pago automaticamente, apenas logar.

## Constantes rápidas

- Entidade Áustria no Alvo: `CodigoEntidade=0000017` · Filial `1.01` · Moedas: `0000001` BRL, `0000003` EUR · CFOP exportação serviço `7.933.001` · NFS-e série 001.
- Número intercompany oficial = `DocFinUserFieldsObject.UserInvoice` (só vem no `DocFin/Load` com `loadOneToOne=All`, não no `RetrievePage`).
- pg_cron do sync intercompany: jobid 14 (`30 10,15,19 * * 1-5`) — **desligado desde 06/10/2026** (ver abaixo).

## Crons desligados de propósito (decisão do Pedro, 06/10/2026)

Entre 10h e 12h de 06/10/2026 o Pedro desligou no `cron.job` (`active = false`; os kill-switches do `sync_settings` seguem ligados) os jobs **3** sync-despesas, **9** sync-docfin, **14** sync-intercompany, **15** tomticket-onboarding, **17** sync-empregare, **25** sync-reqmat, **26** imob_qr_purgar_tentativas, **27/28/29** sync-estoque. **Não religar nem "corrigir" sem ordem expressa** — os espelhos de intercompany, despesas e estoque param em 05–06/10 por isso, não por defeito. Confirmado em 16/10/2026: nenhum deve voltar por ora. O reqmat já não gravava desde 11/09 (antes do desligamento) — também fica como está, por decisão do Pedro.

##Para trabalho no módulo de Despesas, leia e mantenha PLANO-DESPESAS.md
##Para trabalho no módulo de Suprimentos (Requisições e Pedidos), leia e mantenha PLANO-PEDIDOS.md — atualize o status ao concluir cada prompt e registre achados no diário (seção 8)

##Para trabalho em Notas Fiscais de produto (NF-e, /compras/notas-fiscais), leia e mantenha PLANO-NFE.md — a entrada das notas é a Edge `receber-nfe` (Riosoft/Arqimport, chave de serviço): não mexer nela; nada por certificado digital (ordem do Pedro, 30/10/2026).

##Para trabalho em Vendas (NF de saída, /vendas/notas — espelho das notas que a P&F emite no Alvo), leia e mantenha PLANO-VENDAS.md — a entrada é a Edge `sync-nf-saida-cron` (cron 37, de hora em hora aos :20, 07h20–20h20 BRT, dias úteis — conferido em `cron.job` em 04/12/2026; o nome "3x-dia" ficou antigo — + varreduras 38–41 às 02h00–02h15 BRT); a tela lê só pelas RPCs `vendas_*` (gate `vendas.notas.access`).

##Para trabalho em Contratos (/contratos/lista — espelho dos contratos do módulo CT do Alvo, só leitura), leia e mantenha PLANO-CONTRATOS.md — a entrada é a Edge `sync-contratos-cron` (job 47, de hora em hora aos :40, 07h40–19h40 BRT, dias úteis; disparo `call_sync_contratos_cron`, kill-switch `sync_settings` `sync-contratos`); a tela lê só pelas RPCs `contratos_listar` / `contrato_detalhe` (gate `contratos.access`, papel Gestor de Contratos). 🔴 No Alvo, **`Contrato/Delete` é GET** — nunca liberar na whitelist do erp-proxy e cuidado no Laboratório de API (conexão direta, sem whitelist). `Contrato/Load` de número inexistente devolve **HTTP 200 com contrato em branco** (`Numero: ""`), não 412. O Alvo engasga (`Default_CommandTimeout`) quando duas rotinas batem ao mesmo tempo — por isso Contratos não roda no :20 de Vendas.

##Para trabalho no módulo de Ordem de Produção (OP), leia e mantenha PLANO-OP.md — leia integralmente no início de toda sessão do módulo, atualize o status ao concluir cada tarefa e registre achados no diário (seção 7). O plano é autocontido: protocolo, modelo de dados, tarefas e decisões vivem lá.