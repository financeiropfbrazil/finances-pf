"""Levantamento: notas de entrada de importação × NFS-e dos despachantes (desde 01/07/2026).

Uso: python montar.py   (gera levantamento-despachantes-2026-12-18.xlsx no diretório corrente)
Só leitura: os dados vêm de dados.py (lidos do Hub em 18/12/2026).
"""
import datetime as dt
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dados import NF, NFSE, EXTRA_NFSE, VINCULO_MANUAL, FORA_DO_PERIODO  # noqa: E402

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
    "5154": "Sem taxa de R$ 575 da Conexão. Na contabilidade (conta 7600), a NFS-e 743, do processo 1626, foi baixada aqui e no 1626.",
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
    ("• A taxa complementar foi de R$ 852,40 nos três primeiros processos (entrega R$ 327,40 + manuseio R$ 250 + CCT R$ 275) e de R$ 575 depois. As de R$ 575 não detalham o que cobram — vale perguntar à Conexão.", False),
    ("• Nas exportações, uma NFS-e de R$ 800 por processo. Ficam fora deste cruzamento (são notas de saída), mas estão listadas.", False),
    ("• A Conexão repete o número de processo entre importação e exportação (ex.: 1826 importação ≠ 1826 exportação).", False),
    ("", False),
    ("Abas", True),
    ("• Resumo: contagens e totais.", False),
    ("• Notas de entrada: uma linha por nota, com as NFS-e ligadas e o alerta. As colunas de total e contagem são fórmulas sobre a aba NFS-e.", False),
    ("• NFS-e despachantes: uma linha por NFS-e, com a nota de entrada a que foi ligada e como.", False),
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
         ("Como foi ligada", 30), ("Descrição da NFS-e", 70)]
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
ultS = len(ordemS) + 1
wsS.auto_filter.ref = f"A1:O{ultS}"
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
     "Possível. Não há fatura do processo para confirmar.", 575,
     "810 (DocFin 37131) e 811 (DocFin 37130) em aberto, baixa de adiantamento.",
     "Perguntar à Conexão o que é cada uma, ou pedir a fatura do processo 2326."),
    ("Conexão 1626 e 1726 / NF 5158 e 5154", "O 1726 não tem taxa de R$ 575. Na conta 7600, a NFS-e 743 (taxa do 1626) foi baixada duas vezes: no 1626 e no 1726.",
     "Não é NFS-e em dobro; é a mesma NFS-e usada duas vezes na contabilidade.", 575,
     "743 (DocFin 35682) em aberto.", "Avisar a Alfacont (conta 7600) e perguntar à Conexão se houve taxa no 1726."),
    ("Conexão 1326 / NF 5193 (Lenzing)", "A 672 foi substituída no fisco pela 805 (mesmo valor e processo).",
     "Não, se só uma for paga. Risco se pagarem a 672 e depois lançarem a 805.", 1621,
     "672 lançada (DocFin 33298, em aberto) e contabilizada em setembro; 805 não lançada.", "Aguardando a resposta da Sandra."),
    ("Caribbean — títulos PC 0004464 e 0004465", "Dois títulos de pedido de compra (R$ 1.000 e R$ 20) em aberto desde 20/07, mesmos valores de honorário + catálogo da Caribbean.",
     "Possível: os honorários de julho (38980 e 38979) já foram pagos pela NFS-e. Se estes títulos forem provisão do pedido que ficou para trás, seriam pagos duas vezes.",
     1020, "Em aberto no Alvo (\"integrado pelo compras\").", "Conferir no Alvo a que se referem os pedidos 4464 e 4465 e baixar se forem provisão."),
    ("Conexão 0326 (Maverik, Anvisa)", "Honorário de R$ 1.621 (NFS-e 662) sem nota de importação ligada.",
     "Não dá para dizer: pode ser um serviço só de Anvisa, sem importação.", 0, "662 (DocFin 33301) em aberto.",
     "Confirmar com o Comex (Gustavo) se houve importação no processo 0326."),
    ("NF 5136 (Relisys, PF028-26, DI 26/0846477-6)", "Nenhuma NFS-e de despachante com esta DI no Hub.",
     "Não. Provavelmente é a NFS-e 39463 da Caribbean (R$ 1.000, 21/10), que está no Alvo sem a nota no Hub.", 0,
     "Título 39463 (DocFin 34680) em aberto.", "Conferir a NFS-e 39463 (PDF) para confirmar o processo."),
    ("NF 5265, 5317 e 5318 (Relisys, 30/11 a 15/12)", "Sem NFS-e da Conexão ainda.", "Não. Processos recentes.", 0, "—",
     "Rever quando as NFS-e chegarem."),
    ("Conferências que deram certo", "Nenhuma NFS-e da Conexão ou da Caribbean foi lançada duas vezes no Alvo. As 33 NFS-e de exportação (R$ 800) têm um processo cada, sem repetição. A NFS-e 39098 da Caribbean, que repetia a 39097, foi substituída e não foi lançada.",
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

wb.save(SAIDA)
print("ok", SAIDA, "notas", len(nfs), "nfse", len(nfse))
for x in nfse:
    if x["tipo"] != "Exportação (DU-E)" and not x["nf"]:
        print("sem NF:", x["prest"], x["num"], x["como"])
for n in desp:
    print("NF", n["num"], n["proc_desp"], [(x["num"], x["val"], x["valida"]) for x in n["ligadas"]])
