# IA/ML em FP&A (2024–2026): o que é real, o que serve a uma equipe pequena e como replicar barato no app de orçamento (Supabase)

> Notas de pesquisa, 08/12/2026. Fontes consultadas via busca web neste dia. Legenda de maturidade: **GA** = disponível comercialmente (generally available); **Preview/EA** = prévia ou early adopters; **Anúncio** = anunciado, sem confirmação de GA encontrada. Quase todos os números de resultado vêm do próprio fornecedor (marcados "alegação do fornecedor"). Onde a busca não confirmou algo, isso está em "Gaps".

## 1. O que cada fornecedor automatiza, de que dados precisa e com que resultados documentados

### Takeaway
O padrão real do mercado em 2025–2026 é: (a) **previsão estatística/ML "de linha de base"** acionada por clique ou agendada (madura, GA há anos em quase todos); (b) **detecção de anomalia em células/contas** (GA em Planful e Oracle; MindBridge no lado contábil); (c) **resumo/narrativa gerada por LLM** em cima de números já calculados pela plataforma (GA em Oracle desde 2025, mas com restrições, ex.: só inglês no início); (d) **agentes** (Workday, Anaplan, OneStream, Pigment) — a maioria virou GA entre fim de 2025 e meados de 2026, ainda sem evidência independente de resultado. Resultados publicados são quase só estudos de caso do próprio fornecedor.

### Cited Findings

**Oracle EPM (Planning / Narrative Reporting / IPM Insights)**
- IPM Insights gera **resumos narrativos com IA generativa** sobre um conjunto de "insights" (anomalias, variações de previsão, viés); habilita-se em Settings → Enable AI; exige assinatura **EPM Enterprise Cloud**; no lançamento, narrativas **só em inglês** (readiness abr/2025, GA) — [Oracle readiness 25.04 "Summarizing Insights with Generative AI"](https://docs.oracle.com/en/cloud/saas/readiness/epm/2025/epm-apr25/25apr-epm-wn-f36018.htm); [doc FreeForm](https://docs.oracle.com/en/cloud/saas/freeform/ffuuu/insights_genai.html)
- Abr/2026 (26.04): resumos narrativos passam a cobrir a **dimensão Account** (antes não eram gerados para ela) — [Oracle readiness 26.04 f42488](https://docs.oracle.com/en/cloud/saas/readiness/epm/2026/epm-apr26/26apr-epm-wn-f42488.htm); mesma feature no NetSuite EPM — [NSEPM 26.04](https://docs.oracle.com/en/cloud/saas/readiness/netsuite/2026/nsepm-apr26/26apr-nsepm-wn-f45858.htm)
- Generative AI no **Narrative Reporting** introduzido na 24.10; 26.03 adicionou "Auto Text Summary Criteria Manager"; Oracle recomenda usar junto com **Notes** (comentários humanos por ponto de vista) — ou seja, IA gera rascunho, humano adiciona contexto — [Oracle blog "From numbers to narratives"](https://blogs.oracle.com/futurestate/post/from-numbers-to-narratives-oracles-gen-ai-turns-your-data-into-action); [Whitepaper Narrative GenAI, nov/2025](https://blogs.oracle.com/wp-content/uploads/sites/100/2025/11/Narrative-GenAI-Whitepaper.pdf)
- **Advanced Predictions** (previsão multivariada, preditiva, não generativa): release 25.08; 25.11 permite em membros Dynamic Calc; 26.04 passa a **exigir pelo menos dois drivers de entrada** por definição de previsão — [Oracle EPM AI docs index](https://docs.oracle.com/en/cloud/saas/enterprise-performance-management-common/epmai/) (lista de features; página "epm-features-with-ai" retornou 404 no fetch de 08/12/2026, informação via snippet de busca)
- Visão geral da Oracle sobre IA em EPM (Auto Predict, IPM Insights, etc.) — [Oracle "AI in Finance EPM" (PDF APAC)](https://www.oracle.com/kr/a/ocom/docs/applications/epm/ai-in-finance-epm-apac.pdf)

**Workday (Adaptive Planning → "Adaptive from Workday")**
- Set/2025: Workday anunciou novos agentes Illuminate para HR/Finanças, "disponíveis em 2026"; planejamento e fechamento citados genericamente — [Workday newsroom 16/09/2025](https://newsroom.workday.com/2025-09-16-Workday-Illuminate-TM-Expands-with-New-AI-Agents-for-HR,-Finance,-and-Industry)
- Mai/2025: alguns agentes para early adopters fim de 2025 e GA início de 2026 (os nomeados eram Contingent Sourcing, Document Driven Accounting, Frontline, Supplier Contracts — **não** um agente de planejamento) — [Workday newsroom 19/05/2025](https://newsroom.workday.com/2025-05-19-Workday-Unveils-Next-Generation-of-Illuminate-Agents-to-Transform-HR-and-Finance-Operations)
- Datasheet do **Planning Agent**: skill de **análise de variação** que gera resumos concisos e "explica a origem de cada desvio", decompondo por dimensões e atributos; o agente "ganha novas skills ao longo do ano", com humano no loop — [Workday Planning Agent datasheet (PDF, sem data)](https://forms.workday.com/content/dam/web/en-us/documents/datasheets/planning-agent-datasheet-enus.pdf)
- Página de produto: previsões geradas por IA combinando dados internos e externos, com **acompanhamento da acurácia da previsão ao longo do tempo** — [Workday AI for FP&A](https://www.workday.com/en-gb/products/adaptive-planning/ai-for-fpa.html)
- 2026: Workday diz ter entregue em GA Planning Hubs, Adaptive Data Foundation, integrações Slack/Teams/Google e **Decision Intelligence** (anunciado 27/05/2026) — [Workday blog "Adaptive from Workday: a new era of decision intelligence"](https://blog.workday.com/en-sg/adaptive-workday-new-era-decision-intelligence.html); [Workday newsroom 27/05/2026](https://en-hk.newsroom.workday.com/2026-05-27-Workday-Introduces-Adaptive-Decision-Intelligence,-Bringing-Planning-Questions,-Scenarios,-and-Decisions-Into-One-AI-Experience)

**Anaplan**
- CoPlanner (assistente genAI contextual) anunciado nov/2024; embutido no app **Integrated Financial Planning (IFP)** — [Anaplan news 19/11/2024](https://anaplan.com/news/anaplan-coplanner-brings-context-aware-generative-ai-capabilties); [Anaplan blog CoPlanner disponível no IFP](https://www.anaplan.com/blog/elevate-financial-planning-with-ai-powered-insights-and-conversation/)
- Dez/2025: quatro agentes por papel "agora disponíveis aos clientes", incluindo **Finance Analyst**; **Forecaster** é a nova geração do produto de séries temporais **PlanIQ** — [Anaplan news 09/12/2025](https://www.anaplan.com/news/anaplan-introduces-new-suite-role-based-ai-agents/)
- CoModeler: comunicado anterior falava em GA Q1/2026; mar/2026 anunciou disponibilidade — [Anaplan news 25/03/2026](https://www.anaplan.com/news/anaplan-announces-latest-ai-driven-innovations-applications-to-advance-enterprise-decision-making/); jun/2026 posicionamento "agentic enterprise" — [Anaplan news 30/06/2026](https://anaplan.com/news/anaplan-introduces-the-agentic-enterprise/)

**OneStream**
- **SensibleAI Agents GA em 19/05/2026** (Splash 2026), dentro de uma "Finance Agentic Layer"; lançados em 2025 (preview) — [OneStream blog 19/05/2026](https://onestream.com/blog/sensibleai-agents-are-now-generally-available/); [OneStream press release GA](https://www.onestream.com/news/onestream-unlocks-agentic-ai-for-the-office-of-the-cfo-with-finance-agentic-layer-announces-general-availability-of-sensible-ai-agents/)
- SensibleAI Forecast (ex-Sensible ML): alegação de ganho médio de acurácia **≥25%** sem metodologia; caso Endeavour Energy: erro de previsão de 6% → 2% (~US$ 40 mi de economia, alegação do cliente/fornecedor) — [OneStream SensibleAI Forecast](https://www.onestream.com/solutions/sensible-ai-forecast/); Stake Center Locating 15–20% ganho de acurácia; Cox Enterprises rollout de Agents — [OneStream SensibleAI portfolio brief](https://www.onestream.com/resources/sensibleai-portfolio-solution-brief/)
- Forecast Agent exclusivo para clientes SensibleAI Forecast — [OneStream SensibleAI Agents](https://www.onestream.com/sensibleai-agents/)
- Análise independente do roadmap de IA/agentes (ISG/Robert Kugel) — [ISG "OneStream roadmap for AI and agents"](https://research.isg-one.com/analyst-perspectives/onestream-roadmap-for-ai-and-agents)

**Pigment**
- Analyst/Planner/Modeler anunciados em 25/03/2025 (Analyst em private preview) — [Pigment newsroom 25/03/2025](https://www.pigment.com/newsroom/ai-agents-announcement)
- **Analyst Agent disponível a todos os clientes** em set/2025 — [Pigment newsroom 10/09/2025](https://www.pigment.com/newsroom/analyst-agent-launch)
- **Modeler Agent GA** (post sem data nos resultados) — [Pigment blog Modeler launch](https://www.pigment.com/blog/modeler-launch); "AI Intent Modeling" mar/2026 — [PR Newswire 04/03/2026](https://tools.prnewswire.com/en-us/live/20813/release/20260304EN00929)
- Planner Agent: página de IA lista capacidades como "Coming soon" — status não confirmado — [Pigment AI](https://pigment.com/ai); [Pigment KB agents](https://kb.pigment.com/docs/pigment-agents)

**Planful (Predict)**
- Suite **Predict** = **Signals** (anomalias) + **Projections** (previsão) — [Planful help: Predict suite](https://help.planful.com/docs/predict-suite)
- Signals sinaliza anomalias (erros de digitação, fórmulas, "fat-finger"); usuário clica com o botão direito e **resolve** sinais, e a resolução vale para aquele valor de GL em todo o Planful (mecanismo de gestão de falso positivo) — [Planful FAQ Predict](https://help.planful.com/faqs-predict); [Signals no Budget Manager](https://help.planful.com/docs/signals-in-budget-manager-experience)
- Projections usa histórico de cenários de **actuals** para aprender tendência/sazonalidade e gera projeções com algoritmos proprietários, acionadas por clique na linha — [Planful help Predict](https://help.planful.com/docs/predict-suite)
- Habilitação via Suporte Planful (Configuration Tasks → Enable Signals/Projections) — [Planful FAQ](https://help.planful.com/faqs-predict)
- Lançado em jun/2021 como "native AI/ML anomaly detection" — [Planful PR 09/06/2021](https://planful.com/pressrelease/planful-debuts-predict-signals-ai-ml-for-fpa/); terceiros relatam alegação de "95%+ de confiança" com **≥36 meses** de dados (alegação do fornecedor, não documentação técnica) — [Constellation Research](https://constellationr.com/node/22035)

**SAP (SAC / Joule)**
- **Predictive Planning** do SAC roda séries temporais sobre modelos de planejamento como "linha de base inteligente"; hoje empacotado com **Joule Base** sem custo adicional (Joule Base obrigatório) — [SAP SAC Predictive Planning](https://www.sap.com/products/data-cloud/analytics-cloud-predictive-planning.html) (página regional consultada: [/greece/](https://www.sap.com/greece/products/data-cloud/analytics-cloud-predictive-planning.html)); [SAP blog FAQ 2021](https://blogs.sap.com/2021/02/19/sap-analytics-cloud-predictive-planning-frequently-asked-questions/)
- Restrições (doc 2023.9): só séries temporais na integração com planejamento; **no máximo 5 dimensões/atributos** para gerar previsão por entidade — [SAP Help "Understand Restrictions with Predictive Planning"](https://help.sap.com/doc/00f68c2e08b941f081002fd3691d86a7/2023.9/en-us/1bbf118346bb4059b8bd068b4b91c943.html)
- Previsão automática em gráficos de linha/séries temporais (feature antiga, GA) — [SAP SAC run forecasts in time series charts](https://www.sap.com/poland/products/data-cloud/analytics-cloud-run-forecasts-in-time-series-or-line-charts.html)

**Mid-market (Datarails, Vena, Cube)**
- Datarails: primeiro recurso de IA redigia explicações a partir de dados consolidados de planilhas; "FP&A Genius" aponta anomalias e tendências — [Vena blog "best AI tools for FP&A" (concorrente, viés)](https://www.venasolutions.com/blog/best-ai-tools-for-fpa); página própria fala em achar drivers de variação, escrever comentário para board e sugerir ajustes de forecast — [Datarails finance AI chatbots](https://www.datarails.com/finance-ai-chatbots/)
- Vena Copilot: interface conversacional sobre **Azure OpenAI**, gera narrativas/comentários para board e relatórios mensais; roda no Teams; conecta via **MCP** a Claude/ChatGPT/Microsoft Copilot — [Vena blog best AI tools for finance](https://www.venasolutions.com/blog/best-ai-tools-for-finance)
- Comparações de terceiros (também com viés de fornecedor): "todas as plataformas sinalizam variações; poucas rastreiam até fornecedor/departamento/transação e escrevem o comentário" — [Aleph "AI FP&A software variance detection"](https://www.getaleph.com/answers/ai-fpa-software-variance-detection); lista mid-market Q2/2026 — [Centage](https://www.centage.com/blog/top-10-ai-enabled-fpa-software-midmarket-2026)

### Inferences
- O denominador comum de todas as plataformas: **números calculados pelo motor de planejamento (determinístico) → LLM só resume/explica**. Nenhum fornecedor sério deixa o LLM fazer a conta da variação. Isso é replicável sem plataforma: SQL calcula, LLM escreve.
- As capacidades "sem tela nova" mais maduras e baratas de copiar são: (1) previsão de linha de base por série; (2) flag de anomalia com estado "resolvido" persistente; (3) resumo narrativo de variações materiais. Agentes autônomos são o item mais novo e menos comprovado.
- A Oracle exigir ≥2 drivers nas Advanced Predictions e a SAP limitar a 5 dimensões indicam que os próprios fornecedores restringem o ML para evitar overfitting/combinatória — sinal útil para quem tem pouca série histórica.
- Para a P&F (1 controller, 24–36 meses), nenhuma dessas suites se justifica pelo custo/licença (Oracle narrativa exige Enterprise; OneStream/Anaplan são enterprise). O valor está em copiar o padrão.

### Gaps
- Não encontrei avaliação **independente** (não-fornecedor) de acurácia de nenhum desses produtos; todos os números de resultado são estudos de caso do fornecedor.
- Não confirmei data de GA do Planning Agent da Workday nem do Finance Analyst da Anaplan (apenas "disponível aos clientes" em comunicado).
- Não confirmei o anúncio "Datarails FinanceOS + MCP" (mar/2026) em fonte primária; Cube AI não apareceu com documentação própria nas buscas.
- OneStream **Genesis**: nenhuma informação substantiva encontrada.
- SAP: não encontrei mínimo de histórico documentado para Predictive Planning nem detalhes de "Just Ask"/Joule sobre planejamento além do licenciamento.
- Página "EPM features with AI" da Oracle retornou 404 em 08/12/2026; Auto Predict não teve detalhes confirmados nesta sessão (é feature antiga, conhecida, mas sem fonte buscada aqui).

## 2. Métodos estatísticos de previsão, histórico mínimo, evidência de acurácia e armadilhas com 24–36 meses

### Takeaway
Não existe "mínimo mágico"; o que importa é ruído vs. número de parâmetros. Com 24–36 meses mensais, a evidência e o próprio Hyndman apontam para **modelos simples** (ingênuo sazonal, ETS simples/amortecido, média de mesmos meses, regressão com poucos termos de Fourier), combinações simples, e **pooling entre séries** (cross-learning) se for usar ML. ML (LightGBM) só ganhou na M5 com dezenas de milhares de séries diárias agrupadas — não é o caso de um orçamento por centro de custo × classe.

### Cited Findings
- Hyndman & Kostenko: **não há regras simples** de tamanho mínimo; tabelas publicadas são simplificadas demais; quantidade necessária depende do **ruído**; o limite teórico é ter mais observações que parâmetros, mas na prática bem mais — [Hyndman & Kostenko, Foresight 2007, "Minimum sample size requirements for seasonal forecasting models"](https://ideas.repec.org/a/for/ijafaa/y2007i6p12-15.html)
- Hyndman: "não há justificativa alguma" para o número mágico 30 no ARIMA; com séries curtas o AIC sugere modelos muito simples, porque modelos com mais de 1–2 parâmetros dão previsões ruins por erro de estimação; sazonalidade consome m graus de liberdade (m=12 para mensal) — [Hyndman, "Fitting models to short time series" (r-bloggers, 2014)](https://www.r-bloggers.com/2014/03/fitting-models-to-short-time-series/); [FPP 12.7 "Forecasting very short time series" (espelho)](https://f0nzie.github.io/hyndman-bookdown-rsuite/short-ts.html)
- Decomposição sazonal padrão precisa de **pelo menos 2 observações por período sazonal** (≥24 meses) para separar sazonalidade de ruído; regressão com termos de Fourier funciona com menos, usando K pequeno escolhido por AICc ou leave-one-out CV — [Hyndman, "Seasonal decomposition of short time series" (r-bloggers, 2018)](https://www.r-bloggers.com/2018/07/seasonal-decomposition-of-short-time-series/)
- SAS (regra prática de fornecedor): dados de vários ciclos sazonais completos; para sazonalidade mensal, ≥1 ano obrigatório, **≥2 anos recomendado** — [SAS ETS "Data Requirements"](https://support.sas.com/documentation/cdl/en/etsug/63939/HTML/default/etsug_forecast_sect025.htm)
- M5 (2020): pela primeira vez ML superou estatística; os 50 melhores eram ML; 45 dos top 50 usaram **LightGBM treinado por grupos de séries** (loja/categoria/departamento) — cross-learning; vencedor foi ensemble de LightGBMs; ML "out-of-the-box" foi mal, como os organizadores previam; cautela: um único dataset pode não generalizar — [Makridakis, Spiliotis, Assimakopoulos, "The M5 accuracy competition: results, findings and conclusions" (PDF)](https://statmodeling.stat.columbia.edu/wp-content/uploads/2021/10/M5_accuracy_competition.pdf); [Wikipedia Makridakis Competitions](https://en.wikipedia.org/wiki/Makridakis_Competitions)
- Ensembles/combinações mais precisos que métodos isolados; cross-learning eficaz em M4 e M5 — [arXiv 2310.13029 (blending GBT + NN, séries hierárquicas)](https://arxiv.org/html/2310.13029v1)
- Adoção real de ML em previsão FP&A é baixa: FP&A Trends 2026 (patrocínio OneStream) — **12%** usam ML em forecasting, o maior nível da história da pesquisa; a maioria não usa ML — [OneStream blog 08/07/2026 sobre o 10º FP&A Trends Survey](https://www.onestream.com/blog/the-readiness-gap-new-10th-annual-fp-and-a-trends-survey-reveals-ai-is-outpacing-fp-and-a-s-foundations/)
- Planful cita ≥36 meses para alta confiança do Signals (alegação) — [Constellation Research](https://constellationr.com/node/22035)

### Inferences
- Para a P&F, com 24–36 meses por série CC×classe (muitas séries esparsas, com zeros e lançamentos pontuais), o pacote razoável é: **(a) benchmark ingênuo sazonal** (mesmo mês do ano anterior × fator de inflação/IPCA), **(b) média móvel/ETS amortecido sem sazonalidade** para contas estáveis, **(c) sazonalidade só no nível agregado** (ex.: receita total, ou grupo de contas) e depois rateada — evita estimar 12 fatores sazonais por série com 2–3 repetições.
- Quebras estruturais (mudança de política, reclassificação de conta, câmbio EUR/BRL, novos centros de custo, desligamento de crons em 06/10/2026 que interrompe espelhos) invalidam a premissa de estacionariedade: o histórico deve ser filtrado/ajustado (ou janela curta) e o modelo deve sempre ser comparado com o ingênuo. Métrica de acompanhamento: MAPE/MASE vs. ingênuo sazonal, no estilo "track forecast accuracy over time" que a Workday vende.
- Prophet/LightGBM/redes neurais não se justificam nesse volume: os ganhos do ML na M5 vieram de ~30 mil séries diárias com pooling; aqui são algumas centenas de séries mensais curtas. Se algum dia houver ML, o desenho correto é **um modelo global** treinado em todas as séries juntas (cross-learning), não um por série.
- Orçamento anual é, em grande parte, **driver-based** (headcount, contratos, premissas de receita): estatística serve como "sugestão de linha de base/sanity check", não como substituto das premissas.

### Gaps
- Não busquei/fetchei nesta sessão o capítulo de FPP3 sobre ETS/ARIMA nem números concretos de M4 (ex.: superioridade de combinações simples) — a referência canônica é Hyndman & Athanasopoulos, *Forecasting: Principles and Practice* (3ª ed., otexts.com/fpp3), não reverificada aqui.
- Não há evidência específica sobre acurácia de previsão de **despesas por centro de custo** em subsidiárias pequenas; a literatura de competições é de varejo/demanda.
- Não verifiquei extensões Postgres de previsão disponíveis no Supabase (ex.: não há ETS nativo; implementação teria de ser em SQL simples ou em Edge Function TypeScript/Deno).

## 3. Narrativas de variação automáticas com LLM: abordagens, riscos, controles, idiomas

### Takeaway
A prática que funciona (fornecedores e praticantes concordam): **números calculados fora do LLM** (SQL), **materialidade e contexto passados explicitamente** no prompt, **comentários humanos recuperados** como fonte de "porquê", **saída estruturada** e **validação automática de todo número citado** contra a fonte, com **revisão humana nomeada** antes de enviar. O LLM vira um redator, não um analista. Idioma: Oracle começou só em inglês; LLMs atuais escrevem PT/EN bem, mas o glossário de contas deve ser fornecido.

### Cited Findings
- Oracle gera narrativas sobre insights calculados pela plataforma e recomenda combiná-las com **Notes** humanas por ponto de vista — [Oracle blog numbers→narratives](https://blogs.oracle.com/futurestate/post/from-numbers-to-narratives-oracles-gen-ai-turns-your-data-into-action); IPM Insights narrativa **inicialmente só em inglês** — [Oracle readiness 25.04](https://docs.oracle.com/en/cloud/saas/readiness/epm/2025/epm-apr25/25apr-epm-wn-f36018.htm)
- Workday Planning Agent: resumos concisos de variação decompondo por dimensões/atributos, com humano no loop — [Workday datasheet](https://forms.workday.com/content/dam/web/en-us/documents/datasheets/planning-agent-datasheet-enus.pdf)
- Praticante FP&A: rascunho por LLM e **checagem de cada número contra a fonte, linha a linha**; texto não é final antes disso — [Sakshi Jain, "LLM variance analysis", 10/02/2026](https://ca-sakshi-jain.github.io/topics/ai-in-finance/2026/02/10/llm-variance-analysis)
- Calcular variações/razões **fora** do LLM; o modelo pode devolver um número errado com formatação confiante; modelos ignoram reclassificações e tratam variação de 2 mil igual a de 2 milhões — exige **limiares de materialidade e baseline** no prompt — [Sakshi Jain, "Beyond Excel: the AI-augmented finance stack", 15/10/2025](https://ca-sakshi-jain.github.io/topics/ai-in-finance/2025/10/15/modern-data-stack-fpa); [Sakshi Jain, "Prompt engineering for financial data", 15/03/2026](https://ca-sakshi-jain.github.io/topics/ai-in-finance/2026/03/15/prompt-engineering-finance)
- Controles em camadas: tie-out com documentos-fonte, tolerâncias, recálculo independente, conciliação, revisão humana definida; comentário gerencial exige tie-out + recálculo + **revisor nomeado** — [Rework, "Accuracy controls for AI in finance"](https://resources.rework.com/libraries/ai-for-finance/ai-accuracy-controls-in-finance)
- **Deriva de saída** entre execuções/provedores em fluxos financeiros; mitigação: decodificação determinística/seed, normalização da ordem de recuperação, **saídas com schema** — [arXiv 2511.07585, "LLM output drift: cross-provider validation & mitigation for financial workflows" (nov/2025)](https://arxiv.org/html/2511.07585)
- EY trata alucinação como questão de governança e categoriza tipos, incluindo números errados em extração — [EY, "Managing hallucination risk in LLM deployments", jan/2026 (PDF)](https://www.ey.com/content/dam/ey-unified-site/ey-com/en-gl/technical/documents/ey-gl-managing-hallucination-risk-in-llm-deployments-01-26.pdf)
- AFP: como pegar erros de IA antes que virem problema de negócio — [AFP article](https://www.financialprofessionals.org/training-resources/resources/articles/Details/how-to-catch-ai-errors-before-they-become-business-problems)

### Inferences
- Desenho recomendado para o app (sem tela nova):
  1. **SQL/RPC determinística** monta um JSON por mês fechado: top-N variações materiais (|Δ| ≥ X BRL **e** ≥ Y%), por CC×classe, real vs. orçamento congelado (rodada vigente) e vs. mesmo mês ano anterior, YTD, em BRL e EUR (câmbio da regra do app), mais os **comentários existentes** (do orçamento e de lançamentos) daquelas linhas, e flags de anomalia (seção 4).
  2. **LLM recebe só esse JSON** + glossário PT/EN-GB de contas/CCs (já existe glossário EN-GB no app) + instruções: "use somente números do JSON; cite IDs; se não houver comentário, escreva 'sem explicação registrada' — não invente causa".
  3. **Saída estruturada** (JSON: lista de {linha_id, texto_pt, texto_en, numeros_citados[]}) com temperatura baixa.
  4. **Validador determinístico** (no Edge Function): todo número citado deve bater (com tolerância de arredondamento) com o JSON de entrada; qualquer número estranho → rejeita/regenera ou marca para revisão.
  5. **Rascunho → revisão do controller → envio** (status "rascunho/aprovado" em tabela; e-mail só após aprovação, ou e-mail ao próprio controller marcado "RASCUNHO"). Mantém o princípio "IA sugere, humano assina" para o que vai à Áustria.
- O "porquê" real vem dos **comentários humanos**; sem eles, o LLM só deve descrever o "quê" (onde e quanto). Isso também incentiva registrar comentários.
- Bilíngue: gerar PT e EN na mesma chamada a partir do mesmo JSON garante consistência numérica entre as versões; Áustria recebe EN com valores em EUR.

### Gaps
- Não encontrei estudo quantitativo de taxa de erro de LLM especificamente em comentários de variação FP&A.
- Não encontrei exemplos públicos de narrativas geradas em **português** por fornecedores de EPM.

## 4. Detecção de anomalias em GL/actuals e orçamentos: técnicas e gestão de falso positivo

### Takeaway
Ferramentas comerciais combinam **regras + estatística + ML** num score por lançamento/célula (MindBridge: 32 testes, média ponderada) e gerenciam falso positivo com **estado "resolvido" persistente** e explicabilidade. Ninguém publica taxa de falso positivo. Para um app pequeno, regras + estatística robusta (z-score robusto/MAD, desvio vs. mesmo mês e vs. média móvel, Benford/valores redondos, lançamentos fora de padrão) entregam o grosso do valor.

### Cited Findings
- MindBridge: combina **pontos de controle** de ML, estatística e regras; score do lançamento = **média ponderada** dos resultados; 32 algoritmos; 100% dos lançamentos pontuados (vs. amostragem) — [MindBridge "for Journal Entry Testing" memo (PDF)](https://www.mindbridge.ai/docs/library/MindBridge_for_Journal_Entry_Testing_Memo.pdf); [MindBridge GL analytics](https://www.mindbridge.ai/general-ledger-analytics/)
- Usuários reclamam de "caixa-preta": nem sempre fica claro por que algo foi sinalizado; nenhuma taxa de falso positivo publicada — [G2 reviews MindBridge](https://www.g2.com/products/mindbridge-ai-auditor/reviews)
- Planful Signals: flags em células, usuário **resolve** sinais e a resolução se propaga para aquele valor de GL — [Planful FAQ Predict](https://help.planful.com/faqs-predict); uso em templates e relatórios dinâmicos — [Planful: Signals in templates](https://help.planful.com/docs/how-to-use-predict-signals-in-templates); [em dynamic reports](https://help.planful.com/docs/how-to-use-predict-signals-in-dynamic-reports)
- Oracle IPM Insights detecta anomalias/variações e gera narrativa sobre o conjunto — [Oracle readiness 25.04](https://docs.oracle.com/en/cloud/saas/readiness/epm/2025/epm-apr25/25apr-epm-wn-f36018.htm)
- Gartner 2025: **detecção de erro e anomalia** é o 3º caso de uso de IA mais comum em finanças (**34%**), após gestão de conhecimento (49%) e automação de AP (37%) — [CFO.com sobre Gartner, nov/2025](https://cfo.com/news/cfo-optimism-around-ai-rises-as-adoption-levels-off-gartner-/805868/)
- Gartner (fev/2026) prevê que IA embutida em ERP em nuvem levará a fechamento **30% mais rápido até 2028** (previsão, não fato) — [Gartner PR 24/02/2026](https://gartner.com/en/newsroom/press-releases/2026-02-24-gartner-predicts-embedded-ai-in-cloud-erp-applications-will-drive-a-30-percent-faster-financial-close-by-2028)

### Inferences
- Implementação barata em Postgres (view/materialized view + pg_cron), sem ML:
  - **Real vs. histórico**: para cada CC×classe×mês, z-score robusto = (valor − mediana dos últimos 12–24 meses) / (1,4826·MAD); sinalizar |z| > 3,5 **e** |Δ| > limiar em BRL (materialidade evita ruído de contas pequenas).
  - **Real vs. orçamento**: |Δ%| > X e |Δ| > Y BRL.
  - **Regras de qualidade**: conta com saldo de natureza invertida, mês sem lançamento em conta recorrente (aluguel, folha), lançamento duplicado (mesmo valor/fornecedor/data), valores redondos grandes, lançamento em CC encerrado, câmbio 0 em EUR (o padrão do Finding F3 do próprio projeto).
  - **Orçamento**: célula orçada fora de [p5,p95] histórico × (1+inflação), crescimento > X% vs. real do ano anterior, linha sem comentário acima do limiar.
- Gestão de falso positivo como Planful: tabela `anomalia_flag` com estado (aberta/resolvida/explicada) + motivo + usuário; a flag resolvida não reaparece para a mesma chave/valor; contadores de precisão (quantas flags viraram ajuste) para recalibrar limiares.
- Explicabilidade: cada flag carrega a regra e os números que a dispararam (texto determinístico); o LLM pode apenas resumir a lista.

### Gaps
- Nenhuma fonte com taxa de falso positivo quantificada (MindBridge, Planful, Oracle).
- Não verifiquei documentação técnica do algoritmo do Planful Signals (páginas encontradas são de alto nível).

## 5. Finanças "agênticas": adoção, maturidade e governança segundo Gartner e pesquisas

### Takeaway
Adoção de IA em finanças **estabilizou** (~58–59% em 2024–2025) e o impacto relatado é baixo (7% alto/muito alto); a Gartner em 2026 insiste em **governança antes de ROI** para agentes e aponta "autonomia sem supervisão" como maior risco. Pesquisas de FP&A mostram uso de IA crescendo, mas ML em previsão ainda em ~12%. Agentes estão no pico de hype; uma equipe de 1 pessoa deve usar automação supervisionada, não autônoma.

### Cited Findings
- Gartner 2024: **58%** das funções financeiras usavam IA (vs. 37% em 2023) — [Gartner PR 11/09/2024](https://www.gartner.com/en/newsroom/press-releases/2024-09-11-gartner-survey-shows-58-percent-of-finance-functions-use-ai-in-2024)
- Gartner 2025 (183 líderes, mai–jun/2025): adoção **~59%**, praticamente estável; 2/3 mais otimistas que no ano anterior; casos de uso: gestão de conhecimento 49%, AP 37%, anomalia/erro 34% — [Gartner PR 18/11/2025](https://www.gartner.com/en/newsroom/press-releases/2025-11-18-gartner-survey-shows-finance-ai-adoption-remains-steady-in-2025); [CFO.com](https://cfo.com/news/cfo-optimism-around-ai-rises-as-adoption-levels-off-gartner-/805868/); [CFO Dive](https://www.cfodive.com/news/cfos-ai-adoption-slows-challenges-mount-gartner/805949/)
- Gartner jun/2026: 84% implementaram ou planejam IA, mas **só 7%** relatam impacto alto/muito alto; recomenda roadmaps estruturados — [Gartner PR 08/06/2026](https://www.gartner.com/en/newsroom/press-releases/2026-06-08-gartner-says-cfos-need-structured-finance-ai-roadmaps)
- Gartner mai/2026 (204 líderes, mar/2026): **63%** disseram que a implementação de IA foi mais lenta que o esperado em 2025; "não confundir implantação com criação de valor" — [Gartner PR 28/05/2026](https://www.gartner.com/en/newsroom/press-releases/2026-05-28-gartner-says-cfos-must-stop-mistaking-finance-ai-deployment-for-value-creation) (fetch direto deu 403; dados via snippet de busca)
- Gartner jul/2026: 45% dos CFOs dizem que investimentos em IA pendem para produtividade e 20% para qualidade de decisão — [Gartner PR 20/07/2026](https://www.gartner.com/en/newsroom/press-releases/2026-07-20-gartner-survey-shows-45-percent-of-cfos-say-their-ai-investments-lean-towwards-productivity-while-20-percent-say-these-investments-lean-towards-decision-quality)
- Gartner ago/2026: o primeiro agente de IA do CFO deve ser **piloto de governança, não de ROI**; risco migra do output para o processo inteiro → rastreabilidade essencial — [Gartner Q&A 20/08/2026](https://www.gartner.com/en/newsroom/new/pr-q-a-new-vis-template/2026-08-20-gartner-says-cfos-mus-pilot-governance-first-before-scaling-ai-agents)
- Gartner: maior risco de agentes em finanças é **autonomia sem supervisão** — [Gartner "Agentic AI will transform finance"](https://www.gartner.com/en/articles/agentic-ai-in-finance); Hype Cycle de IA 2026: adoção de agentes mais rápida que o desenvolvimento de controles de identidade/segurança/risco — [Gartner Hype Cycle for AI 2026](https://www.gartner.com/en/articles/hype-cycle-for-artificial-intelligence); Hype Cycle de Agentic AI 2026: "momentum forte sem maturidade correspondente" — [Gartner Hype Cycle for Agentic AI](https://gartner.com/en/articles/hype-cycle-for-agentic-ai)
- Gartner set/2026: CFOs devem ter expectativas realistas de retorno e atacar baixa alfabetização em IA — [Gartner PR 24/09/2026](https://www.gartner.com/en/newsroom/press-releases/2026-09-24-gartner-says-cfos-must-take-a-more-disciplined-approach)
- Previsão Gartner (jul/2025): ≥15% das decisões de trabalho do dia a dia feitas autonomamente por agentes até 2028 (previsão) — via abstract Gartner citado na busca [Gartner documents](https://www.gartner.com/en/documents/6694634) (não verifiquei qual abstract contém exatamente essa frase)
- FP&A Trends 2025: adoção de IA em FP&A de 6% (2024) para 41% (2025), segundo EY citando o paper — [EY "How AI is transforming FP&A" jun/2025 (PDF)](https://www.ey.com/content/dam/ey-unified-site/ey-com/en-gl/services/consulting/documents/ey-gl-how-ai-is-transforming-fpa-06-2025.pdf); FP&A Trends 2026: ML em previsão 12% — [OneStream blog 08/07/2026](https://www.onestream.com/blog/the-readiness-gap-new-10th-annual-fp-and-a-trends-survey-reveals-ai-is-outpacing-fp-and-a-s-foundations/)
- AFP 2025: só ~1/4 da equipe de FP&A usa IA — [AFP FP&A Benchmarking 2025 Technology & Data](https://www.financialprofessionals.org/training-resources/resources/survey-research-economic-data/Details/afp-fpa-benchmarking-survey-report-technology); Drivetrain (258 profissionais, jul/2025): 79% adotaram IA "em algum grau" — [CFO Dive / Drivetrain](https://www.cfodive.com/press-release/20250826-drivetrain-releases-state-of-ai-in-fpa-report/)

### Inferences
- As definições de "adoção" variam muito (6%→41%, 25%, 59%, 79%): o número útil é o de **impacto** (7% alto) e o de **ML em forecasting** (12%) — ambos baixos. Conclusão para a P&F: um bom pipeline determinístico + LLM para texto já coloca o app no grupo de uso real.
- Para uma equipe de 1 pessoa, "agente" deve significar: **lê dados, propõe, nunca grava em dados oficiais nem envia à Áustria sem aprovação**. Isso conversa com as regras do próprio projeto (nada destrutivo sem aprovação; RPCs com gate; Pedro como único admin).
- Rastreabilidade (Gartner) → registrar cada geração: prompt/versão, JSON de entrada (hash), modelo, saída, quem aprovou, quando enviou.

### Gaps
- Fetch direto das páginas Gartner deu 403; números 2026 vêm de snippets/press coverage.
- Não encontrei dados McKinsey/Deloitte específicos de FP&A nesta sessão (fora do orçamento de buscas).

## 6. Caminhos práticos e baratos de implementação (Supabase: Postgres + pg_cron + Edge Functions) e quando NÃO usar ML

### Takeaway
Tudo o que as suites vendem "em segundo plano" para um caso como o da P&F cabe em: **views/RPCs SQL** (variações, materialidade, anomalias, baseline estatístico simples) + **pg_cron** (agenda após fechamento) + **uma Edge Function** que chama a API de um LLM só para redigir texto PT/EN a partir de JSON validado + **e-mail** (rascunho para o controller; envio após aprovação). ML só quando houver muitas séries, histórico estável e um benchmark ingênuo que ele bata de forma medida.

### Cited Findings
- Fornecedores ancoram previsão em histórico de **actuals** e acompanham acurácia ao longo do tempo — [Planful Predict](https://help.planful.com/docs/predict-suite); [Workday AI for FP&A](https://www.workday.com/en-gb/products/adaptive-planning/ai-for-fpa.html)
- Vena Copilot e outros expõem dados via **MCP** a Claude/ChatGPT — padrão de "LLM sobre dados governados" — [Vena blog](https://www.venasolutions.com/blog/best-ai-tools-for-finance)
- Controles recomendados: cálculo fora do LLM, materialidade explícita, saída com schema, validação de números, revisor nomeado — [Sakshi Jain 2025](https://ca-sakshi-jain.github.io/topics/ai-in-finance/2025/10/15/modern-data-stack-fpa); [arXiv 2511.07585](https://arxiv.org/html/2511.07585); [Rework](https://resources.rework.com/libraries/ai-for-finance/ai-accuracy-controls-in-finance)
- Modelos simples para séries curtas; ML ganha com muitas séries agrupadas — [Hyndman 2014](https://www.r-bloggers.com/2014/03/fitting-models-to-short-time-series/); [M5 results](https://statmodeling.stat.columbia.edu/wp-content/uploads/2021/10/M5_accuracy_competition.pdf)

### Inferences
- **Arquitetura mínima sugerida (sem tela nova):**
  1. `v_orc_variacao_mensal` (SQL): real (espelho/balancete) × orçamento da rodada congelada vigente × ano anterior, por CC×classe×mês, BRL e EUR; colunas de materialidade.
  2. `orc_anomalia_flag` (tabela) + função de varredura (SQL) com regras da seção 4; estado resolvido/explicado.
  3. `orc_baseline_sugestao` (tabela): para a próxima rodada, por série, valores de **ingênuo sazonal × inflação**, **média 12m**, **ETS amortecido simples** (implementável em SQL recursivo ou em TS na Edge Function) e o erro histórico (backtest de 12 meses) de cada método; sugere o de menor MASE e mostra-o só como "sugestão" ao lado da premissa (ou no e-mail).
  4. `orc_narrativa` (tabela): mês, idioma, JSON de entrada (hash), modelo, texto, números citados, status (rascunho/aprovado/enviado), aprovador.
  5. **pg_cron** (job mensal após fechamento do balancete, ex.: dia útil N) → chama Edge Function `orc-narrativa-mensal` → monta JSON via RPC → chama LLM (temperatura baixa, saída JSON) → valida números → grava rascunho → e-mail ao controller. Segundo passo, manual: aprovar → envio PT/EN à Áustria.
  6. Custo: uma chamada de LLM por mês por idioma com alguns KB de JSON — custo marginal irrisório frente a licenças de EPM (não levantei preços atuais de API nesta sessão).
- **Guardrails específicos do projeto:** respeitar os crons desligados (não religar espelhos para alimentar isso); checar "prévia vs. fechado" do balancete antes de narrar (o conector do balancete distingue mês que "bate com o balancete" de "prévia"); RPC nova `SECURITY DEFINER` com gate e `revoke ... from anon`; chave da API do LLM como secret da Edge Function; nada enviado à Áustria sem aprovação.
- **Quando NÃO usar ML:**
  - séries com < 24 meses, esparsas (muitos zeros) ou com quebra estrutural recente (reclassificação de conta, novo CC, mudança de política, câmbio);
  - linhas **driver-based** (folha = headcount × salário × encargos; aluguel/contratos; depreciação) — fórmula determinística vence qualquer modelo;
  - quando o modelo não bate o **ingênuo sazonal** em backtest;
  - quando o resultado precisa ser **explicável à matriz** e auditável — use regra/estatística simples e documentada;
  - para cálculo de variação, conversão de moeda ou totais — sempre SQL.
- **Ordem de valor sugerida:** (1) e-mail mensal de variações materiais com narrativa PT/EN (maior ganho de tempo, risco controlável); (2) flags de anomalia em actuals e em células orçadas; (3) sugestão de linha de base na abertura de rodada; (4) só depois, se houver necessidade, um assistente conversacional (Q&A) somente leitura sobre os dados.

### Gaps
- Não levantei preço atual por token de APIs de LLM nem limites de execução/timeouts de Edge Functions do Supabase nesta sessão (verificar em docs atuais antes de implementar).
- Não validei viabilidade de implementar ETS em SQL puro vs. TypeScript na Edge Function; nem verifiquei bibliotecas Deno de previsão.
- Não consultei o schema real do módulo de orçamento do app (rodadas, comentários, câmbio) — a arquitetura acima é genérica e precisa ser confrontada com o schema antes de qualquer prompt de implementação.
