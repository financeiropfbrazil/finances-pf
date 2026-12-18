"""Levantamento: notas de entrada de importação × NFS-e dos despachantes (desde 01/07/2026).

Uso: python montar.py   (gera levantamento-despachantes-2026-12-18.xlsx no diretório corrente)
Só leitura: os dados vêm de dados.py (lidos do Hub em 18/12/2026).
"""
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dados import (NF, NFSE, EXTRA_NFSE, VINCULO_MANUAL, FORA_DO_PERIODO,  # noqa: E402
                   FATURAS, SEM_FATURA, NFSE_NAS_FATURAS)

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

SAIDA = "levantamento-despachantes-2026-12-18.xlsx"
FONTE = "Arial"
MOEDA = '#,##0.00;(#,##0.00);"-"'
DATA = "dd/mm/yyyy"
NOME_PREST = {"CONEXAO": "Conexão Aduanas", "CARIBBEAN": "Caribbean Express"}


def d(s):
    return dt.datetime.strptime(s, "%Y-%m-%d").date()


# ---------- notas de entrada ----------
nfs = []
for linha in NF.strip().split("\n"):
    p = linha.split("|")
    num, em, nat, forn, val, frete, duimp, proc, pf, tipo_sql, dados = p[:11]
    if tipo_sql == "retorno":
        tipo = "Retorno (não é compra)"
    elif tipo_sql == "devolucao_exportacao":
        tipo = "Devolução de exportação (courier)"
    elif duimp.startswith("26BR") or proc or "LIBERADAS" in dados.upper():
        tipo = "Despachante"
    else:
        tipo = "Courier (DHL/FedEx)"
    nfs.append(dict(num=num, em=d(em), nat=nat, forn=forn, val=float(val), frete=float(frete),
                    duimp=duimp, proc=proc, pf=pf, tipo=tipo, dados=dados))
nf_por_num = {n["num"]: n for n in nfs}
desp = [n for n in nfs if n["tipo"] == "Despachante"]

# ---------- NFS-e ----------
nfse = []
for linha in NFSE.strip().split("\n"):
    prest, num, em, val, fisco, alvo, docfin, pag, duimp, proc, pf, descr = linha.split("|")
    nfse.append(dict(prest=prest, num=num, em=d(em), val=float(val), fisco=fisco, alvo=alvo,
                     docfin=docfin, pag=pag, duimp=duimp, proc=proc, pf=pf, descr=descr))
for (prest, num, em, val, fisco, alvo, docfin, pag, duimp, proc, pf, descr) in EXTRA_NFSE:
    nfse.append(dict(prest=prest, num=num, em=d(em), val=val, fisco=fisco, alvo=alvo,
                     docfin=docfin, pag=pag, duimp=duimp, proc=proc, pf=pf, descr=descr))


def tipo_servico(x):
    up = x["descr"].upper()
    if x["prest"] == "CARIBBEAN":
        return "Gestão de catálogo" if "CATALOGO" in up else "Honorário de desembaraço"
    if abs(x["val"] - 800) < 0.01:
        return "Exportação (DU-E)"
    if abs(x["val"] - 1621) < 0.01:
        return "Honorário de desembaraço"
    return "Taxa complementar"


for x in nfse:
    x["tipo"] = tipo_servico(x)
    x["valida"] = "Sim" if x["fisco"] == "normal" else ("Não confirmada" if x["fisco"] == "sem XML no Hub" else "Não")
    x["nf"] = None
    x["como"] = ""

# 1ª passada: DUIMP, depois ref. P&F, depois vínculo manual.
for x in nfse:
    if x["tipo"] == "Exportação (DU-E)":
        x["como"] = "Exportação — fora deste cruzamento"
        continue
    if x["num"] in VINCULO_MANUAL:
        x["nf"], x["como"] = VINCULO_MANUAL[x["num"]]
        continue
    if x["num"] in FORA_DO_PERIODO:
        x["como"] = FORA_DO_PERIODO[x["num"]]
        continue
    if x["duimp"]:
        c = [n for n in desp if n["duimp"] == x["duimp"]]
        if len(c) == 1:
            x["nf"], x["como"] = c[0]["num"], "DUIMP"
            continue
    if x["pf"]:
        c = [n for n in desp if n["pf"] == x["pf"]]
        if len(c) == 1:
            x["nf"], x["como"] = c[0]["num"], "Ref. P&F (PF" + x["pf"] + "-26)"
            continue

# O número de processo da Conexão que a nota não traz vem das NFS-e já ligadas a ela.
proc_da_nf = {n["num"]: n["proc"] for n in desp if n["proc"]}
for x in nfse:
    if x["nf"] and x["prest"] == "CONEXAO" and x["proc"] and x["nf"] not in proc_da_nf:
        proc_da_nf[x["nf"]] = x["proc"]

# 2ª passada: só o número do processo (ex.: "P&F 0526").
for x in nfse:
    if x["nf"] or x["como"] or x["prest"] != "CONEXAO" or not x["proc"]:
        continue
    c = [nf for nf, pr in proc_da_nf.items() if pr == x["proc"]]
    if len(c) == 1:
        x["nf"], x["como"] = c[0], "Processo " + x["proc"]
for x in nfse:
    if not x["nf"] and not x["como"]:
        x["como"] = "Sem nota de entrada encontrada"

for n in nfs:
    n["proc_desp"] = n["proc"] or proc_da_nf.get(n["num"], "")
    ligadas = sorted([x for x in nfse if x["nf"] == n["num"]], key=lambda x: (x["em"], int(x["num"])))
    n["ligadas"] = ligadas
    n["despachante"] = ", ".join(sorted({NOME_PREST[x["prest"]] for x in ligadas}))

OBS = {
    "5120": "Dois honorários de R$ 1.621 (737 de 03/11 e 829 de 10/12). A fatura da Conexão do processo 1826 (10/12) traz só a 829 e fecha com a conta 7600 contando uma nota só.",
    "5243": "Duas taxas de R$ 575 (810 e 811), com a mesma descrição. Nos outros processos há uma.",
    "5154": "Sem NFS-e própria da taxa de R$ 575. A fatura da Conexão do 1726 anexa a NFS-e 743, que é a do 1626, e a conta 7600 baixou a 743 nos dois processos.",
    "5193": "A 672 foi substituída no fisco pela 805, mas no Alvo segue lançada a 672 (DocFin 33298) e a 805 não foi lançada. Pergunta feita à Sandra.",
    "5264": "A taxa de R$ 575 (815) foi cancelada pela Conexão e não houve outra até agora.",
    "5136": "Nenhuma NFS-e com esta DI no Hub. No Alvo há um título da Caribbean de R$ 1.000 (NFS-e 39463, 21/10, em aberto) sem a nota no Hub — provavelmente este desembaraço.",
    "5265": "Processo recente: a Conexão ainda não emitiu as NFS-e.",
    "5317": "Processo recente: a Conexão ainda não emitiu as NFS-e.",
    "5318": "Processo recente: a Conexão ainda não emitiu as NFS-e.",
    "4999": "A nota não traz processo nem ref. P&F; ligada ao processo 0426 pela DUIMP no razão da conta 7600.",
    "4885": "A NFS-e 39098 (catálogo, R$ 20) repete a 39097, mas foi substituída no fisco e não foi lançada: não há cobrança em dobro.",
}

# ---------- planilha ----------
wb = Workbook()
fino = Side(style="thin", color="BFBFBF")
borda = Border(left=fino, right=fino, top=fino, bottom=fino)
cab_fill = PatternFill("solid", fgColor="1F3864")
cab_font = Font(name=FONTE, bold=True, color="FFFFFF")
alerta_fill = PatternFill("solid", fgColor="FCE4D6")
normal = Font(name=FONTE)
negrito = Font(name=FONTE, bold=True)


def cabecalho(ws, cols, linha=1):
    for i, (nome, larg) in enumerate(cols, start=1):
        c = ws.cell(row=linha, column=i, value=nome)
        c.font, c.fill, c.border = cab_font, cab_fill, borda
        c.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = larg
    ws.row_dimensions[linha].height = 32
    ws.freeze_panes = ws.cell(row=linha + 1, column=1)


def fmt(c, numfmt=None, wrap=False, bold=False):
    c.font = negrito if bold else normal
    c.border = borda
    if numfmt:
        c.number_format = numfmt
    c.alignment = Alignment(wrap_text=wrap, vertical="top")


# --- Como ler ---
ws0 = wb.active
ws0.title = "Como ler"
texto = [
    ("Levantamento: notas de entrada de importação × notas de serviço dos despachantes", True),
    ("Dados lidos do Financial Hub em 18/12/2026 (só leitura). Período das notas de entrada: 01/07/2026 a 16/12/2026.", False),
    ("", False),
    ("Quem cobra o quê numa importação", True),
    ("• Despachante (Conexão Aduanas; até agosto, Caribbean Express): cobra os honorários do desembaraço por NFS-e. Não é o frete.", False),
    ("• Agente de carga ou courier (Axis, DHL, FedEx): cobra o frete internacional e as taxas de origem e destino. O frete aparece na própria nota de entrada (coluna \"Frete internacional\").", False),
    ("• Aeroporto (Viracopos, Guarulhos): armazenagem. Governo: II, IPI, PIS, COFINS, Siscomex, ICMS e taxas da Anvisa.", False),
    ("• Nas importações por courier (DHL/FedEx), o próprio courier faz o desembaraço: não há NFS-e de despachante.", False),
    ("", False),
    ("Como a NFS-e foi ligada à nota de entrada", True),
    ("1. Pela DUIMP (número da declaração de importação), quando ela aparece nas duas notas.", False),
    ("2. Pela referência P&F do processo (ex.: PF024-26), que o despachante escreve na NFS-e e a P&F nos dados adicionais da nota.", False),
    ("3. Pelo número do processo da Conexão (ex.: 1826), quando a NFS-e só traz esse número.", False),
    ("4. Em um caso (NF 4999), pela DUIMP citada no razão da conta 7600 (a nota não traz processo nem ref. P&F).", False),
    ("", False),
    ("O padrão da Conexão por importação", True),
    ("• Um honorário de R$ 1.621 (\"intermediação de serviços\" na fatura da Conexão) e uma taxa complementar.", False),
    ("• A taxa complementar foi de R$ 852,40 nos três primeiros processos (entrega R$ 327,40 + manuseio R$ 250 + CCT R$ 275) e de R$ 575 depois. Pelas faturas da Conexão, a de R$ 575 é a taxa de entrega (\"Delivery Fee\").", False),
    ("• Nas exportações, uma NFS-e de R$ 800 por processo. Ficam fora deste cruzamento (são notas de saída), mas estão listadas.", False),
    ("• A Conexão repete o número de processo entre importação e exportação (ex.: 1826 importação ≠ 1826 exportação).", False),
    ("", False),
    ("Abas", True),
    ("• Resumo: contagens e totais.", False),
    ("• Notas de entrada: uma linha por nota, com as NFS-e ligadas e o alerta. As colunas de total e contagem são fórmulas sobre a aba NFS-e.", False),
    ("• NFS-e despachantes: uma linha por NFS-e, com a nota de entrada a que foi ligada e como.", False),
    ("• Faturas Conexão: a prestação de contas de cada processo (numerário, despesas, saldo e as NFS-e anexadas), lida do SharePoint do financeiro.", False),
    ("• Alertas: os casos com cara de cobrança em dobro e o que falta conferir.", False),
    ("", False),
    ("Fora do levantamento: notas canceladas (17 no período) e notas de entrada que não são de importação.", False),
]
for i, (t, b) in enumerate(texto, start=1):
    c = ws0.cell(row=i, column=1, value=t)
    c.font = Font(name=FONTE, bold=b, size=12 if i == 1 else 10)
    c.alignment = Alignment(wrap_text=True, vertical="top")
ws0.column_dimensions["A"].width = 130

# --- NFS-e ---
wsS = wb.create_sheet("NFS-e despachantes")
colsS = [("Prestador", 18), ("NFS-e", 9), ("Emissão", 11), ("Tipo de serviço", 24), ("Valor (R$)", 12),
         ("Situação no fisco", 14), ("Válida?", 8), ("Lançada no Alvo (DocFin)", 12), ("Pagamento no Alvo", 12),
         ("Processo do despachante", 11), ("Ref. P&F", 10), ("DUIMP na NFS-e", 18), ("NF de entrada ligada", 11),
         ("Como foi ligada", 30), ("Descrição da NFS-e", 70), ("Consta na fatura do processo?", 34)]
cabecalho(wsS, colsS)
ordemS = sorted(nfse, key=lambda x: (x["prest"] != "CARIBBEAN", x["em"], int(x["num"])))
for r, x in enumerate(ordemS, start=2):
    pag = {"em_aberto": "Em aberto", "pago": "Pago"}.get(x["pag"], x["pag"] or "—")
    valores = [NOME_PREST[x["prest"]], int(x["num"]), x["em"], x["tipo"], x["val"], x["fisco"], x["valida"],
               int(x["docfin"]) if x["docfin"] else "não lançada", pag, x["proc"] or "", ("PF" + x["pf"] + "-26") if x["pf"] else "",
               x["duimp"], int(x["nf"]) if x["nf"] else "", x["como"], x["descr"]]
    for ci, v in enumerate(valores, start=1):
        c = wsS.cell(row=r, column=ci, value=v)
        fmt(c, DATA if ci == 3 else MOEDA if ci == 5 else None, wrap=ci in (14, 15))
    if x["prest"] != "CONEXAO" or x["tipo"] == "Exportação (DU-E)":
        consta = "—"
    elif x["num"] == "737":
        consta = "Não: a fatura do 1826 traz só a 829"
    elif x["num"] == "743":
        consta = "Sim, na do 1626; e anexada também à do 1726"
    elif x["num"] in NFSE_NAS_FATURAS:
        consta = "Sim"
    elif x["proc"] in SEM_FATURA:
        consta = "Sem fatura no SharePoint"
    else:
        consta = "Não"
    c = wsS.cell(row=r, column=16, value=consta)
    fmt(c, wrap=True)
    if consta.startswith("Não") or "também" in consta:
        c.fill = alerta_fill
ultS = len(ordemS) + 1
wsS.auto_filter.ref = f"A1:P{ultS}"
rS = lambda col: f"'NFS-e despachantes'!${col}$2:${col}${ultS}"  # noqa: E731

# --- Notas de entrada ---
wsN = wb.create_sheet("Notas de entrada")
colsN = [("NF entrada", 9), ("Emissão", 11), ("Fornecedor", 30), ("Natureza", 11), ("Tipo de entrada", 22),
         ("Valor da nota (R$)", 14), ("Frete internacional na nota (R$)", 13), ("DUIMP / DI", 18),
         ("Processo do despachante", 11), ("Ref. P&F", 10), ("Despachante", 18), ("NFS-e ligadas (nº e valor)", 34),
         ("Total NFS-e válidas (R$)", 13), ("Qtd honorários", 10), ("Qtd taxas", 9), ("Alerta", 30),
         ("Observação", 60), ("Dados adicionais da nota (trecho)", 60)]
cabecalho(wsN, colsN)
for r, n in enumerate(nfs, start=2):
    lig = " · ".join(f"{x['num']} ({x['val']:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
                     + (")" if x["valida"] == "Sim" else f", {x['fisco']})") for x in n["ligadas"])
    valores = [int(n["num"]), n["em"], n["forn"], n["nat"], n["tipo"], n["val"], n["frete"], n["duimp"],
               n["proc_desp"], ("PF" + n["pf"] + "-26") if n["pf"] else "", n["despachante"] or "—", lig or "—"]
    for ci, v in enumerate(valores, start=1):
        c = wsN.cell(row=r, column=ci, value=v)
        fmt(c, DATA if ci == 2 else MOEDA if ci in (6, 7) else None, wrap=ci == 12)
    wsN.cell(row=r, column=13, value=f'=SUMIFS({rS("E")},{rS("M")},A{r},{rS("G")},"Sim")')
    wsN.cell(row=r, column=14, value=f'=COUNTIFS({rS("M")},A{r},{rS("G")},"Sim",{rS("D")},"Honorário*")')
    wsN.cell(row=r, column=15, value=f'=COUNTIFS({rS("M")},A{r},{rS("G")},"Sim",{rS("D")},"Taxa*")'
                                     f'+COUNTIFS({rS("M")},A{r},{rS("G")},"Sim",{rS("D")},"Gestão*")')
    wsN.cell(row=r, column=16, value=f'=IF(E{r}<>"Despachante","",IF(N{r}=0,"Sem honorário do despachante",'
                                     f'IF(N{r}>1,"Mais de um honorário — verificar",IF(O{r}>1,"Mais de uma taxa — verificar","OK"))))')
    for ci in (13, 14, 15, 16):
        fmt(wsN.cell(row=r, column=ci), MOEDA if ci == 13 else "0" if ci in (14, 15) else None)
    c = wsN.cell(row=r, column=17, value=OBS.get(n["num"], ""))
    fmt(c, wrap=True)
    if n["num"] in OBS:
        c.fill = alerta_fill
    fmt(wsN.cell(row=r, column=18, value=n["dados"]), wrap=True)
ultN = len(nfs) + 1
tot = ultN + 1
wsN.cell(row=tot, column=1, value="Total")
for col in ("F", "G", "M"):
    wsN[f"{col}{tot}"] = f"=SUM({col}2:{col}{ultN})"
for ci in range(1, 19):
    fmt(wsN.cell(row=tot, column=ci), MOEDA if ci in (6, 7, 13) else None, bold=True)
wsN.auto_filter.ref = f"A1:R{ultN}"
rN = lambda col: f"'Notas de entrada'!${col}$2:${col}${ultN}"  # noqa: E731

# --- Resumo ---
wsR = wb.create_sheet("Resumo", 1)
wsR.column_dimensions["A"].width = 44
for col in "BCDE":
    wsR.column_dimensions[col].width = 16
lin = 1
wsR.cell(row=lin, column=1, value="Notas de entrada de importação (01/07 a 16/12/2026, sem as canceladas)").font = Font(name=FONTE, bold=True, size=12)
lin += 1
for ci, h in enumerate(["Tipo de entrada", "Notas", "Valor das notas (R$)", "Frete internacional (R$)", "NFS-e válidas ligadas (R$)"], start=1):
    c = wsR.cell(row=lin, column=ci, value=h)
    c.font, c.fill, c.border = cab_font, cab_fill, borda
    c.alignment = Alignment(wrap_text=True)
ini = lin + 1
for t in ["Despachante", "Courier (DHL/FedEx)", "Devolução de exportação (courier)", "Retorno (não é compra)"]:
    lin += 1
    wsR.cell(row=lin, column=1, value=t)
    wsR.cell(row=lin, column=2, value=f'=COUNTIF({rN("E")},A{lin})')
    wsR.cell(row=lin, column=3, value=f'=SUMIFS({rN("F")},{rN("E")},A{lin})')
    wsR.cell(row=lin, column=4, value=f'=SUMIFS({rN("G")},{rN("E")},A{lin})')
    wsR.cell(row=lin, column=5, value=f'=SUMIFS({rN("M")},{rN("E")},A{lin})')
    for ci in range(1, 6):
        fmt(wsR.cell(row=lin, column=ci), "0" if ci == 2 else MOEDA if ci > 2 else None)
lin += 1
wsR.cell(row=lin, column=1, value="Total")
for ci, col in enumerate("BCDE", start=2):
    wsR.cell(row=lin, column=ci, value=f"=SUM({col}{ini}:{col}{lin - 1})")
for ci in range(1, 6):
    fmt(wsR.cell(row=lin, column=ci), "0" if ci == 2 else MOEDA if ci > 2 else None, bold=True)

lin += 2
wsR.cell(row=lin, column=1, value="NFS-e dos despachantes").font = Font(name=FONTE, bold=True, size=12)
lin += 1
for ci, h in enumerate(["Prestador e tipo de serviço", "NFS-e válidas", "Valor válidas (R$)", "Canceladas ou substituídas", "Válidas sem nota de entrada"], start=1):
    c = wsR.cell(row=lin, column=ci, value=h)
    c.font, c.fill, c.border = cab_font, cab_fill, borda
    c.alignment = Alignment(wrap_text=True)
ini = lin + 1
combos = [("Conexão Aduanas", "Honorário de desembaraço"), ("Conexão Aduanas", "Taxa complementar"),
          ("Conexão Aduanas", "Exportação (DU-E)"), ("Caribbean Express", "Honorário de desembaraço"),
          ("Caribbean Express", "Gestão de catálogo")]
for prest, tipo in combos:
    lin += 1
    wsR.cell(row=lin, column=1, value=f"{prest} — {tipo}")
    crit = f'{rS("A")},"{prest}",{rS("D")},"{tipo}"'
    wsR.cell(row=lin, column=2, value=f'=COUNTIFS({crit},{rS("G")},"Sim")')
    wsR.cell(row=lin, column=3, value=f'=SUMIFS({rS("E")},{crit},{rS("G")},"Sim")')
    wsR.cell(row=lin, column=4, value=f'=COUNTIFS({crit},{rS("G")},"Não")')
    if tipo == "Exportação (DU-E)":
        wsR.cell(row=lin, column=5, value="n/a")
    else:
        wsR.cell(row=lin, column=5, value=f'=COUNTIFS({crit},{rS("G")},"Sim",{rS("M")},"")')
    for ci in range(1, 6):
        fmt(wsR.cell(row=lin, column=ci), MOEDA if ci == 3 else "0" if ci in (2, 4, 5) else None)
lin += 1
wsR.cell(row=lin, column=1, value="Total")
for ci, col in enumerate("BCD", start=2):
    wsR.cell(row=lin, column=ci, value=f"=SUM({col}{ini}:{col}{lin - 1})")
for ci in range(1, 6):
    fmt(wsR.cell(row=lin, column=ci), MOEDA if ci == 3 else "0", bold=True)
lin += 1
wsR.cell(row=lin, column=1, value="Fora das contagens: o título 39463 da Caribbean (R$ 1.000), que está no Alvo sem a nota no Hub.").font = Font(name=FONTE, italic=True, size=9)

lin += 2
wsR.cell(row=lin, column=1, value="Alertas nas notas de entrada (coluna Alerta)").font = Font(name=FONTE, bold=True, size=12)
for t in ["Mais de um honorário — verificar", "Mais de uma taxa — verificar", "Sem honorário do despachante", "OK"]:
    lin += 1
    wsR.cell(row=lin, column=1, value=t)
    wsR.cell(row=lin, column=2, value=f'=COUNTIF({rN("P")},A{lin})')
    fmt(wsR.cell(row=lin, column=1))
    fmt(wsR.cell(row=lin, column=2), "0")

# --- Alertas ---
wsA = wb.create_sheet("Alertas")
colsA = [("#", 4), ("Processo / nota", 18), ("O que aparece", 50), ("É cobrança em dobro?", 46),
         ("Valor em risco (R$)", 13), ("Situação no Alvo", 30), ("Próximo passo", 40)]
cabecalho(wsA, colsA)
alertas = [
    ("Conexão 1826 / NF 5120 (Microlumen)", "Dois honorários de R$ 1.621: NFS-e 737 (03/11) e 829 (10/12), mesma descrição, mesma DUIMP.",
     "Provável. A fatura da Conexão do processo 1826 (enviada pelo Gustavo em 10/12) lista um honorário só, com a NFS-e 829, e fecha com a conta 7600 contando uma nota.",
     1621, "737 (DocFin 35688) e 829 (DocFin 37125) em aberto, cobrança \"baixa de adiantamento\". A 737 já foi contabilizada em novembro.",
     "Pedir à Conexão o cancelamento da 737 ou a explicação. Não compensar as duas."),
    ("Conexão 2326 / NF 5243 (Meko, stents)", "Duas taxas de R$ 575: NFS-e 810 e 811, mesma descrição, mesma DUIMP. Nos demais processos há uma.",
     "Possível. Não há fatura do processo 2326 no SharePoint do financeiro para confirmar.", 575,
     "810 (DocFin 37131) e 811 (DocFin 37130) em aberto, baixa de adiantamento.",
     "Perguntar à Conexão o que é cada uma, ou pedir a fatura do processo 2326."),
    ("Conexão 1626 e 1726 / NF 5158 e 5154", "A fatura do 1726 cobra a taxa de entrega de R$ 575 e anexa como comprovante a NFS-e 743, que é a do 1626. Na conta 7600, a 743 foi baixada nos dois processos.",
     "Não foi pago em dobro: cada fatura cobra uma taxa. Mas a taxa do 1726 ficou sem NFS-e própria, e a 743 foi usada duas vezes. Se a Conexão emitir agora a NFS-e do 1726, ela não deve ser compensada outra vez.", 575,
     "743 (DocFin 35682) em aberto.", "Pedir à Conexão a NFS-e da taxa do 1726 e avisar a Alfacont para corrigir a segunda baixa da 743."),
    ("Conexão 1326 / NF 5193 (Lenzing)", "A 672 foi substituída no fisco pela 805 (mesmo valor e processo).",
     "Não, se só uma for paga. Risco se pagarem a 672 e depois lançarem a 805.", 1621,
     "672 lançada (DocFin 33298, em aberto) e contabilizada em setembro; 805 não lançada.", "Aguardando a resposta da Sandra."),
    ("Caribbean — títulos PC 0004464 e 0004465", "Dois títulos de pedido de compra (R$ 1.000 e R$ 20) em aberto desde 20/07, mesmos valores de honorário + catálogo da Caribbean.",
     "Possível: os honorários de julho (38980 e 38979) já foram pagos pela NFS-e. Se estes títulos forem provisão do pedido que ficou para trás, seriam pagos duas vezes.",
     1020, "Em aberto no Alvo (\"integrado pelo compras\").", "Conferir no Alvo a que se referem os pedidos 4464 e 4465 e baixar se forem provisão."),
    ("Conexão 0326 (Maverik, Anvisa)", "Honorário de R$ 1.621 (NFS-e 662) sem nota de importação ligada.",
     "Não dá para dizer: pode ser um serviço só de Anvisa, sem importação. Não há fatura do 0326 no SharePoint.", 0, "662 (DocFin 33301) em aberto.",
     "Confirmar com o Comex (Gustavo) se houve importação no processo 0326."),
    ("NF 5136 (Relisys, PF028-26, DI 26/0846477-6)", "Nenhuma NFS-e de despachante com esta DI no Hub.",
     "Não. Provavelmente é a NFS-e 39463 da Caribbean (R$ 1.000, 21/10), que está no Alvo sem a nota no Hub.", 0,
     "Título 39463 (DocFin 34680) em aberto.", "Conferir a NFS-e 39463 (PDF) para confirmar o processo."),
    ("NF 5265, 5317 e 5318 (Relisys, 30/11 a 15/12)", "Sem NFS-e da Conexão ainda.", "Não. Processos recentes.", 0, "—",
     "Rever quando as NFS-e chegarem."),
    ("Conexão 0426 / NF 4999 (Microlumen)", "A fatura cobra ICMS de R$ 5.482,48; a NF 4999 traz R$ 5.374,88.",
     "Não é serviço em dobro: é diferença de R$ 107,60 entre o ICMS que a Conexão diz ter pago e o da nota.", 107.60,
     "Processo devolvido (fatura baixada na conta 7600).", "Pedir à Conexão a guia de ICMS do processo 0426."),
    ("Conferências que deram certo", "As 16 faturas da Conexão (0126 a 1726 no SharePoint e 1826 por e-mail) trazem um honorário e uma taxa por processo, cada um com sua NFS-e, e os saldos batem com as devoluções da conta 7600. Nenhuma NFS-e da Conexão ou da Caribbean foi lançada duas vezes no Alvo. As 33 NFS-e de exportação (R$ 800) têm um processo cada, sem repetição. A NFS-e 39098 da Caribbean, que repetia a 39097, foi substituída e não foi lançada.",
     "Não.", 0, "—", "—"),
]
for r, a in enumerate(alertas, start=2):
    valores = [r - 1] + list(a)
    for ci, v in enumerate(valores, start=1):
        c = wsA.cell(row=r, column=ci, value=v)
        fmt(c, MOEDA if ci == 5 else None, wrap=ci != 1)
tA = len(alertas) + 2
wsA.cell(row=tA, column=4, value="Total em risco (soma dos casos acima)")
wsA.cell(row=tA, column=5, value=f"=SUM(E2:E{tA - 1})")
fmt(wsA.cell(row=tA, column=4), bold=True)
fmt(wsA.cell(row=tA, column=5), MOEDA, bold=True)
wsA.cell(row=tA + 1, column=2, value="Valores em risco: o valor da NFS-e que pode estar repetida, lido do Hub em 18/12/2026. Não somam o que já foi pago.").font = Font(name=FONTE, italic=True, size=9)

# --- Faturas Conexão ---
wsF = wb.create_sheet("Faturas Conexão", 4)
colsF = [("Processo", 9), ("Ref. P&F", 10), ("NF de entrada", 9), ("Emissão da fatura", 11),
         ("Situação no controle do financeiro (05/11)", 14), ("Numerário depositado (R$)", 13),
         ("Tributos: II, IPI, PIS, COFINS, Siscomex, ICMS (R$)", 14), ("Honorário (R$)", 11), ("Taxa de entrega / manuseio / CCT (R$)", 12),
         ("Armazenagem (R$)", 11), ("Anvisa / LPCO (R$)", 10), ("Agenciamento de carga (R$)", 12), ("Total de despesas (R$)", 13),
         ("Saldo calculado (R$)", 13), ("Saldo impresso na fatura (R$)", 13), ("Diferença (R$)", 10), ("Saldo a favor de", 18),
         ("NFS-e do honorário", 10), ("NFS-e da taxa", 14), ("Observação", 60)]
cabecalho(wsF, colsF)
fat = [l.split("|") for l in FATURAS.strip().split("\n")]
for r, p in enumerate(fat, start=2):
    proc, pf, nf, em, sit, dep, trib, hon, taxa, arm, anv, ag, saldo_pdf, n_hon, n_taxa, obs = p
    vals = [proc, pf, int(nf), d(em), sit, float(dep), float(trib), float(hon), float(taxa), float(arm), float(anv), float(ag)]
    for ci, v in enumerate(vals, start=1):
        fmt(wsF.cell(row=r, column=ci, value=v), DATA if ci == 4 else MOEDA if ci >= 6 else None)
    wsF.cell(row=r, column=13, value=f"=SUM(G{r}:L{r})")
    wsF.cell(row=r, column=14, value=f"=F{r}-M{r}")
    wsF.cell(row=r, column=15, value=float(saldo_pdf))
    wsF.cell(row=r, column=16, value=f"=ROUND(N{r}-O{r},2)")
    wsF.cell(row=r, column=17, value=f'=IF(N{r}>0.004,"P&F (Conexão devolve)",IF(N{r}<-0.004,"Conexão (P&F paga)","—"))')
    for ci in range(13, 18):
        fmt(wsF.cell(row=r, column=ci), MOEDA if ci < 17 else None)
    for ci, v in ((18, int(n_hon)), (19, n_taxa if not n_taxa.isdigit() else int(n_taxa)), (20, obs)):
        c = wsF.cell(row=r, column=ci, value=v)
        fmt(c, wrap=ci == 20)
        if ci in (19, 20) and proc in ("1726", "1826"):
            c.fill = alerta_fill
ultF = len(fat) + 1
tF = ultF + 1
wsF.cell(row=tF, column=1, value="Total")
for col in "FGHIJKLMNOP":
    wsF[f"{col}{tF}"] = f"=SUM({col}2:{col}{ultF})"
for ci in range(1, 21):
    fmt(wsF.cell(row=tF, column=ci), MOEDA if 6 <= ci <= 16 else None, bold=True)
wsF.auto_filter.ref = f"A1:T{ultF}"
notas = [
    "Fonte: SharePoint Administrativo › Financeiro › 02. Financeiro › 01. Contas a Pagar › 01. PF › PROC IMPORTACAO (pastas A PAGAR e DEVOLVIDO), lido em 18/12/2026; a fatura do 1826 veio por e-mail do Gustavo em 10/12.",
    "Situação: planilha ADUANAS.xlsx do financeiro, na mesma pasta (tirada do Alvo em 05/11/2026). Nela, o PIX de R$ 72.494,20 de 03/11 aparece como DRAWBACK, não como numerário de importação.",
    "Saldo positivo: a Conexão devolve à P&F. Negativo: a P&F paga a diferença à Conexão. A coluna Diferença compara o saldo calculado com o impresso na fatura.",
    "Processos sem fatura no SharePoint: " + ", ".join(SEM_FATURA) + ".",
]
for i, t in enumerate(notas):
    wsF.cell(row=tF + 2 + i, column=1, value=t).font = Font(name=FONTE, italic=True, size=9)

lin = wsR.max_row + 2
wsR.cell(row=lin, column=1, value="Faturas da Conexão (prestação de contas por processo)").font = Font(name=FONTE, bold=True, size=12)
rF = lambda col: f"'Faturas Conexão'!${col}$2:${col}${ultF}"  # noqa: E731
itens = [
    ("Faturas lidas", f'=COUNTA({rF("A")})', "0"),
    ("Numerário depositado (R$)", f'=SUM({rF("F")})', MOEDA),
    ("Total de despesas (R$)", f'=SUM({rF("M")})', MOEDA),
    ("Saldo a favor da P&F (R$)", f'=SUMIF({rF("N")},">0")', MOEDA),
    ("Saldo a favor da Conexão (R$)", f'=-SUMIF({rF("N")},"<0")', MOEDA),
    ("Faturas com diferença entre saldo calculado e impresso", f'=COUNTIF({rF("P")},"<>0")', "0"),
]
for t, f, nfmt in itens:
    lin += 1
    wsR.cell(row=lin, column=1, value=t)
    wsR.cell(row=lin, column=2, value=f)
    fmt(wsR.cell(row=lin, column=1))
    fmt(wsR.cell(row=lin, column=2), nfmt)

wb.save(SAIDA)
print("ok", SAIDA, "notas", len(nfs), "nfse", len(nfse))
for x in nfse:
    if x["tipo"] != "Exportação (DU-E)" and not x["nf"]:
        print("sem NF:", x["prest"], x["num"], x["como"])
for n in desp:
    print("NF", n["num"], n["proc_desp"], [(x["num"], x["val"], x["valida"]) for x in n["ligadas"]])
