"""CT-10 — monta o JSON do contrato de TESTE para Contrato/SavePartial?action=Insert.

Base: o Load do contrato de teste 000000060 (criado pela tela do Alvo pelo Pedro em 04/12/2026), lido pelo espelho
(contratos_versao, versão 1) e sem os campos nulos — no Insert, nulo vira o padrão do Alvo (PLANO-CONTRATOS §3.6).
Uso: python3 -I CT-10-montar-insert.py <load-060-sem-nulos.json> <saida.json>
"""
import json, sys

src, out = sys.argv[1], sys.argv[2]
c = json.load(open(src, encoding="utf-8"))

HOJE, FIM, VENC = "2026-12-18T00:00:00-03:00", "2027-01-18T00:00:00-03:00", "2027-01-10T00:00:00-03:00"
VALOR = 1

# Cabeçalho: número vazio (o Alvo numera), Proposta, sem financeiro, R$ 1,00, vigência de um mês.
c["Numero"] = ""
c["GeracaoCodigoAtiva"] = True
c["Status"] = "Proposta"
c["Integracao"] = "Nenhum"  # como 034/035/039/044: não gera projeção (DocFin "CT")
c.pop("CodigoUsuario", None)  # o Alvo grava o usuário do token
c["Data"] = HOJE
for k in ("DataInicioVigencia", "DataProximoPedido", "DataSaldoAjusteAte"):
    c[k] = HOJE
for k in ("DataFinalVigencia", "DataProrrogacaoVigencia"):
    c[k] = FIM
for k in ("ValorAtual", "ValorTotal", "ValorInicial", "ValorAtualBase", "ValorAtualTotal", "ValorInicialMaisAditivo"):
    c[k] = VALOR
c["Observacao"] = "CONTRATO DE TESTE DO HUB (CT-10, 18/12/2026). NAO APROVAR. APAGAR PELA TELA DO ALVO."
c["Contrato1Object"].update({"Numero": "", "Nome": "TESTE HUB - APAGAR (CT-10)", "DiaBase": 18, "DataLimiteTRP": FIM})
c["ContratoUserFieldsObject"]["Numero"] = ""

# Filhas: NumeroContrato vazio = linha nova (§3.6).
it = c["ItemContratoChildList"][0]
it.pop("DataHora", None); it.pop("CodigoUsuario", None)
it.update({"NumeroContrato": "", "Status": "Proposta", "VigenciaInicial": HOJE, "DataInicioVersao": HOJE, "VigenciaFinal": FIM})
for k in ("ValorAtual", "ValorInicial", "ValorUnitario", "ValorAtualBase"):
    it[k] = VALOR

ve = c["VersaoContratoChildList"][0]
ve.update({"NumeroContrato": "", "DataVigenciaInicial": HOJE})

pa = c["ParcPagContratoChildList"][0]
pa.update({"NumeroContrato": "", "Valor": VALOR, "ValorSaldo": VALOR, "ValorOriginal": VALOR, "Competencia": HOJE,
           "DataVencimento": VENC, "IntegracaoPedidoFinanceiro": "Nenhum"})

en = c["ContratoEntidadeChildList"][0]
en.pop("DataInclusao", None)
en["NumeroContrato"] = ""

cl = c["ContratoClasseRecDespChildList"][0]
cl.update({"NumeroContrato": "", "Valor": VALOR})
ra = cl["RateioContratoChildList"][0]
ra.update({"NumeroContrato": "", "Valor": VALOR, "Percentual": 100})

# Travas: nada do 060 pode sobrar.
txt = json.dumps(c, ensure_ascii=False)
assert "000000060" not in txt and "PEDRO.SCRIGNOLI" not in txt and "10000" not in txt, "sobrou dado do 060"
assert c["Integracao"] == "Nenhum" and pa["IntegracaoPedidoFinanceiro"] == "Nenhum"
json.dump(c, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("ok:", out, len(txt), "bytes")
