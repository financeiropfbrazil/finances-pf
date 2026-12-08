# Câmbio, intercompany e alocações no orçamento: padrões de automação (P&F Brasil BRL → controladora Áustria EUR)

> Notas de pesquisa em 08/12/2026. Contexto: app de orçamento próprio (Supabase/Postgres, pg_cron, Edge Functions), tudo guardado em BRL, controladora aprova em EUR com uma taxa de planejamento única por rodada (ex.: €1 = R$ 6). Receitas: vendas intercompany de válvulas para a Áustria em EUR, serviços de P&D para a Áustria, recharges de despesas à controladora, bônus do exterior. Realizado vem do Alvo; invoices intercompany estão no Financial Hub (UserInvoice + câmbio por invoice).
> Convenção: "[medido]" = dado obtido chamando a API oficial nesta pesquisa (08/12/2026), com a URL usada.

## 1. Taxa de orçamento × taxa real × taxa de forecast: como as plataformas tratam tipos de taxa, câmbio constante e decomposição preço-volume-câmbio

### Takeaway
Todas as plataformas pesquisadas fazem a mesma coisa de três jeitos: (a) uma **tabela de taxas por cenário/versão** (Budget, Forecast, Actual), (b) um **tipo de taxa por conta**: média para DRE, fechamento para balanço, e (c) uma **versão virtual ou cópia em "câmbio constante"** que recalcula o realizado com a taxa do orçamento para isolar o efeito câmbio. Dá para reproduzir isso no Postgres com uma tabela `fx_taxas_cenario` (cenário × mês × par × tipo) e uma view que converte o mesmo valor em BRL a duas taxas.

### Cited Findings
**SAP Analytics Cloud (SAC)**
- No SAC, a tabela de conversão tem as colunas Moeda de origem, Moeda de destino, Válido a partir de, **Categoria** (ex.: Forecast, ou "Specific" para uma versão de taxa), **Rate Version** (conjunto nomeado de taxas, ex.: "Q2Rate"; linha em branco usa a taxa padrão da categoria) e Taxa. — [SAP Help – Plan with Currency Conversion (2023.9)](https://help.sap.com/doc/00f68c2e08b941f081002fd3691d86a7/2023.9/en-us/e48c776e2c0f4cb09cc8b03aadd0b154.html)
- As rate versions servem para comparar cenários com premissas de câmbio diferentes sem mexer nas taxas usadas pelas outras versões. No exemplo da SAP, o ForecastQ1 fica com as taxas padrão de Forecast, as taxas são copiadas para uma versão "Q2Rate", atualizadas para Q3/Q4 e aplicadas a um novo ForecastQ2. — [SAP Help – Plan with Currency Conversion](https://help.sap.com/doc/00f68c2e08b941f081002fd3691d86a7/2023.9/en-us/e48c776e2c0f4cb09cc8b03aadd0b154.html)
- Limitação do SAC: copiar ou desagregar entre moedas **não converte** (500 USD copiados para uma célula em EUR viram 500 EUR); a conversão exige um passo explícito de conversão na data action. — [SAP Help – Plan with Currency Conversion](https://help.sap.com/doc/00f68c2e08b941f081002fd3691d86a7/2023.9/en-us/e48c776e2c0f4cb09cc8b03aadd0b154.html)
- No SAC o tipo de taxa fica na conta: contas de resultado usam **Average** e contas de balanço usam **Closing**; só esses dois tipos existem, sem tipos personalizados. A categoria liga a taxa a uma versão (Actual, Budget, Planning, Forecast, Rolling Forecast); deixada em branco, a taxa é genérica. — [SAP Learning – Converting Currency](https://learning.sap.com/courses/designing-data-models-and-transforming-data-in-sap-analytics-cloud/translating-currency_dccd5d42-824d-4754-81e4-f237abf69ebb); [SAP Learning – Configuring Currency Conversion](https://learning.sap.com/courses/leveraging-advanced-features-in-sap-analytics-cloud-for-planning/configuring-currency-translation_ce44b7c8-5020-44c0-94b2-b54b68ec5d92) (resumo do resultado de busca, sem leitura integral)
- Câmbio constante no SAC: um blog da comunidade SAP duplica a versão de orçamento, converte a cópia às taxas reais e compara as duas versões. — [SAP Community – currency conversion in SAC planning model](https://blogs.sap.com/2018/06/20/currency-conversion-in-sap-analytics-cloud-planning-model/) (resumo do resultado de busca)

**SAP S/4HANA / Group Reporting**
- Em S/4HANA, o realizado fica na ACDOCA, o plano na **ACDOCP**, e os dois fluem para a tabela de consolidação **ACDOCU**, que guarda dados consolidados de realizado e de plano. — [SAPinsider – Birch, What You Need to Know about Group Reporting in S/4HANA (2023)](https://sapinsider.org/wp-content/uploads/2023/03/Birch_What-You-Need-to-Know-about-Group-Reporting-in-S4-HANA_Vegas2023.pdf)

**Oracle EPM (Planning / PBCS)**
- Os tipos de taxa são **Historical, Average e Ending**, definidos por conta. Average e Ending exigem valor em todos os períodos; Historical usa uma taxa só para todos os períodos. — [Oracle – Exchange Rate Types (Planning Cloud)](https://docs.oracle.com/en/cloud/saas/planning-budgeting-cloud/pfusa/exchange_rate_types.html); [Oracle – Editing Exchange Rate Tables](https://docs.oracle.com/cloud/latest/pbcs_common_si/CSPAG/ed_exchg_rt_tbl.html)
- Dá para criar várias tabelas de câmbio, uma por cenário de negócio, e **cada cenário se associa a uma única tabela**. A tabela tem método Multiply/Divide e suporta moeda de triangulação. — [Oracle – Editing Exchange Rate Tables (11.2)](https://docs.oracle.com/en/applications/enterprise-performance-management/11.2/pstdi/ed_exchg_rt_tbl.html)
- Nas aplicações "simplificadas", as taxas ficam na dimensão Account (FX Rates-Average e FX Rates-Ending), e o formulário "Exchange Rates to Main Currency" é criado automaticamente. No template de conversão, Receita e Despesa usam taxa média; Passivo e PL usam taxa de fechamento. — [Oracle – Using the Currency Conversion Template](https://docs.oracle.com/en/cloud/saas/enterprise-performance-management-common/ecalc/using_the_currency_conversion_template.html); [Oracle – Setting Global Assumptions: Exchange Rates](https://docs.oracle.com/en/cloud/saas/planning-budgeting-cloud/epbca/common_configure_global_assumptions_100xf3ce3944.html)

**Workday Adaptive Planning**
- **Câmbio constante como recurso:** numa versão virtual, a opção "Enable Constant Currency Reporting" aplica a taxa do plano aos períodos com realizado sobreposto, o que remove a variação causada só pela diferença de câmbio entre versões. — [Workday Adaptive – Translated Currencies](https://doc.workday.com/adaptive-planning/en-us/workday-adaptive-planning-documentation/modeling/managing-the-model/currencies/concept--translated-currencies.html)
- **Realizado já convertido na origem ("translated currency for actuals"):** o realizado pode ser carregado já convertido pelo sistema de origem, e então o Adaptive não aplica as próprias taxas. Isso só vale em subversões de actuals. Se um relatório misturar uma versão de plano, ele volta às taxas do Adaptive. — [Workday Adaptive – 2025R2 release notes](https://doc.workday.com/adaptive-planning/en-us/what-s-new/releases/2025r2-release-notes/translated-currencies-for-actuals-versions-.html); [2024R2](https://doc.workday.com/adaptive-planning/en-us/what-s-new/releases/2024r2-release-notes/translated-currencies-for-actuals-versions.html)

**Anaplan**
- Não achei documentação oficial da Anaplan sobre módulos de taxa de orçamento/forecast. Numa resposta da comunidade, a conversão no Anaplan é descrita como "aritmética simples", com relatórios alternando entre moeda local e moeda de reporte. — [Anaplan Community](https://community.anaplan.com/discussion/comment/142217/)
- O datasheet da Anaplan diz que o produto de planejamento e consolidação automatiza eliminações intercompany e conversão de moeda (sem detalhar). — [Anaplan – Financial Planning and Consolidation datasheet](https://anaplan.com//content/dam/anaplan/assets/documents/datasheet/anaplan-financial-planning-and-consolidation-datasheet.pdf)

**Prática de FP&A: qual taxa usar e como decompor**
- A taxa de orçamento é uma taxa fixa para converter os valores projetados em moeda estrangeira, escolhida junto com o orçamento final e atualizada na mesma cadência. — [SVB – Use FX budget rates to improve global FP&A](https://www.svb.com/foreign-exchange-advisory/fx-risk-advisory-for-corporates/use-fx-budget-rates-to-improve-global-fpa/)
- A maioria dos times faz o forecast às taxas correntes e mantém uma versão à taxa de orçamento para comparar, com o FX numa linha própria da análise forecast × orçamento. — [Aleph – Constant currency in FP&A](https://www.getaleph.com/answers/constant-currency-fx-fpa)
- Fórmulas de decomposição (volume e preço avaliados à taxa de orçamento, FX isolado), que somam a variação total:
  - Volume = (unid. real − unid. orçada) × preço orçado × taxa orçada
  - Preço = (preço real − preço orçado) × unid. real × taxa orçada
  - FX = valor real em moeda local × (taxa real − taxa orçada)

  — [Aleph](https://www.getaleph.com/answers/constant-currency-fx-fpa)
- A Corpay define o impacto de FX como (Taxa real − Taxa orçada) × Valor em moeda estrangeira, ou seja, realizado às taxas reais menos realizado às taxas orçadas. — [Corpay – Protect margins using budget rates](https://www.corpay.com/en-GB/resources/blog/how-to-protect-margins-from-fx-risk-using-budget-rates-and-hedging)
- A Umbrex acrescenta o efeito **mix** como resíduo (Total − Preço − Volume). — [Umbrex – Budget vs Actual Revenue Variance](https://umbrex.com/resources/company-analysis/finance/budget-vs-actual-revenue-variance/)
- Volume e preço pela AFP: preço = (preço real − preço orçado) × volume real; volume = (volume real − volume orçado) × preço orçado. — [AFP – What is variance analysis](https://www.financialprofessionals.org/training-resources/resources/articles/details/what-is-variance-analysis)

### Inferences
- **Modelo de dados equivalente no Supabase (padrão Oracle "um cenário ↔ uma tabela" + SAC "rate version"):**
  - `fx_taxa_cenario(cenario_id, competencia date, par text default 'EURBRL', tipo text check in ('media','fechamento'), taxa numeric, origem text, publicado_em)`. Cenários típicos: `ORC-2027-R1` (taxa única 6,00 nos 12 meses), `FC-2027-Q2` (forward/consenso), `REAL` (preenchido pelo cron de PTAX/BCE).
  - A taxa única por rodada é só um caso particular: 12 linhas com o mesmo valor. Isso deixa o modelo pronto para taxas mensais no futuro sem migração.
- **Para a P&F, há dois efeitos câmbio diferentes, e é preciso separá-los:**
  1. **Efeito transacional (em BRL):** a venda de válvulas e os serviços faturados em EUR viram BRL pela taxa do dia da invoice (no Hub há câmbio por invoice). Se o orçamento guarda BRL = EUR × 6,00 e a invoice saiu a 6,25, a receita em BRL sobe sem aumento de volume ou preço.
  2. **Efeito de conversão (BRL → EUR para a controladora):** custos e receitas em BRL divididos pela taxa de reporte.
  - Consequência: se a receita intercompany for planejada em EUR e reportada à Áustria em EUR, ela **não tem efeito câmbio na visão EUR**. O efeito aparece no custo em BRL e na margem. Vale guardar no orçamento, além do BRL, a **moeda original e o valor original** das linhas em EUR (`valor_moeda_original`, `moeda_original`). Sem isso, não dá para recalcular a câmbio constante corretamente.
- **Decomposição em SQL (visão EUR para a controladora)**, para cada linha em BRL com taxa de orçamento `t_b` e taxa real `t_a` (BRL por EUR):
  - `eur_real = brl_real / t_a`; `eur_real_cc = brl_real / t_b` (câmbio constante); `efeito_fx = eur_real − eur_real_cc`. Volume e preço saem de `eur_real_cc − eur_orc`, com quantidades vindas do Alvo/Hub.
- A opção do Workday de **aceitar o realizado já convertido pela origem** casa com o Financial Hub: as invoices intercompany já têm câmbio por invoice. Para essas linhas, dá para usar o EUR "oficial" da invoice em vez de reconverter pela média mensal. É preciso declarar na tela qual das duas taxas está em uso (mesmo princípio LIVRO × ESPELHO do projeto).

### Gaps
- Não obtive a documentação oficial dos tipos de taxa do S/4HANA (ex.: tipo "M" e tipos de planejamento na TCURR) nem da configuração de taxa por versão no Group Reporting. Os resultados de busca só trouxeram KBAs fechadas.
- Não achei documentação oficial da OneStream sobre taxas por cenário (FX Rate Types por cenário) nem da Anaplan sobre módulos de câmbio. Só material de comunidade.

## 2. Fontes automáticas de câmbio: PTAX/BCB (Olinda), BCE, OeNB, média × fim de mês, Focus para forecast

### Takeaway
A **PTAX (BCB/Olinda)** e as **taxas de referência do BCE (Data API SDMX)** são gratuitas, sem chave e consultáveis por HTTP/JSON ou CSV. As duas já trazem séries prontas de **média mensal** e **fim de período** (o BCE as publica diretamente). Testei as duas nesta pesquisa. O **Focus/BCB** só tem expectativa de **R$/US$** ("Câmbio"), sem EUR/BRL: um forecast EUR/BRL precisa ser derivado (USD/BRL do Focus × EUR/USD de outra fonte) ou definido internamente.

### Cited Findings
**BCB, PTAX (API Olinda)**
- Recursos OData: `Moedas`, `CotacaoMoedaDia` (boletins de uma data) e `CotacaoMoedaPeriodo` (boletins de um período), com compra e venda de paridade e cotação. Endpoint base: `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/`. Também há Swagger em `.../swagger-ui3#/`. — [BCB Dados Abertos – Taxas de câmbio, todos os boletins diários](https://dadosabertos.bcb.gov.br/dataset/taxas-de-cambio-todos-os-boletins-diarios)
- Metodologia: desde 01/07/2011, a PTAX é a média aritmética das cotações obtidas em **quatro consultas diárias aos dealers**. O boletim de fechamento é a média dos boletins do dia. A atualização é "algumas vezes ao dia". — [BCB Dados Abertos](https://dadosabertos.bcb.gov.br/dataset/taxas-de-cambio-todos-os-boletins-diarios)
- Licença **ODbL** (Open Database License). A fonte das paridades é a **Refinitiv, exceto USD/BRL**. O BCB não se responsabiliza por erros de paridade, exceto no USD/BRL. — [BCB Dados Abertos](https://dadosabertos.bcb.gov.br/dataset/taxas-de-cambio-todos-os-boletins-diarios)
- **[medido]** Chamada que funciona (EUR, período):
  `GET https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaPeriodo(moeda=@moeda,dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@moeda='EUR'&@dataInicial='12-01-2026'&@dataFinalCotacao='12-05-2026'&$format=json`
  (datas em **MM-DD-AAAA**). Em 01/12/2026 vieram 5 boletins: Abertura 10:08, Intermediários 11:03 / 12:07 / 13:08, **Fechamento 13:08** (horário de Brasília), cada um com `paridadeCompra/Venda`, `cotacaoCompra/Venda`, `dataHoraCotacao` e `tipoBoletim`. Fechamento EUR em 01/12: compra 6,0535 / venda 6,0553. — [API Olinda PTAX](https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/)
- **[medido]** Filtrando `$filter=tipoBoletim eq 'Fechamento'`, novembro/2026 teve 19 fechamentos EUR (feriados de 02/11 e 20/11), com **média da venda = 6,2574** e último fechamento (30/11) com venda = 6,0391. — [API Olinda PTAX](https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/)

**BCE, taxas de referência do euro**
- O BCE publica as taxas de referência por volta das **16:00 CET** em todo dia útil, exceto nos dias de fechamento do TARGET. Elas resultam de uma concertação diária entre bancos centrais. O BRL está entre as moedas publicadas (6,1798 por euro em 07/12/2026). — [ECB – Euro foreign exchange reference rates](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)
- Horário da concertação: a página do BCE diz "por volta de 14:10 CET", enquanto o metadado da série diz "2.15 pm (C.E.T.)" e a documentação do Data Portal diz 14:15 CET. Pequena divergência; na prática, ~14:10–14:15. — [ECB página](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html); [ECB Data Portal – methodology](https://data.ecb.europa.eu/methodology/exchange-rates)
- As taxas são "publicadas apenas para fins de informação", e o uso em transações é desaconselhado. São indicativas: médias de compra e venda, não necessariamente taxas de mercado efetivas. A página remete a um aviso "Disclaimer & Copyright" e não traz licença específica. — [ECB](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html); [ECB Data Portal – exchange rates](https://data.ecb.europa.eu/main-figures/ecb-interest-rates-and-exchange-rates/exchange-rates)
- API: `https://data-api.ecb.europa.eu/service/data/EXR/{FREQ}.{MOEDA}.EUR.SP00.{A|E}` no padrão SDMX 2.1 REST, com saída SDMX-ML ou CSV. O parâmetro `updatedAfter` é o recomendado para atualizações incrementais. Também existem arquivos fixos: `/stats/eurofxref/eurofxref-daily.xml`, `-hist.xml`, `-hist-90d.xml`. — [ECB Data Portal – API data](https://data.ecb.europa.eu/help/api/data); [ECB](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html)
- **[medido]** Resultados obtidos:
  - `EXR.M.BRL.EUR.SP00.A` (**média mensal**): set/26 5,9227; out/26 5,7430; nov/26 **6,2678**.
  - `EXR.M.BRL.EUR.SP00.E` (**fim de período**): set/26 5,9077; out/26 6,0692; nov/26 **6,0563**.
  - `EXR.D.BRL.EUR.SP00.A` (diária): 01/12 6,0606 … 07/12 6,1798.
  - Formato usado: `?lastNObservations=3&format=csvdata`.

  — [ECB Data API](https://data-api.ecb.europa.eu/service/data/EXR/M.BRL.EUR.SP00.A?lastNObservations=3&format=csvdata)

**OeNB / alternativas**
- Não achei API própria da OeNB para câmbio. O WIFO cita a OeNB como fonte das tabelas de taxas de referência do BCE. O Bundesbank republica as taxas do BCE (médias mensais e diárias). A **Frankfurter** (frankfurter.dev) é uma API aberta, sem chave, que agrega taxas de 98 bancos centrais e tem endpoint específico do BCE. — [Frankfurter](https://frankfurter.dev/de/); [Bundesbank – Euro-Referenzkurse der EZB](https://www.bundesbank.de/resource/blob/804114/b769de7d86091738922275d7d600154e/472B63F073F071307366337C94F8C870/ii-euro-referenzkurse-der-ezb-data.pdf); [WIFO](https://www.wifo.ac.at/wp-content/uploads/wtabellen/d/16.11_d_out.pdf)

**Focus (expectativas de mercado), forecast**
- Serviço OData `https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/` com os recursos [medido]: `ExpectativaMercadoMensais` (singular "Expectativa"), `ExpectativasMercadoAnuais`, `ExpectativasMercadoTrimestrais`, `ExpectativasMercadoSelic`, `ExpectativasMercadoInflacao12Meses/24Meses`, variantes `Top5` e `DatasReferencia`. Aceita os parâmetros OData `$format`, `$select`, `$filter`, `$orderby`, `$skip` e `$top`. — [API Olinda Expectativas](https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/); [BCB Dados Abertos – Expectativas de Mercado](https://dadosabertos.bcb.gov.br/dataset/expectativas-mercado/resource/c26059cc-2b28-41c5-a258-88a7c2b664d0)
- **[medido]** O indicador `Câmbio` existe no recurso mensal. Exemplo: Data 2026-12-04, DataReferencia 11/2028, Mediana 5,60, Média 5,5763, 52 respondentes. Campos: Media, Mediana, DesvioPadrao, Minimo, Maximo, numeroRespondentes, baseCalculo (0/1). Nos anuais, os indicadores recentes são Balança comercial, Conta corrente, Câmbio, Dívidas, IGP-M, IPCA (e aberturas), IDP e PIB. **Não há indicador de EUR/BRL.** — [API Olinda Expectativas – ExpectativaMercadoMensais](https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativaMercadoMensais)
- Média mensal × fim de mês: a convenção de mercado é média para contas de resultado e fechamento para balanço (SAC: Average/Closing; Oracle: Average/Ending). — [SAP Learning](https://learning.sap.com/courses/designing-data-models-and-transforming-data-in-sap-analytics-cloud/translating-currency_dccd5d42-824d-4754-81e4-f237abf69ebb); [Oracle – Currency Conversion Template](https://docs.oracle.com/en/cloud/saas/enterprise-performance-management-common/ecalc/using_the_currency_conversion_template.html)

### Inferences
- **PTAX × BCE diferem pouco, mas diferem.** Em nov/26, a média da PTAX venda EUR foi 6,2574 e a média do BCE 6,2678 (~0,17%). No fim do mês, PTAX 6,0391 e BCE 6,0563 (~0,28%). Os horários de corte são diferentes: BCE às ~14:15 CET = ~10:15 BRT; PTAX fechamento ~13:00 BRT. **É preciso escolher UMA fonte por finalidade e gravá-la no registro.** Sugestão:
  - PTAX venda para tudo o que é BRL legal/contábil (o Alvo e a contabilidade brasileira usam PTAX);
  - BCE para comparar com o que a Áustria vê no consolidado (se a controladora converte pelo BCE).
  - A confirmar com a Áustria qual taxa ela usa no realizado.
- **Detalhe da PTAX EUR:** a cotação de fechamento EUR de 01/12 (venda 6,0553) **não** é a média das 4 cotações EUR do dia (≈6,0655). A paridade de fechamento (1,0874) é igual à da última consulta. Isso sugere que a PTAX de moedas que não o USD = PTAX USD (média das 4 consultas) × paridade Refinitiv. A fonte "Refinitiv exceto USDBRL" é coerente com isso. Inferência, não confirmada em documento.
- **Agendamento (pg_cron roda em UTC no Supabase):**
  - PTAX fechamento sai ~13:10 BRT = 16:10 UTC (o Brasil não tem horário de verão).
  - BCE sai ~16:00 CET = 15:00 UTC no inverno, ou 14:00 UTC no horário de verão europeu.
  - **Um único job `30 16 * * 1-5` (UTC) pega os dois.** Um segundo job às 22:00 UTC serve de reconciliação/retentativa, e um job mensal no dia 1 grava médias e fim de mês.
- **Padrão de replicação:**
  - Edge Function `fx-fetch` (Deno): busca a PTAX (`CotacaoMoedaPeriodo` dos últimos 7 dias, `tipoBoletim eq 'Fechamento'`, moedas EUR e USD) e o BCE (`EXR/D.BRL+USD.EUR.SP00.A?updatedAfter=...&format=csvdata`), e faz upsert em `fx_taxa_diaria(fonte, par, data, tipo_boletim, compra, venda, paridade, publicado_em, buscado_em)`, com unique em (fonte, par, data, tipo_boletim).
  - Uma janela móvel de 7 dias tolera feriados e falhas sem lógica de calendário.
  - A view `v_fx_mensal` calcula `avg(venda)` e o valor do último dia útil. Para o BCE, buscar as séries `M...A` e `M...E` diretamente, já que o BCE as publica.
  - Registrar cada execução numa tabela de runs. Falha silenciosa é um risco conhecido no projeto.
- **Forecast EUR/BRL, opções:**
  - (a) taxa de planejamento definida pela controladora (o caso de hoje: 6,00);
  - (b) consenso derivado = Focus `Câmbio` (R$/US$) × uma projeção EUR/USD externa;
  - (c) "última taxa" (média do último mês fechado), o padrão "forecast at current rates" da Aleph.

  A opção (b) exige uma fonte de EUR/USD projetado que não foi encontrada em fonte oficial gratuita.
- O valor do Focus `Câmbio` (~5,6 para 2028) é compatível com R$/US$, já que EUR/BRL ~6,1 ÷ EUR/USD ~1,09 ≈ 5,6. Isso confirma que o indicador é dólar, não euro.

### Gaps
- Não achei documento oficial com os horários exatos das janelas de consulta da PTAX. Os horários acima (≈10h, 11h, 12h, 13h BRT) foram **observados nos dados**.
- Não confirmei se o `Câmbio` do Focus é taxa de fim de período ou média do período. A página de documentação do serviço veio como template vazio.
- Não consegui confirmar o tipo do campo `Data` para filtrar o recurso anual (o filtro com `Data eq '2026-12-04'` deu erro de tipo na API).
- Não achei API própria da OeNB nem termos de uso de reutilização do BCE além do aviso "for information purposes only" e do copyright.
- Não achei fonte oficial gratuita de consenso EUR/USD ou EUR/BRL projetado.

## 3. Intercompany no planejamento: matching/eliminação e consistência vendedor × comprador

### Takeaway
As ferramentas de consolidação tratam o intercompany com **dimensão de parceiro (Intercompany/Trading Partner) + contas marcadas como IC + contas de "plug" + eliminação no primeiro pai comum**. No orçamento, o padrão prático é **um lado lança e o sistema espelha a contrapartida no parceiro** (regra/fórmula). Para a P&F, o equivalente é exportar as linhas IC do orçamento brasileiro (em EUR, com código de parceiro) num formato que a Áustria use como o "lado comprador", e conferir divergências com tolerância.

### Cited Findings
- **OneStream:** o matching e a eliminação usam as dimensões Account, Intercompany e Origin. Cada conta IC precisa estar marcada como intercompany, cada entidade que lança IC também, e cada combinação de matching precisa de uma **conta plug**. Uma grade de eliminação deixa cada parceiro ver os saldos casados entre entidades e em várias moedas. — [OneStream – Easing the headache of intercompany eliminations (2022)](https://www.onestream.com/blog/easing-the-headache-of-intercompany-eliminations/)
- OneStream elimina automaticamente no **primeiro pai comum**, em todas as hierarquias, e grava em `C#Elimination`. — [OneStream Community – formula on IC account](https://community.onestreamsoftware.com/t5/Office-Hours/Question-Can-I-apply-a-formula-to-an-intercompany-account-or/ta-p/1089); [OneStream – Matrix Consolidation](https://documentation.onestream.com/docs/Content/Design%20and%20Reference/Financial%20Model%20Guides/Matrix%20Consolidation.html)
- **Orçamento/forecast na OneStream:** alguns clientes querem que o planejador lance só o recebível ou o pagável e que o sistema gere a contrapartida na entidade parceira, o que se faz com **member formula ou business rule**. É resposta de comunidade, não documentação oficial. — [OneStream Community](https://community.onestreamsoftware.com/t5/Office-Hours/Question-Can-I-apply-a-formula-to-an-intercompany-account-or/ta-p/1089)
- **SAP ICMR:** oferece regras flexíveis de matching e reconciliação e cobre o processo contínuo do matching diário ao fechamento do mês, gerando lançamentos de eliminação no Group Reporting. — [SAP Learning – ICMR Overview](https://learning.sap.com/courses/configuring-the-financial-closing-in-sap-s-4hana/intercompany-matching-and-reconciliation-overview); [SAP Blog – Matching, reconciliation, elimination](https://blogs.sap.com/2020/09/30/matching-reconciliation-elimination/)
- Uma KBA da SAP relata que a função `CONVERT_CURRENCY` numa regra de matching do ICMR não converteu pelo tipo de taxa especificado (método BMM01). Conversão de moeda dentro do matching é um ponto frágil conhecido. — [SAP KBA 3630715 (preview)](https://userapps.support.sap.com/sap/support/knowledge/en/3630715)
- No ICMR, os itens lançados em períodos especiais (13–16) são mapeados para o período 12. — [SAP KBA (preview)](https://userapps.support.sap.com/sap/support/knowledge/en/3761582) (via resumo de busca)
- Há também uma solução de parceiro da SAP específica para **eliminação intercompany no plano** (Speers AG). Isso indica que a eliminação no plano não é nativa em todos os cenários do SAC. — [SAP Store – Speers intercompany plan elimination](https://www.sap.com/norway/products/data-cloud/partners/speers-ag-speers-intercompany-plan-elimination-solution.html)

### Inferences
- **Padrão "um lado lança, o outro espelha" aplicado à P&F:**
  - Todas as linhas de receita IC do orçamento (válvulas, P&D, recharges, bônus do exterior) ganham os campos `parceiro = 'AT-0000017'` (a entidade Áustria no Alvo é `CodigoEntidade=0000017`), `moeda_original = 'EUR'`, `valor_eur` e `tipo_ic` (bens / serviço P&D / recharge / bônus).
  - Uma view `v_orcamento_ic_espelho` gera o "lado comprador" (custo/compra da Áustria) em EUR, para enviar à controladora num pacote de reporting.
  - Como a receita IC é planejada em EUR, o espelho em EUR **não depende da taxa**. Isso elimina a principal fonte de descasamento entre os dois lados (cada lado converter a uma taxa diferente).
- **Matching do realizado (padrão ICMR com tolerância), com dados que o Financial Hub já tem:**
  - Casar realizado IC do Alvo × invoices do Hub pelo `UserInvoice` (chave), comparando valor EUR, data e câmbio.
  - Tolerância absoluta (ex.: €1) e percentual.
  - Divergências viram itens de reconciliação, em vez de serem "corrigidas" automaticamente.
  - Armadilhas já conhecidas no projeto que afetam o matching: câmbio 0 ⇒ `valor_eur = 0` (Finding F3); unicidade de `numero_invoice`.
- O SAP converte o plano IC com regra explícita e há bug conhecido nisso. Para a P&F, é mais seguro **casar em moeda de transação (EUR)** e só depois converter, do que casar valores já convertidos.

### Gaps
- Não achei documentação oficial (OneStream, SAP, Oracle FCC) sobre como manter **plano** do vendedor e do comprador consistentes. Só a resposta de comunidade da OneStream e o parceiro SAP. Oracle FCC (intercompany matching report) não foi pesquisado por falta de orçamento de buscas.

## 4. Alocações e recharges: cálculo automático (cost-plus de P&D para a controladora) e motores de alocação

### Takeaway
Para planejamento, o recharge cost-plus é um **cálculo determinístico** do tipo base de custo (centros de custo de P&D) × (1 + markup) × chave de rateio. Os motores de alocação das ferramentas de EPM fazem exatamente isso por regra. O cuidado específico com câmbio: copiar/alocar entre moedas **não converte sozinho** (aviso explícito da SAP). Do lado de preços de transferência, a nova lei brasileira (Lei 14.596/2023) acabou com as margens fixas e passou a pedir benchmark arm's length. Há um regime simplificado de 5% só para serviços de baixo valor agregado.

### Cited Findings
- Na SAC, operações de cópia, desagregação, **alocação** e data actions que cruzam moedas exibem mensagens e **não convertem valores** sem um passo de conversão. — [SAP Help – Plan with Currency Conversion](https://help.sap.com/doc/00f68c2e08b941f081002fd3691d86a7/2023.9/en-us/e48c776e2c0f4cb09cc8b03aadd0b154.html)
- A **Lei 14.596/2023** adota o princípio arm's length, com as Diretrizes da OCDE como referência supletiva. A IN 2.161/2023 traz cinco métodos: CUP (PIC), Resale Price, **Cost Plus**, TNMM e Profit Split. — [Chambers – Transfer Pricing 2026: Brazil](https://chambers.com/practice-guides/guides/transfer-pricing-2026/brazil/law-and-practice); [PwC – Brazil enacted new TP law](https://www.pwc.com/gx/en/tax/newsletters/pricing-knowledge-network/assets/pwc-tp-brazil-enacted-new-tp-law.pdf)
- A nova lei elimina a abordagem de **margens pré-fixadas** no cost plus e no resale price e exige comparáveis como benchmark. — [Chambers 2026](https://chambers.com/practice-guides/guides/transfer-pricing-2026/brazil/law-and-practice) (via resumo de busca)
- Regime simplificado para **serviços de baixo valor agregado**: markup **mínimo de 5%** quando o prestador é pessoa jurídica no Brasil (máximo de 5% quando o prestador é parte relacionada no exterior), aplicável só a serviços que cumprem critérios específicos e com chave de alocação para ratear o custo. Trecho fragmentário. — [Chambers 2026](https://chambers.com/practice-guides/guides/transfer-pricing-2026/brazil/law-and-practice)
- Multas por descumprimento (art. 35): por exemplo, 5% do valor da transação por informação incorreta ou omitida. — [Chambers 2026](https://chambers.com/practice-guides/guides/transfer-pricing-2026/brazil/law-and-practice)
- Perfil de preços de transferência do Brasil na OCDE, atualizado em jan/2026. — [OECD – TP country profile Brazil](https://www.oecd.org/tax/transfer-pricing/transfer-pricing-country-profile-brazil.pdf)

### Inferences
- **Motor de recharge no Postgres (padrão de alocação por regra):**
  - Tabela `regra_recharge(id, nome, cc_origem[], contas_base[], markup_pct, chave_rateio, parceiro, moeda_fatura, vigencia_de, vigencia_ate, versao_tp_doc)`.
  - Função `fn_calcular_recharge(cenario, competencia)` faz soma da base em BRL × (1 + markup) e converte para EUR pela taxa do cenário. O EUR é a moeda da fatura; o BRL vem pela taxa do cenário.
  - O resultado é gravado em linhas de receita IC **derivadas**, marcadas `origem = 'regra:<id>'`, para recálculo idempotente (delete+insert por cenário/competência/regra).
  - Disparo: trigger de status (rodada "em revisão") ou botão "recalcular". Não precisa de pg_cron, porque é cálculo de plano e não ingestão.
- **Markup como parâmetro versionado, nunca constante no código:**
  - Com a Lei 14.596/2023, o markup de P&D deve vir do estudo de preços de transferência (benchmark), não de um percentual "padrão".
  - P&D normalmente **não** se enquadra como serviço de baixo valor agregado nas Diretrizes da OCDE, então o regime de 5% provavelmente não se aplica. Inferência a confirmar com o assessor tributário.
- **Câmbio no recharge:** a base de custo é BRL e a fatura sai em EUR. A receita realizada em BRL varia com o câmbio da emissão, enquanto a margem planejada (markup) é fixa. Esse descasamento deve aparecer como **efeito FX transacional** na análise de variação, não como desvio de margem.
- "Bônus do exterior" e "recharges de despesas" (repasse sem markup) devem ser regras separadas, com markup 0, para não misturar com serviço cost-plus.

### Gaps
- Não obtive documentação oficial dos motores de alocação (Oracle EPM Allocations, OneStream, Workday Adaptive, Anaplan) dentro do limite de buscas.
- Não confirmei na IN RFB os critérios exatos de "baixo valor agregado" nem se P&D está excluído explicitamente na regra brasileira.

## 5. Brasil: deduções da receita (ICMS, ISS, PIS/COFINS), reforma CBS/IBS 2026–2033 e exportação de serviços

### Takeaway
Para automatizar as deduções no orçamento, o desenho certo é uma **tabela de alíquotas por tributo × período × tipo de operação**, nunca alíquota fixa no código. A reforma muda as alíquotas ano a ano entre 2026 e 2033. Exportação de serviços (P&D para a Áustria) tem desoneração de ISS (critério: resultado no exterior) e de PIS/COFINS (critério: **ingresso de divisas**). Na reforma, a imunidade de exportação de IBS/CBS está nos arts. 79–80 da LC 214/2025, ajustados pela LC 227/2026.

### Cited Findings
- **2026 (ano-teste):** CBS de **0,9%** e IBS de **0,1%** destacados nos documentos fiscais (art. 348 da LC 214/2025), com recolhimento dispensado para quem cumpre as obrigações acessórias. O valor é compensável com o PIS/COFINS devido. — [Conjur (16/07/2026)](https://www.conjur.com.br/2026-jul-16/reforma-tributaria-e-servicos-portuarios-distorcoes-do-ano-teste//?print=1); [Receita Federal – material do curso CFC/RFB (mai/2026)](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/reforma-tributaria-do-consumo/curso/material-de-apoio/curso-cfc-rfb-modulo-1-mombelli_maio-2026-final.pdf)
- **2027:** a CBS entra plenamente e o **PIS/COFINS é extinto**. O IBS fica em 0,1% em 2027–2028. — [Sovos – infográfico (out/2025)](https://sovos.com/pt-br/wp-content/uploads/sites/4/2025/10/Sovos-Infografico-principais-mudancas-da-reforma-tributaria.pdf); [Jornal Opção](https://www.jornalopcao.com.br/ultimas-noticias/reforma-tributaria-comeca-a-mudar-cobranca-de-impostos-sobre-consumo-em-2027-855296/)
- **2029–2032:** ICMS e ISS caem um décimo ao ano, e o IBS sobe na mesma proporção (10%, 20%, 30%, 40% da alíquota cheia). **2033:** ICMS e ISS são extintos e o IVA dual entra em vigor integralmente. — [Sovos](https://sovos.com/pt-br/wp-content/uploads/sites/4/2025/10/Sovos-Infografico-principais-mudancas-da-reforma-tributaria.pdf); [Agência Senado (16/12/2024)](https://www12.senado.leg.br/noticias/materias/2024/12/16/novos-tributos-comecam-a-ser-testados-em-2026-e-transicao-vai-ate-2033)
- Estimativas da alíquota de referência IBS+CBS: entre 26,5% e 28% (uma fonte fala em ~27,97%). Estimativa doutrinária, não alíquota fixada. — [Migalhas – IBS/CBS nas exportações](https://www.migalhas.com.br/depeso/435428/reforma-tributaria-39-ibs-cbs-nas-exportacoes)
- **Exportação na reforma:** a imunidade está no **art. 79 da LC 214/2025**, e o **art. 80** trata de serviços e bens imateriais. A **LC 227/2026** incluiu o §1º-A no art. 80, que define "consumo no exterior". — [Migalhas – Exportação de serviços na reforma](https://www.migalhas.com.br/depeso/457639/exportacao-de-servicos-na-reforma-tributaria); [EY – Alerta LC 214/LC 227 (02/02/2026)](https://www.ey.com/content/dam/ey-unified-site/ey-com/pt-br/campaigns/tax/documents/ey-brasil-alert-lc214-lc227-02-02-2026.pdf); [LC 214/2025 – Planalto](https://planalto.gov.br/ccivil_03/LEIS/LCP/Lcp214.htm)
- Material da Receita sobre a CBS no comércio exterior (curso CFC/RFB, 26/05/2026). — [Receita Federal – CBS no comércio exterior](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/reforma-tributaria-do-consumo/curso/material-de-apoio/cbs-no-comercio-exterior-curso-cfc-rfb-26-05-2026.pdf)
- Divergência doutrinária: um autor sustenta que a desoneração seria tecnicamente isenção, não imunidade, por ter sido criada por lei complementar. — [Migalhas (2025)](https://www.migalhas.com.br/depeso/435428/reforma-tributaria-39-ibs-cbs-nas-exportacoes)
- **ISS hoje (até 2032):** é **não incidência** na exportação de serviços (LC 116/2003, art. 2º, I) quando o resultado se verifica no exterior. O serviço com resultado no Brasil é tributado mesmo se pago por residente no exterior (parágrafo único). A LC 116 **não** exige ingresso de divisas. Há relatos de municípios interpretando de forma restritiva. — [Conjur – ISS não incide na exportação de serviços](https://www.conjur.com.br/2013-jul-31/consultor-tributario-iss-nao-incide-exportacao-servicos//?print=1); [Demarest – Conceito de exportação de serviços na reforma (ago/2025)](https://www.demarest.com.br/wp-content/uploads/2025/08/A-evolucao-do-conceito-de-exportacao-de-servicos-na-reforma-tributaria.pdf)
- **PIS/COFINS hoje (até 2026):** a isenção na exportação de serviços exige que o pagamento represente **ingresso de divisas** (Lei 10.833/2003, art. 6º, II; Lei 10.637/2002, art. 5º, II). Ver Solução de Consulta COSIT nº 160/2024. — [Normas Legais – SC COSIT 160/2024](https://www.normaslegais.com.br/legislacao/solucao-de-consulta-cosit-160-2024.htm); [Legisweb](https://www.legisweb.com.br/noticia/?id=17651)

### Inferences
- **Tabela de alíquotas por período:** `tributo_aliquota(tributo, uf_municipio, tipo_operacao, vigencia_de, vigencia_ate, aliquota, fonte_legal)`, com `tipo_operacao` em (venda_mercado_interno, exportacao_bens, exportacao_servicos, ic_servico_pd, recharge…).
  - Uma função `fn_deducoes(linha_orcamento)` faz join por competência × tipo.
  - Para orçamento 2027+, a linha de PIS/COFINS some e entra a CBS. De 2029 em diante, os fatores de transição de ICMS/ISS (90%…60%) e de IBS entram como linhas por ano.
  - Mudança de lei vira **nova linha com vigência**, e o histórico fica preservado. É o mesmo princípio de "nunca alterar prompt registrado": não sobrescrever.
- **Para as receitas da P&F com a Áustria:**
  - Venda de válvulas para a Áustria = exportação de bens. A imunidade constitucional de ICMS/IPI na exportação **não foi verificada nesta pesquisa** (ver Gaps), mas é a premissa usual.
  - Serviços de P&D faturados à Áustria com pagamento em divisas: tendem a ter dedução zero de ISS e PIS/COFINS hoje, e de IBS/CBS no novo regime, **desde que** atendidos o critério de resultado no exterior (ISS) e o de ingresso de divisas (PIS/COFINS), além do conceito de "consumo no exterior" do art. 80 §1º-A.
  - Recomenda-se um flag por linha, `desonerada_exportacao` com fundamento, validado pelo tributário, em vez de supor exportação automaticamente.
- **Regra de ingresso de divisas:** recharges liquidados por **encontro de contas** (compensação) em vez de remessa podem perder a isenção de PIS/COFINS. Vale guardar no orçamento a forma de liquidação prevista. Inferência a confirmar com o assessor.

### Gaps
- Não verifiquei em fonte primária a imunidade de ICMS/IPI na exportação de bens (CF art. 155 §2º X "a" / art. 153 §3º III), nem o tratamento de bônus recebidos do exterior (natureza de receita, incidência de PIS/COFINS) e de reembolso/recharge de despesas (receita × recuperação de custo).
- Não confirmei se o destaque-teste 0,9%/0,1% de 2026 se aplica a operações de exportação.
- Não pesquisei como ERPs/ferramentas de planejamento brasileiros (ex.: TOTVS, Senior, o próprio Alvo/Riosoft) parametrizam tabelas de alíquota da reforma. A Senior tem material sobre o cronograma, mas não foi lido.
- As alíquotas de referência definitivas de IBS/CBS ainda não estão fixadas nas fontes encontradas, só há estimativas.
