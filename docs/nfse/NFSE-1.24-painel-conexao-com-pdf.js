// Lançar NFS-e da Conexão Aduanas COM o PDF, pelo console do Financial Hub (rota /nfse-console do erp-proxy, v6).
// Cole na aba do Hub (finance-pf.lovable.app), logado. Abre um painel: escolha os PDFs da pasta LANÇAR; o painel lê
// número e dica do nome do arquivo, busca a nota no Hub (emissão, valor, chave, cancelada/substituída) e mostra a prévia.
// Grava só com o seu OK, uma nota por vez; o gateway confere de novo no Alvo antes de cada gravação.
(async () => {
  const GATEWAY = 'https://erp-proxy.onrender.com';
  const SUPABASE = 'https://hbtggrbauguukewiknew.supabase.co';
  const APIKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhidGdncmJhdWd1dWtld2lrbmV3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ4OTk5NTMsImV4cCI6MjA5MDQ3NTk1M30.zC8QizNyFYndr7wLObdcAR_OkYJkkbVVCPfJunnEvrY'; // chave pública (anon) do Hub, a mesma do src/integrations/supabase/client.ts
  const FORN = { cnpj: '20530541000139', entidade: '0001982', nome: 'CONEXAO ADUANAS LTDA', cidade: 'BELO HORIZONTE', uf: 'MG' };
  // Gabarito por dica do nome do arquivo (decisão do Pedro, 17/12/2026: igual à NF 800, MovEstq 23301).
  const GABARITOS = {
    'MP ALMOX': { classe: '11.08', cc: '00010.00002.00007.00002', produto: '002.006', nomeProduto: 'DESPESAS DESEMBARAÇO', natureza: '2.933' },
    // igual à NF 672 "INS - ALMOX" (MovEstq 20936, lançada pelo FISCAL em 30/09), conferida pelo Pedro em 17/12/2026
    'INS ALMOX': { classe: '11.08', cc: '00010.00002.00007.00002', produto: '002.006', nomeProduto: 'DESPESAS DESEMBARAÇO', natureza: '2.933' },
  };
  const BASE_BRUTA = {"CodigoEmpresaFilial":"1.01","Chave":0,"CodigoTipoLanc":"E0000091","DataMovimento":"2026-12-17T00:00:00-03:00","DataEntrada":"2026-12-17T00:00:00-03:00","DataEmissao":"2026-12-01T00:00:00-03:00","CodigoEmpresaFilialDocumento":"1.01","Especie":"NFS-e","EspecieSelectBox":"NFS-e","Serie":"1","SerieSelectBox":"1","Numero":"807","NumeroDocumentoReferencia":"807","CodigoEntidade":"0001982","NomeEntidade":"CONEXAO ADUANAS LTDA","CPFCNPJEntidade":"20530541000139","ValorServico":1621,"ValorTotalServico":1621,"ValorDocumento":1621,"ValorLiberado":1621,"ValorOriginal":1621,"ValorLiquidoDocumento":1621,"CodigoCondPag":"0000004","CodigoTipoPagRec":"0000008","CodigoIndEconomicoDocumento":"0000001","ValorCambioDocumento":1,"IntegraFiscal":"Sim","IntegradoFinanceiro":"Sim","RateioAutomaticoDespesasDiversas":"Sim","ControlaEstoque":"Não","RefazParcelas":"Não","Origem":"Estoque","OrigemModulo":"Estoque","Operacao":"Entrada","ModalidadeFrete":"Sem Frete","Observacao":"[Pedro via console do Hub 17/12/2026]","TipoLancamento":"Compra","EspecieLancamento":"Consumo","OperacaoLancamento":"Entrada","TipoCompra":1,"TipoLancamentoIntegraFinanceiro":1,"Chamou":"DataVencimento","ChamouClasse":"Servico","IcmsMovEstqChildList":[{"CodigoEmpresaFilial":"","Chave":1,"PercentualICMS":0}],"ItemMovEstqChildList":[{"CodigoEmpresaFilial":"1.01","Sequencia":0,"CodigoProduto":"002.006","NomeProduto":"DESPESAS DESEMBARAÇO","DataMovimento":"2026-12-17T00:00:00-03:00","CodigoTipoLanc":"E0000091","CodigoNatOperacao":"2.933","QuantidadeProdUnidMedPrincipal":1,"Quantidade2":1,"ValorUnitario":1621,"ValorProduto":1621,"CodigoProdUnidMed":"UNID","CodigoProdUnidMedValor":"UNID","PosicaoProdUnidMed":1,"PosicaoProdUnidMedValor":1,"ItemServico":"Sim","ControlaEstoque":"Não","CodigoTributA":"0","CodigoTributB":"40","CodigoClasFiscal":"0000002","CodigoEntidade":"0001982","TipoConfigTributPIS":"PIS","TipoConfigTributCOFINS":"COFINS","CodigoConfigTributIPI":null,"CodigoConfigTributPIS":"55","CodigoConfigTributCOFINS":"55","ChaveMovEstq":0,"Peso":1,"DesmembramentoSequenciaParcelaItemContratoOrcam":0,"CodigoEmpresaFilialContratoOrcam":"1.01","QuantidadePatrimonio":1,"CodigoSitTributariaIBSCBS":"","ItemMovEstqUserFieldsObject":{},"ItemValorCompararClasseReceitaDespesa":1621,"BasePIS":1621,"PercentualPIS":1.65,"ValorPIS":26.75,"BaseCOFINS":1621,"PercentualCOFINS":7.6,"ValorCOFINS":123.2,"BasePISReduzida":1621,"BaseCOFINSReduzida":1621,"BasePISRecuperado":1621,"BaseCOFINSRecuperado":1621,"DeduzICMSISSBasePISCOFINS":"Sim","BaseCustoMedio":1621,"CustoUnitario":1621,"TipoLancOperacao":"Entrada","TipoLancTipo":"Compra","TipoLancEspecie":"Consumo"}],"MovEstqClasseRecDespChildList":[{"CodigoEmpresaFilial":"1.01","CodigoClasseRecDesp":"11.08","Valor":1621,"Percentual":100,"ExcluiCentroControleValorZero":"Sim","ChaveMovEstq":1,"RateioMovEstqChildList":[{"CodigoEmpresaFilial":"1.01","CodigoClasseRecDesp":"11.08","CodigoCentroCtrl":"00010.00002.00007.00002","Valor":1621,"Percentual":100,"ChaveMovEstq":1}]}],"ParcPagMovEstqChildList":[{"CodigoEmpresaFilial":"1.01","Sequencia":1,"EspecieDocumento":"NFS-e","SerieDocumento":"1","NumeroDuplicata":"807/1-1","DataEmissao":"2026-12-01T00:00:00-03:00","ValorParcela":1621,"DataVencimento":"2026-12-17T00:00:00-03:00","DataProrrogacao":"2026-12-17T00:00:00-03:00","CodigoTipoCobranca":"0000015","ChaveMovEstq":1}],"MovEstqArquivoChildList":[],"IPIInclusoBaseICMS":"Não","SiglaPaisEntidade":"BRA","NomeCidadeEntidade":"BELO HORIZONTE","SiglaUnidFederacaoEntidade":"MG","ValorCompararClasseReceitaDespesa":1621,"ValorCompoeFinanceiro":1621,"ValorTotalParcelas":1621,"CodigoCondPagAnterior":"0000004","CasasDecimaisValorUnitario":5,"DeduzISSValorTotal":"Não","DeduzINSSValorTotal":"Não","DeduzIRRFValorTotal":"Não","DeduzPISProdutoValorTotal":"Não","DeduzCOFINSProdutoValorTotal":"Não","TipoFormulario":"Normal","ChaveAcessoNFe":null,"SiglaPaisEmpresa":"BRA","SiglaUnidFederacaoEmpresa":"SP","ZerouImpostos":false,"RecalcularImpostos":false,"CodigoLocArmazLancamento":null,"IndustrializacaoConjunta":false,"Importacao":false,"CodigoEntidadeEmpresaFilial":"0000002","InscricaoSuframaEmpresa":null,"ZonaFrancaEmpresa":"Não","DiferencaMaiorDesconto":0,"ValorFatorICMSST":0,"LiberaST":"Não","CalculaRateioClasseRecDesp":"Não","TipoDevolucao":0,"TipoRetorno":0,"TipoComplemento":0,"TipoTransferencia":0,"TipoVenda":0,"TipoRemessa":0,"EspecieImportacao":0,"EspecieFrete":0,"EspeciePreco":0,"TipoLancamentoIntegraCompras":1,"TipoLancamentoIntegraContratoOrcamentario":0,"TipoLancamentoIntegraContrato":0,"TipoLancamentoNecessitaCentroControle":1,"TipoLancamentoRepasseTerceiros":0,"TipoLancamentoGeraControleEstoqueTerceiros":0,"TipoLancamentoGeraControleEstoque":0,"TipoLancamentoIntegraProjeto":0,"TipoLancamentoIntegraSC":0,"TipoLancamentoIntregraExecucaoOrcamentaria":0,"TipoLancamentoRelacionaMovimentoEstoqueOrdemServico":0,"DataMovimentoAnterior":null,"ValorDocumentoAnterior":-1,"TipoOrdemContrato":"","ChaveMovimentacaoCusto":false,"IsSuppressVerificationOfRulesAndIntegration":false,"ConfiguracaoAlteraMovEstqLaudoConcluido":false,"ExisteFinanceiroRealizado":0,"ChaveTransferenciaEntreEmpresa":false,"DeletarClasseMovEstq":false,"UploadIdentify":"","BasePIS":1621,"ValorPIS":26.75,"BaseCOFINS":1621,"ValorCOFINS":123.2};
  // A cópia do chat às vezes enfia caracteres invisíveis em textos longos sem espaço (foi o erro "non ISO-8859-1" de
  // 17/12). Limpa tudo e confere a impressão digital do molde antes de usar.
  const INVISIVEIS = /[\u00AD\u200B-\u200F\u2028\u2029\u2060\uFEFF]/g;
  const digital = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}:${h}`; };
  const BASE = JSON.parse(JSON.stringify(BASE_BRUTA).replace(INVISIVEIS, ''));
  const CHAVE_HUB = APIKEY.replace(/[^\x21-\x7E]/g, '');
  const ascii = s => String(s ?? '').replace(/[^\x21-\x7E]/g, '');

  // ── núcleo (sem tela) ─────────────────────────────────────────────
  const semAcento = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const lerNome = nome => {
    const m = /NFS-?E\s*-?\s*0*(\d{1,9})\s*(?:-\s*)?(.*?)\.pdf$/i.exec(semAcento(String(nome)));
    if (!m) return null;
    return { numero: m[1], dica: m[2].toUpperCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim() };
  };
  const imposto = (centavos, bp) => Math.floor((centavos * bp + 5000) / 10000) / 100; // meio para cima, em inteiros
  const hojeLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const guid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
  function montar(n, hoje, id) {
    const o = JSON.parse(JSON.stringify(BASE)), g = GABARITOS[n.dica], v = n.valor, c = Math.round(v * 100);
    const pis = imposto(c, 165), cofins = imposto(c, 760), em = `${n.emissao}T00:00:00-03:00`, dia = `${hoje}T00:00:00-03:00`;
    Object.assign(o, { Numero: n.numero, NumeroDocumentoReferencia: n.numero, DataEmissao: em, DataMovimento: dia, DataEntrada: dia,
      ChaveAcessoNFe: n.chave, Observacao: '', ValorPIS: pis, ValorCOFINS: cofins,
      CodigoEntidade: FORN.entidade, NomeEntidade: FORN.nome, CPFCNPJEntidade: FORN.cnpj, NomeCidadeEntidade: FORN.cidade, SiglaUnidFederacaoEntidade: FORN.uf });
    for (const k of ['ValorServico', 'ValorTotalServico', 'ValorDocumento', 'ValorLiberado', 'ValorOriginal', 'ValorLiquidoDocumento', 'ValorCompararClasseReceitaDespesa', 'ValorCompoeFinanceiro', 'ValorTotalParcelas', 'BasePIS', 'BaseCOFINS']) o[k] = v;
    const it = o.ItemMovEstqChildList[0];
    for (const k of ['ValorUnitario', 'ValorProduto', 'ItemValorCompararClasseReceitaDespesa', 'BasePIS', 'BaseCOFINS', 'BasePISReduzida', 'BaseCOFINSReduzida', 'BasePISRecuperado', 'BaseCOFINSRecuperado', 'BaseCustoMedio', 'CustoUnitario']) it[k] = v;
    Object.assign(it, { ValorPIS: pis, ValorCOFINS: cofins, DataMovimento: dia, CodigoProduto: g.produto, NomeProduto: g.nomeProduto, CodigoNatOperacao: g.natureza, CodigoEntidade: FORN.entidade });
    const cl = o.MovEstqClasseRecDespChildList[0];
    Object.assign(cl, { CodigoClasseRecDesp: g.classe, Valor: v });
    Object.assign(cl.RateioMovEstqChildList[0], { CodigoClasseRecDesp: g.classe, CodigoCentroCtrl: g.cc, Valor: v });
    Object.assign(o.ParcPagMovEstqChildList[0], { NumeroDuplicata: `${n.numero}/1-1`, DataEmissao: em, ValorParcela: v, DataVencimento: dia, DataProrrogacao: dia });
    o.MovEstqArquivoChildList = [{ CodigoEmpresaFilial: -1, ChaveMovEstq: -1, Sequencia: -1, Arquivo: null, UploadIdentify: id, Principal: 'Sim' }];
    o.filesToUpload = [{ key: `${id}#Arquivo`, file: {} }];
    return o;
  }
  function confere(m, o) {
    const it = (m?.ItemMovEstqChildList || [])[0], cl = (m?.MovEstqClasseRecDespChildList || []), p = (m?.ParcPagMovEstqChildList || []);
    const r = cl[0]?.RateioMovEstqChildList || [];
    return !!m && m.Numero === o.Numero && m.CodigoEntidade === o.CodigoEntidade && Number(m.ValorDocumento) === o.ValorDocumento
      && String(m.DataEmissao).slice(0, 10) === o.DataEmissao.slice(0, 10)
      && (m.ItemMovEstqChildList || []).length === 1 && it.CodigoProduto === o.ItemMovEstqChildList[0].CodigoProduto
      && Number(it.ValorProduto) === o.ValorDocumento && Number(it.ValorPIS) === o.ValorPIS && Number(it.ValorCOFINS) === o.ValorCOFINS
      && cl.length === 1 && cl[0].CodigoClasseRecDesp === o.MovEstqClasseRecDespChildList[0].CodigoClasseRecDesp
      && r.length === 1 && r[0].CodigoCentroCtrl === o.MovEstqClasseRecDespChildList[0].RateioMovEstqChildList[0].CodigoCentroCtrl && Number(r[0].Percentual) === 100
      && p.length === 1 && Number(p[0].ValorParcela) === o.ValorDocumento && String(p[0].DataVencimento).slice(0, 10) === o.ParcPagMovEstqChildList[0].DataVencimento.slice(0, 10)
      && (m.MovEstqArquivoChildList || []).length >= 1;
  }

  // ── sessão, Hub e gateway ─────────────────────────────────────────
  function jwtNow() {
    for (const store of [localStorage, sessionStorage]) {
      const keys = Object.keys(store).filter(k => k.startsWith('sb-') && k.includes('auth-token'));
      if (!keys.length) continue;
      const inteira = keys.find(k => !/\.\d+$/.test(k));
      const fatias = keys.filter(k => /\.\d+$/.test(k)).sort((a, b) => Number(a.split('.').pop()) - Number(b.split('.').pop()));
      let raw = inteira ? store.getItem(inteira) : null;
      if (!raw && fatias.length) raw = fatias.map(k => store.getItem(k)).join('');
      if (!raw) continue;
      if (raw.startsWith('base64-')) { const bin = atob(raw.slice(7)); raw = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
      let s = null; try { s = JSON.parse(raw); } catch (e) { s = raw; }
      const t = (typeof s === 'string' && s.split('.').length === 3) ? s : (s?.access_token ?? s?.currentSession?.access_token ?? null);
      if (t) return t;
    }
    return null;
  }
  const claims = () => { const t = jwtNow(); return t ? JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) : null; };
  async function rpc(nome, params) {
    const r = await fetch(`${SUPABASE}/rest/v1/rpc/${nome}`, { method: 'POST', headers: { apikey: CHAVE_HUB, Authorization: `Bearer ${ascii(jwtNow())}`, 'Content-Type': 'application/json' }, body: JSON.stringify(params) });
    if (!r.ok) throw new Error(`Hub ${nome}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    return r.json();
  }
  async function gateway(caminho, body) {
    const r = await fetch(`${GATEWAY}${caminho}`, { method: 'POST', headers: body instanceof FormData ? { Authorization: `Bearer ${ascii(jwtNow())}` } : { Authorization: `Bearer ${ascii(jwtNow())}`, 'Content-Type': 'application/json' }, body: body instanceof FormData ? body : JSON.stringify(body || {}) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
    return { http: r.status, j, txt };
  }
  async function notasDoHub(numeros) {
    const ate = hojeLocal(), d = new Date(); d.setDate(d.getDate() - 200);
    const de = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const achadas = {};
    for (let off = 0; ; off += 1000) {
      const r = await rpc('nfse_recebidas_listar', { p_de: de, p_ate: ate, p_limit: 1000, p_offset: off });
      for (const x of r.itens || []) if (x.prestador_doc === FORN.cnpj && numeros.includes(String(Number(x.numero)))) (achadas[String(Number(x.numero))] ||= []).push(x);
      if (!r.itens || r.itens.length < 1000) break;
    }
    return achadas;
  }

  // ── painel ────────────────────────────────────────────────────────
  if (digital(JSON.stringify(BASE)) !== '5245:1038067224' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(CHAVE_HUB) || digital(CHAVE_HUB) !== '208:1775758091') {
    return console.error('COMANDO CORROMPIDO NA CÓPIA: copie de novo a partir do ARQUIVO lancar-conexao-com-pdf.js (não do chat). Nada foi enviado.');
  }
  if (!/finance-pf\.lovable\.app$/.test(location.hostname)) return console.error(`ABA ERRADA: você está em ${location.hostname}. Cole na aba do Financial Hub.`);
  if (!jwtNow()) return console.error('SEM SESSÃO: F5 no Hub, logue e cole de novo.');
  document.getElementById('painel-nfse-conexao')?.remove();
  const P = document.createElement('div');
  P.id = 'painel-nfse-conexao';
  P.style.cssText = 'position:fixed;top:12px;right:12px;width:560px;max-height:86vh;overflow:auto;z-index:2147483647;background:#fff;color:#111;border:2px solid #0b5;border-radius:10px;padding:14px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.3)';
  P.innerHTML = `<b style="font-size:15px">Lançar NFS-e da Conexão com o PDF</b> <button data-x style="float:right">Fechar</button>
    <div data-status style="margin:8px 0;color:#555">Conferindo a rota do gateway…</div>
    <input data-arquivos type="file" multiple accept="application/pdf,.pdf" disabled style="margin:6px 0">
    <div data-previa></div>
    <button data-gravar disabled style="margin-top:10px;padding:6px 14px;font-weight:bold">Gravar</button>
    <div data-log style="margin-top:10px;white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:12px"></div>`;
  document.body.appendChild(P);
  const $ = s => P.querySelector(s);
  const status = (t, cor = '#555') => { $('[data-status]').textContent = t; $('[data-status]').style.color = cor; };
  const log = (t, cor) => { const d = document.createElement('div'); d.textContent = t; if (cor) d.style.color = cor; $('[data-log]').appendChild(d); console.log(t); };
  $('[data-x]').onclick = () => P.remove();

  const saude = await gateway('/nfse-console/saude');
  if (saude.http !== 200 || !saude.j?.ok) {
    const id = claims()?.sub ?? '?';
    const motivo = saude.j?.resultado === 'nao_autorizado' ? `seu usuário não está liberado. Ponha este id na env NFSE_CONSOLE_USUARIOS do Render: ${id}`
      : saude.j?.resultado === 'rota_desligada' ? `rota desligada. Ponha na env NFSE_CONSOLE_USUARIOS do Render o seu id: ${id}`
        : saude.http === 404 ? 'o gateway ainda não tem a rota /nfse-console (falta publicar a v6 no Render)' : `HTTP ${saude.http}: ${saude.txt.slice(0, 200)}`;
    return status(`Rota indisponível — ${motivo}`, '#b00');
  }
  if (!saude.j.entidades_sem_pedido?.some(e => e.codigo === FORN.entidade)) return status('O gateway não libera a Conexão (0001982) para lançamento sem pedido.', '#b00');
  status(`Rota ok (${saude.j.versao}). Escolha os PDFs da Conexão na pasta LANÇAR.`, '#070');
  $('[data-arquivos]').disabled = false;

  let prontas = [];
  $('[data-arquivos]').onchange = async ev => {
    prontas = []; $('[data-gravar]').disabled = true; $('[data-previa]').innerHTML = ''; $('[data-log]').innerHTML = '';
    const arquivos = [...ev.target.files];
    if (!arquivos.length) return;
    status('Buscando as notas no Hub…');
    const lidas = arquivos.map(f => ({ f, l: lerNome(f.name) }));
    const numeros = [...new Set(lidas.filter(x => x.l).map(x => x.l.numero))];
    let hub = {};
    try { hub = await notasDoHub(numeros); } catch (e) { return status(`Não consegui ler o Hub: ${e.message}`, '#b00'); }
    const hoje = hojeLocal(), linhas = [], vistas = new Set();
    for (const { f, l } of lidas) {
      const fora = motivo => linhas.push({ arquivo: f.name, numero: l?.numero ?? '?', situacao: `FORA: ${motivo}` });
      if (!l) { fora('nome sem "NFSE <número>"'); continue; }
      if (vistas.has(l.numero)) { fora('número repetido na seleção'); continue; }
      vistas.add(l.numero);
      if (f.size > 10 * 1024 * 1024) { fora('PDF maior que 10 MB'); continue; }
      if (!GABARITOS[l.dica]) { fora(`dica "${l.dica || '(vazia)'}" sem gabarito (só ${Object.keys(GABARITOS).join(', ')})`); continue; }
      const h = hub[l.numero] || [];
      if (h.length !== 1) { fora(h.length ? 'mais de uma nota com esse número no Hub' : 'nota não encontrada no Hub (últimos 200 dias)'); continue; }
      const x = h[0];
      if (x.situacao_fisco !== 'normal' || x.cancelada_em) { fora(`nota ${x.situacao_fisco} no fisco`); continue; }
      if (String(x.situacao_alvo).startsWith('lancada')) { fora(`Hub diz já lançada no Alvo (${x.situacao_alvo})`); continue; }
      if (!/^\d{50}$/.test(String(x.chave_acesso))) { fora('chave de acesso fora do padrão (50 dígitos)'); continue; }
      const valor = Number(x.valor_servico);
      if (!(valor > 0) || Number(x.valor_liquido) !== valor) { fora(`valor líquido ${x.valor_liquido} diferente do serviço ${x.valor_servico} (retenção?)`); continue; }
      if (Math.round(valor * 100) === 80000) { fora('R$ 800,00 é PIX 30 dias — fora deste gabarito'); continue; }
      let xml = null; try { xml = await rpc('nfse_recebida_xml', { p_chave: x.chave_acesso }); } catch (e) { fora(`não consegui ler o XML: ${e.message}`); continue; }
      if (typeof xml !== 'string' || !xml.includes(FORN.cnpj)) { fora('XML não lido no Hub'); continue; }
      if (/<chSubstda>/i.test(xml)) { fora('esta nota SUBSTITUI outra — lance à mão (trocar a anterior)'); continue; }
      if (localStorage.getItem(`lancamento-nfse-conexao-${l.numero}`)) { fora(`já enviada deste navegador em ${localStorage.getItem(`lancamento-nfse-conexao-${l.numero}`)}`); continue; }
      const nota = { numero: l.numero, dica: l.dica, emissao: String(x.data_emissao).slice(0, 10), valor, chave: x.chave_acesso, arquivo: f };
      const id = guid(), obj = montar(nota, hoje, id);
      prontas.push({ nota, id, obj });
      linhas.push({ arquivo: f.name, numero: l.numero, situacao: `PRONTA · emissão ${nota.emissao.split('-').reverse().join('/')} · R$ ${valor.toFixed(2).replace('.', ',')} · PIS ${obj.ValorPIS.toFixed(2)} COFINS ${obj.ValorCOFINS.toFixed(2)} · ${GABARITOS[l.dica].classe} × ${GABARITOS[l.dica].cc}` });
    }
    $('[data-previa]').innerHTML = '<table style="width:100%;border-collapse:collapse"></table>';
    for (const r of linhas) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td style="border-top:1px solid #ddd;padding:3px 4px;vertical-align:top"></td><td style="border-top:1px solid #ddd;padding:3px 4px"></td>';
      tr.children[0].textContent = r.numero; tr.children[1].textContent = r.situacao;
      tr.children[1].style.color = r.situacao.startsWith('PRONTA') ? '#070' : '#b00';
      $('[data-previa] table').appendChild(tr);
    }
    console.table(linhas);
    const total = prontas.reduce((s, p) => s + p.nota.valor, 0);
    status(prontas.length ? `${prontas.length} pronta(s), total R$ ${total.toFixed(2).replace('.', ',')}. Confira e clique em Gravar.` : 'Nenhuma nota pronta.', prontas.length ? '#070' : '#b00');
    $('[data-gravar]').textContent = `Gravar ${prontas.length} nota(s) com o PDF`;
    $('[data-gravar]').disabled = !prontas.length;
  };

  const bloqueado = () => { const m = new Date().getMinutes(); return m <= 2 || (m >= 17 && m <= 24) || (m >= 33 && m <= 45); };
  const dorme = ms => new Promise(r => setTimeout(r, ms));
  $('[data-gravar]').onclick = async () => {
    if (!prontas.length) return;
    const resumo = [`GRAVAR NO ALVO, COM O PDF, UMA DE CADA VEZ (${prontas.length}):`,
      ...prontas.map(p => `NFS-e ${p.nota.numero} · R$ ${p.nota.valor.toFixed(2).replace('.', ',')} · ${p.nota.arquivo.name}`),
      '', `Todas: ${FORN.nome} · entrada e vencimento hoje · baixa de adiantamento · item, classe e CC do gabarito`, 'Se uma falhar, PARA ali.'].join('\n');
    if (!confirm(resumo + '\n\nOK = gravar.  Cancelar = não gravar nada.')) return log('Cancelado. Nada foi gravado.');
    $('[data-gravar]').disabled = true; $('[data-arquivos]').disabled = true;
    const resultado = { inicio: new Date().toISOString(), notas: {} };
    for (const p of prontas) {
      const n = p.nota.numero, trava = `lancamento-nfse-conexao-${n}`;
      if (bloqueado()) { log(`aguardando: minuto :${String(new Date().getMinutes()).padStart(2, '0')} bate com as rotinas do Hub no Alvo…`); while (bloqueado()) await dorme(15000); }
      const c = claims(); if (!c || c.exp * 1000 - Date.now() < 2 * 60 * 1000) { log(`PARADO antes da ${n}: sessão do Hub vencendo. F5, logue e cole de novo (as lançadas são puladas).`, '#b00'); break; }
      const fd = new FormData();
      fd.append('obj', JSON.stringify(p.obj));
      fd.append(`${p.id}#Arquivo`, p.nota.arquivo, p.nota.arquivo.name);
      localStorage.setItem(trava, new Date().toLocaleString('pt-BR'));
      log(`${n}: gravando…`);
      let g; try { g = await gateway('/nfse-console/lancar', fd); } catch (e) { g = { http: 0, j: null, txt: String(e?.message || e) }; }
      const reg = resultado.notas[n] = { http: g.http, resposta: g.j ?? g.txt };
      const res = g.j?.resultado;
      if (res === 'lancada') {
        const ok = confere(g.j.movestq, p.obj);
        reg.situacao = ok ? 'LANÇADA COM PDF E CONFERIDA' : 'LANÇADA, CONFERÊNCIA DIVERGENTE';
        log(`${n}: ${reg.situacao} · MovEstq ${g.j.chave} · título ${(g.j.titulos || []).map(t => t.chave).join(', ') || '—'} · ${((g.j.duracao_ms || 0) / 1000).toFixed(1)} s`, ok ? '#070' : '#b00');
        if (!ok) { log('PARADO para o Claude olhar a divergência. NÃO cole de novo.', '#b00'); break; }
      } else if (res === 'ja_lancada' || res === 'ja_tem_titulo') {
        localStorage.removeItem(trava);
        reg.situacao = res === 'ja_lancada' ? `JÁ ESTÁ NO ALVO (MovEstq ${(g.j.movestq || []).map(x => x.chave).join(', ')})` : `JÁ TEM TÍTULO (${(g.j.titulos || []).map(t => t.chave).join(', ')})`;
        log(`${n}: ${reg.situacao} — pulada, nada gravado.`, '#a60');
      } else if (['recusada_pelo_gateway', 'nao_enviada', 'nao_autorizado', 'rota_desligada', 'ocupada', 'limite'].includes(res)) {
        localStorage.removeItem(trava);
        reg.situacao = `NÃO ENVIADA (${res})`;
        log(`${n}: ${reg.situacao}: ${(g.j.erros || [g.j.erro]).join(' | ')}. Nada foi gravado. Lote PARADO.`, '#b00');
        break;
      } else {
        reg.situacao = res === 'recusada_pelo_alvo' ? 'RECUSADA PELO ALVO' : 'INCERTA';
        log(`${n}: ${reg.situacao} (HTTP ${g.http}): ${String(g.j?.erro ?? g.txt).slice(0, 300)}. Lote PARADO. NÃO cole de novo; mande o arquivo para o Claude.`, '#b00');
        break;
      }
      await dorme(3000);
    }
    resultado.fim = new Date().toISOString();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(resultado, null, 1)], { type: 'application/json' }));
    a.download = `conexao-com-pdf-${hojeLocal()}.json`; a.click();
    console.table(Object.fromEntries(Object.entries(resultado.notas).map(([n, r]) => [n, { situacao: r.situacao, http: r.http }])));
    log(`Fim. Mande para o Claude o arquivo conexao-com-pdf-${hojeLocal()}.json e mova os PDFs lançados para LANÇADAS.`, '#070');
  };
})();
