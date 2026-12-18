import sys
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
from dados import NFSE, ADT, NFE, NFE_OBS, RAZAO, ASSUNTO
from datetime import date
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, PatternFill, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

F = "Arial"
MOEDA = '#,##0.00;(#,##0.00);"-"'
HDR_FILL = PatternFill("solid", fgColor="1F3864")
HDR_FONT = Font(name=F, bold=True, color="FFFFFF", size=10)
BASE = Font(name=F, size=10)
BOLD = Font(name=F, size=10, bold=True)
WARN = PatternFill("solid", fgColor="FCE4D6")
OKF = PatternFill("solid", fgColor="E2EFDA")
thin = Side(style="thin", color="BFBFBF")

def key(p):
    return p if p.startswith("SEM") else f"PROC {p}"

def d(s):
    return date.fromisoformat(s) if s else None

def header(ws, row, cols, widths):
    for i, (c, w) in enumerate(zip(cols, widths), 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.font = HDR_FONT; cell.fill = HDR_FILL
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[row].height = 42

def style_row(ws, row, ncols, money_cols=(), date_cols=(), wrap_cols=()):
    for c in range(1, ncols + 1):
        cell = ws.cell(row=row, column=c)
        cell.font = BASE
        cell.border = Border(bottom=thin)
        cell.alignment = Alignment(vertical="top", wrap_text=c in wrap_cols)
        if c in money_cols: cell.number_format = MOEDA
        if c in date_cols: cell.number_format = "DD/MM/YYYY"

# ---------- parse
nfse = []
for l in NFSE.splitlines():
    n, em, v, proc, pf, duimp, fisco, subst, docfin, movestq, awb = l.split("|")
    nfse.append(dict(n=n, em=em, v=float(v), proc=proc, pf=pf, duimp=duimp, fisco=fisco, subst=subst, docfin=docfin, movestq=movestq))
pf2proc = {}
for x in nfse:
    if x["pf"]: pf2proc.setdefault(x["pf"], x["proc"])
import re
adt = []
for l in ADT.splitlines():
    docfin, doc, em, ve, v, sit, obs = l.split("|", 6)
    m = re.match(r"PROC (\d+)$", doc)
    if m: proc = m.group(1)
    elif re.fullmatch(r"\d{4}", doc): proc = doc
    else:
        pf = re.search(r"PF ?(\d{2,3})-26", obs)
        proc = pf2proc.get(f"PF{int(pf.group(1)):03d}-26", "") if pf else ""
    adt.append(dict(docfin=docfin, doc=doc, em=em, ve=ve, v=float(v), sit=sit, obs=obs, proc=proc))
nfe = []
for l in NFE.splitlines():
    p = l.split("|")
    nfe.append(dict(n=p[0], em=p[1], forn=p[2], v=float(p[3]), duimp=p[4], proc=p[5], pf=p[6],
                    trib=[float(x) for x in p[7:13]], frete=float(p[13])))

razao_nfse = {}
for r in RAZAO:
    for n in [s.strip() for s in r[6].split(",") if s.strip()]:
        razao_nfse.setdefault(n, []).append(r[0])
razao_nfe = {"4999":"0426","5019":"0526","5021":"0626","5022":"0726","5023":"0826","5024":"0926","5029":"1026",
             "5078":"1226","5079":"1426","5157":"1526","5158":"1626","5154":"1726","5120":"1826"}

# ---------- processos
procs = set(x["proc"] for x in nfse) | set(x["proc"] for x in adt if x["proc"]) | set(x["proc"] for x in nfe) | set(r[0] for r in RAZAO)
def ordem(p):
    if p.startswith("SEM"): return (9, p)
    return (0, int(p[:-2]), p)
procs = sorted(procs, key=ordem)

wb = Workbook()
# ===== Como ler
ws0 = wb.active; ws0.title = "Como ler"
linhas = [
 ("Conciliação Conexão Aduanas — numerários e NFS-e × notas de importação", True),
 ("Montada em 18/12/2026, só leitura: nada foi gravado no Alvo nem no Hub.", False),
 ("", False),
 ("Como a Conexão cobra cada importação", True),
 ("1. Numerário: a P&F adianta o dinheiro (título espécie ADT no Alvo, pago por PIX). Cobre tributos, armazenagem, Anvisa, frete e honorários.", False),
 ("2. NFS-e de honorários da Conexão (em geral R$ 1.621 + R$ 575; R$ 852,40 = entrega/handling/CCT), lançadas com 'baixa de adiantamento'.", False),
 ("3. Nota de importação emitida pela P&F (natureza 3.101), com DUIMP, II, IPI, PIS, COFINS, Siscomex e ICMS.", False),
 ("A Conexão devolve a sobra do numerário por PIX ('RECEBIMENTOS CONEXAO' no razão).", False),
 ("", False),
 ("Chave de ligação", True),
 ("O número do processo da Conexão (NNAA, ex.: 2726 = processo 27 de 2026). Está no início da descrição da NFS-e, no título ADT ('PROC 2726')", False),
 ("e nos dados adicionais da nota de importação ('N/REF: 2726'). Quando falta, a ligação é pela referência P&F (PFxxx-26) ou pela DUIMP.", False),
 ("Exportações (NFS-e de R$ 800, PIX 30 dias) ficam fora: não passam por numerário. A Conexão repete números entre importação e exportação.", False),
 ("", False),
 ("Duas visões, lado a lado (aba Por processo)", True),
 ("Documentos (Hub): numerário (títulos ADT) − tributos das notas de importação − NFS-e válidas = sobra, que deve cobrir armazenagem, Anvisa, frete e devolução.", False),
 ("Contabilidade (conta 7600 'Conexão Aduanas – Com Exterior', razão da Alfacont até 11/2026): numerário pago − tributos − NFS-e − outras despesas − devolução = saldo. Processo fechado = saldo zero.", False),
 ("", False),
 ("Fontes", True),
 ("NFS-e: XML no Hub (ambiente nacional). Títulos: espelho de contas a pagar do Hub (fin_parcelas_pagar), lido em 18/12. 'fora da lista' = saiu da lista de abertos do Alvo (pago ou regerado).", False),
 ("Notas de importação: espelho de notas emitidas do Hub (nf_saida). Canceladas ficam fora.", False),
 ("Razão 7600: Balancete P&F, arquivos da Alfacont de 08 a 11/2026 (emitido em 11/12/2026). Dezembro ainda não carregado.", False),
 ("", False),
 ("Abas", True),
 ("Por processo: uma linha por processo, com fórmulas que somam as abas de detalhe. Pendências: o que não fecha e o que fazer.", False),
 ("NFS-e, Numerários, Notas de importação, Razão 7600: o detalhe de cada fonte, com o processo ao qual cada linha foi ligada.", False),
 ("Valores em R$. Fórmulas em preto; os dados vêm das fontes acima.", False),
]
for i, (t, b) in enumerate(linhas, 1):
    c = ws0.cell(row=i, column=1, value=t); c.font = Font(name=F, size=12 if i == 1 else 10, bold=b)
ws0.column_dimensions["A"].width = 150

# ===== NFS-e
ws = wb.create_sheet("NFS-e")
cols = ["NFS-e", "Emissão", "Valor", "Processo", "Ref P&F", "DUIMP na descrição", "Situação no fisco", "MovEstq no Alvo",
        "Título aberto no Alvo (DocFin)", "Baixada na 7600 (processo)", "Entra na conciliação", "Observação"]
header(ws, 1, cols, [8, 11, 12, 13, 11, 18, 13, 11, 14, 18, 12, 60])
r = 2
for x in nfse:
    obs = []
    if x["fisco"] == "substituida": obs.append("Substituída pela 805 no fisco; a 805 entra no lugar dela. Em aberto com a Sandra.")
    if x["subst"]: obs.append("Substitui a 672 (mesmo serviço e valor). Não lançada no Alvo de propósito.")
    if x["fisco"] == "cancelada": obs.append("Cancelada no fisco: não lançar.")
    if x["n"] in ("737", "829"): obs.append("⚠ Mesmo processo (1826/PF024-26), mesma DUIMP e mesmo valor que a " + ("829" if x["n"] == "737" else "737") + ": possível cobrança em dobro.")
    if x["n"] == "743": obs.append("⚠ Baixada duas vezes na 7600 (processos 1626 e 1726).")
    if x["n"] == "738": obs.append("Processo 1726 sem NFS-e de R$ 575 no Hub (a 741 não chegou); na 7600 usaram a 743.")
    if x["n"] == "811": obs.append("Terceira NFS-e do processo 2326 ('NF-E'): confirmar se é devida.")
    if x["n"] in ("801", "803"): obs.append("Lançada pelo console em 18/12 (DocFin do retorno; o espelho ainda não leu).")
    baix = razao_nfse.get(x["n"], [])
    vals = [int(x["n"]), d(x["em"]), x["v"], key(x["proc"]), x["pf"], x["duimp"], x["fisco"], x["movestq"] or "não lançada",
            x["docfin"] or ("—" if x["fisco"] == "cancelada" else "sem título"), ", ".join(baix) if baix else "não",
            "Não" if x["fisco"] in ("cancelada", "substituida") else "Sim", " ".join(obs)]
    for c, v in enumerate(vals, 1): ws.cell(row=r, column=c, value=v)
    style_row(ws, r, len(cols), money_cols=(3,), date_cols=(2,), wrap_cols=(12,))
    if obs and "⚠" in " ".join(obs):
        for c in range(1, len(cols) + 1): ws.cell(row=r, column=c).fill = WARN
    r += 1
ws.freeze_panes = "B2"; ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{r-1}"
NFSE_LAST = r - 1

# ===== Numerários
ws = wb.create_sheet("Numerários")
cols = ["Título ADT (DocFin)", "Documento", "Emissão", "Vencimento", "Situação no espelho do Hub", "Valor", "Referência no título",
        "Processo", "PIX na 7600", "Observação"]
header(ws, 1, cols, [11, 12, 11, 11, 20, 13, 62, 13, 22, 50])
pix = {r_[0]: (r_[2], r_[3]) for r_ in RAZAO if r_[3]}
r = 2
for x in adt:
    obs = ""
    if x["doc"] == "PROC 9226": obs = "⚠ Observação igual à do PROC 10326: conferir se é duplicidade ou digitação."
    if x["doc"] == "PROC 2026": obs = "⚠ Na 7600 há PIX de R$ 72.494,20 em 03/11 (vencimento deste título) sem referência; diferença de R$ 29.345,66."
    if x["proc"] in ("2626", "2226", "2726", "2526", "1926", "3326"): obs = obs or "Pago em dezembro: a contabilidade de 12/2026 ainda não chegou."
    if x["proc"] in ("10326", "9226"): obs = obs or "Em aberto no Alvo."
    px = pix.get(x["proc"])
    pix_txt = f"{d(px[0]).strftime('%d/%m')} R$ {px[1]:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") if px and x["proc"] not in ("2026",) else ("ver observação" if x["proc"] == "2026" else "")
    sit = "aberto" if x["sit"] == "aberto" else "fora da lista desde " + d(x["sit"][-10:]).strftime("%d/%m")
    vals = [int(x["docfin"]), x["doc"], d(x["em"]), d(x["ve"]), sit, x["v"], x["obs"], key(x["proc"]), pix_txt, obs]
    for c, v in enumerate(vals, 1): ws.cell(row=r, column=c, value=v)
    style_row(ws, r, len(cols), money_cols=(6,), date_cols=(3, 4), wrap_cols=(7, 10))
    if "⚠" in obs:
        for c in range(1, len(cols) + 1): ws.cell(row=r, column=c).fill = WARN
    r += 1
ADT_LAST = r - 1
r += 1
ws.cell(row=r, column=1, value="Numerários de agosto/setembro que só aparecem no razão (anteriores ao espelho do Hub) — não somam na coluna Valor acima:").font = BOLD
r += 1
for p, txt, dt, v in [("0126", "4173-NFMG — RELISYS PO 3408 / AWB 15750089023", "2026-08-25", 6796.64),
                      ("0226", "4177-NFMG — RELISYS PO 3408 E 3866 / AWB 15766232025", "2026-09-08", 8697.79),
                      ("0426", "4178-NFMG — MICROLUMEN PO 4704 / AWB 2823564866 / DUIMP 26BR0001629572-3", "2026-09-08", 9060.09)]:
    vals = ["—", txt.split(" — ")[0], d(dt), None, "só no razão", None, txt, key(p), f"{d(dt).strftime('%d/%m')} R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", "."), "Ligado pelo PO e pelas NFS-e do processo."]
    for c, val in enumerate(vals, 1): ws.cell(row=r, column=c, value=val)
    style_row(ws, r, len(cols), money_cols=(6,), date_cols=(3, 4), wrap_cols=(7, 10))
    r += 1
ws.freeze_panes = "B2"

# ===== Notas de importação
ws = wb.create_sheet("Notas de importação")
cols = ["Nota", "Emissão", "Fornecedor", "Valor da nota", "DUIMP (campo do Alvo)", "Processo", "Ref P&F", "II", "IPI", "PIS", "COFINS",
        "Siscomex", "ICMS", "Frete internacional na nota", "Tributos pagos pelo numerário", "Na 7600 (processo)", "Observação"]
header(ws, 1, cols, [8, 11, 26, 13, 18, 13, 11, 11, 11, 10, 11, 10, 11, 13, 14, 12, 55])
r = 2
for x in nfe:
    vals = [int(x["n"]), d(x["em"]), x["forn"], x["v"], x["duimp"], key(x["proc"]), x["pf"], *x["trib"], x["frete"],
            f"=SUM(H{r}:M{r})", key(razao_nfe[x["n"]]) if x["n"] in razao_nfe else "não", NFE_OBS.get(x["n"], "")]
    for c, v in enumerate(vals, 1): ws.cell(row=r, column=c, value=v)
    style_row(ws, r, len(cols), money_cols=(4, 8, 9, 10, 11, 12, 13, 14, 15), date_cols=(2,), wrap_cols=(17,))
    if x["n"] == "5154":
        for c in range(1, len(cols) + 1): ws.cell(row=r, column=c).fill = WARN
    r += 1
NFE_LAST = r - 1
ws.freeze_panes = "B2"; ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{NFE_LAST}"

# ===== Razão 7600
ws = wb.create_sheet("Razão 7600")
cols = ["Processo", "DUIMP / referência no histórico", "Primeira data", "Numerário pago", "Tributos baixados", "NFS-e baixadas (R$)",
        "NFS-e baixadas (nºs)", "Armazenagem, Anvisa, frete e outros", "Devolução da Conexão", "Saldo", "Como foi ligado ao processo"]
header(ws, 1, cols, [24, 40, 11, 13, 13, 13, 12, 15, 13, 13, 70])
r = 2
for x in RAZAO:
    vals = [key(x[0]), x[1], d(x[2]), x[3], x[4], x[5], x[6], x[7], x[8], f"=D{r}-E{r}-F{r}-H{r}-I{r}", x[9]]
    for c, v in enumerate(vals, 1): ws.cell(row=r, column=c, value=v)
    style_row(ws, r, len(cols), money_cols=(4, 5, 6, 8, 9, 10), date_cols=(3,), wrap_cols=(2, 11))
    r += 1
RZ_LAST = r - 1
ws.cell(row=r, column=1, value="Total").font = BOLD
for c in (4, 5, 6, 8, 9, 10):
    L = get_column_letter(c)
    cell = ws.cell(row=r, column=c, value=f"=SUM({L}2:{L}{RZ_LAST})"); cell.font = BOLD; cell.number_format = MOEDA
ws.cell(row=r, column=11, value="O saldo total deve ser igual ao saldo da conta 7600 no balancete de 30/11/2026: R$ 121.935,22 (devedor).").font = BASE
RZ_TOTAL = r
ws.cell(row=r + 1, column=10, value=121935.22).number_format = MOEDA
ws.cell(row=r + 1, column=10).font = Font(name=F, size=10, color="0000FF")
ws.cell(row=r + 1, column=11, value="Saldo da 7600 no balancete de 11/2026 (fonte: Balancete P&F, buscar_contas 7600).").font = BASE
ws.cell(row=r + 2, column=10, value=f"=J{r}-J{r+1}").number_format = MOEDA
ws.cell(row=r + 2, column=11, value="Diferença (deve ser zero).").font = BASE
ws.freeze_panes = "B2"

# ===== Por processo
ws = wb.create_sheet("Por processo", 1)
cols = ["Processo", "Assunto", "Ref P&F", "DUIMP", "Notas de importação",
        "Numerário (títulos ADT no espelho do Hub)", "Tributos nas notas", "NFS-e válidas", "Sobra do numerário (Hub)",
        "Numerário pago (7600)", "Tributos baixados (7600)", "NFS-e baixadas (7600)", "Armazenagem, Anvisa, frete (7600)", "Devolução da Conexão (7600)", "Saldo na 7600",
        "Tributos: nota − 7600", "Sobra − (outras + devolução)", "NFS-e emitidas", "NFS-e baixadas na 7600", "Situação", "Observação"]
header(ws, 1, cols, [22, 28, 10, 18, 11, 13, 13, 12, 13, 13, 13, 12, 13, 13, 13, 12, 13, 22, 16, 30, 55])
ws.row_dimensions[1].height = 54
OBS = {
 "0126": "Numerário de agosto (R$ 6.796,64) sem prestação de contas na 7600; nota 4972 e NFS-e 660/691 não baixadas.",
 "0226": "Numerário de setembro (R$ 8.697,79) sem prestação de contas na 7600; nota 5005 e NFS-e 661/692 não baixadas.",
 "0426": "Fechado. ICMS na 7600 (R$ 5.482,48) R$ 107,60 maior que o da nota 4999 (R$ 5.374,88).",
 "0326": "Só a NFS-e 662 (Maverik/Anvisa); sem numerário nem nota de importação ligados.",
 "1126": "Numerário pago (R$ 14.717,12) e nota 5030 emitida, mas nada baixado na 7600.",
 "1326": "Numerário de R$ 3.678,94 e nota 5193 (Lenzing); NFS-e 805 (substitui a 672) e 806. Nada baixado na 7600.",
 "1526": "Fechado. Devolução grande (R$ 8.854,59): II e IPI zerados na nota.",
 "1626": "Fechado na 7600, mas com a NFS-e 743 também usada no 1726.",
 "1726": "Fechado na 7600 usando a NFS-e 743, que é do 1626: por isso a coluna 'Sobra − (outras + devolução)' mostra R$ 575. Falta a NFS-e de R$ 575 deste processo. A nota 5154 tem DUIMP errada no Alvo.",
 "1826": "⚠ Duas NFS-e de R$ 1.621 (737 e 829) para o mesmo processo. Na 7600 sobram R$ 8.332,10 (NFS-e não baixadas).",
 "2026": "⚠ Numerário de R$ 101.839,86; na 7600 só um PIX de R$ 72.494,20 sem referência na mesma data. Sobra grande pelos documentos: o numerário deve incluir mais do que tributos e honorários.",
 "2126": "Só a nota 5317 (dezembro); sem numerário nem NFS-e no Hub ainda.",
 "2926": "Só a nota 5265 (PF103-26); sem numerário nem NFS-e no Hub ainda.",
 "3026": "Só a nota 5318 (PF080-26); sem numerário nem NFS-e no Hub ainda.",
 "2326": "Três NFS-e (809, 810, 811). Numerário não identificado no Hub.",
 "2426": "Numerário de R$ 8.490,23 pago em 17/11; nota 5232 e NFS-e 801/803 ainda não baixadas na 7600.",
 "2726": "Numerário pago em dezembro; NFS-e 815 cancelada no fisco.",
 "SEM PROCESSO – PIX 03/11": "⚠ PIX sem referência; provável numerário do PROC 2026. Confirmar no extrato e com a Conexão.",
 "SEM PROCESSO – AXIS": "⚠ Pagamento de outro fornecedor na conta da Conexão: Alfacont reclassificar.",
}
r = 2
for p in procs:
    k = key(p)
    nf = [x["n"] for x in nfe if x["proc"] == p]
    du = sorted(set([x["duimp"] for x in nfe if x["proc"] == p and x["duimp"]] + [x["duimp"] for x in nfse if x["proc"] == p and x["duimp"]]))
    pf = next((x["pf"] for x in nfse if x["proc"] == p and x["pf"]), next((x["pf"] for x in nfe if x["proc"] == p and x["pf"]), ""))
    emit = [x["n"] for x in nfse if x["proc"] == p and x["fisco"] not in ("cancelada",)]
    baix = [n for n, ps in razao_nfse.items() for q in ps if q == p]
    vals = [k, ASSUNTO.get(p, ""), pf, ", ".join(du), ", ".join(nf),
            f"=SUMIFS(Numerários!$F$2:$F${ADT_LAST},Numerários!$H$2:$H${ADT_LAST},$A{r})",
            f"=SUMIFS('Notas de importação'!$O$2:$O${NFE_LAST},'Notas de importação'!$F$2:$F${NFE_LAST},$A{r})",
            f"=SUMIFS('NFS-e'!$C$2:$C${NFSE_LAST},'NFS-e'!$D$2:$D${NFSE_LAST},$A{r},'NFS-e'!$K$2:$K${NFSE_LAST},\"Sim\")",
            f"=IF(F{r}>0,F{r}-G{r}-H{r},\"\")",
            f"=SUMIFS('Razão 7600'!$D$2:$D${RZ_LAST},'Razão 7600'!$A$2:$A${RZ_LAST},$A{r})",
            f"=SUMIFS('Razão 7600'!$E$2:$E${RZ_LAST},'Razão 7600'!$A$2:$A${RZ_LAST},$A{r})",
            f"=SUMIFS('Razão 7600'!$F$2:$F${RZ_LAST},'Razão 7600'!$A$2:$A${RZ_LAST},$A{r})",
            f"=SUMIFS('Razão 7600'!$H$2:$H${RZ_LAST},'Razão 7600'!$A$2:$A${RZ_LAST},$A{r})",
            f"=SUMIFS('Razão 7600'!$I$2:$I${RZ_LAST},'Razão 7600'!$A$2:$A${RZ_LAST},$A{r})",
            f"=J{r}-K{r}-L{r}-M{r}-N{r}",
            f"=IF(K{r}>0,G{r}-K{r},\"\")",
            f"=IF(AND(F{r}>0,ABS(O{r})<0.05,J{r}>0),I{r}-M{r}-N{r},\"\")",
            ", ".join(emit), ", ".join(sorted(set(baix))),
            f"=IF(AND(J{r}=0,M{r}>0),\"Lançamento sem numerário na 7600\",IF(J{r}=0,IF(F{r}>0,\"Numerário fora da 7600 (pago em dez. ou PIX não identificado)\",\"Sem numerário identificado\"),IF(ABS(O{r})<0.05,\"Fechado na 7600\",IF(K{r}+L{r}+M{r}+N{r}=0,\"Numerário sem prestação de contas\",\"Prestação de contas parcial\"))))",
            OBS.get(p, "")]
    for c, v in enumerate(vals, 1): ws.cell(row=r, column=c, value=v)
    style_row(ws, r, len(cols), money_cols=tuple(range(6, 18)), wrap_cols=(2, 4, 18, 19, 20, 21))
    for c in (9, 15, 17): ws.cell(row=r, column=c).font = BOLD
    if "⚠" in OBS.get(p, ""):
        for c in range(1, len(cols) + 1): ws.cell(row=r, column=c).fill = WARN
    r += 1
PP_LAST = r - 1
ws.cell(row=r, column=1, value="Total").font = BOLD
for c in range(6, 16):
    L = get_column_letter(c)
    cell = ws.cell(row=r, column=c, value=f"=SUM({L}2:{L}{PP_LAST})"); cell.font = BOLD; cell.number_format = MOEDA
ws.cell(row=r + 1, column=1, value="Conferência: o total da coluna 'Saldo na 7600' deve ser igual ao saldo da conta 7600 em 30/11/2026.").font = BASE
ws.cell(row=r + 1, column=15, value=f"=O{r}-'Razão 7600'!J{RZ_TOTAL+1}").number_format = MOEDA
ws.cell(row=r + 1, column=14, value="Diferença:").font = BASE
ws.freeze_panes = "C2"; ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{PP_LAST}"

# ===== Pendências
ws = wb.create_sheet("Pendências", 2)
cols = ["#", "Pendência", "Valor", "Processo", "O que fazer", "Com quem"]
header(ws, 1, cols, [4, 70, 13, 16, 60, 20])
PEND = [
 ("NFS-e 829 (10/12) repete o processo da 737 (03/11): mesmo processo 1826 / PF024-26, mesma DUIMP e mesmo valor. A 829 foi lançada pelo console em 17/12.", 1621.00, "PROC 1826", "Confirmar com a Conexão se é cobrança em dobro. Se for, cancelar a 829 no fisco e excluir o lançamento MovEstq 23351 (DocFin 37125).", "Conexão / Pedro"),
 ("PIX de R$ 72.494,20 em 03/11 na 7600 sem referência. O numerário PROC 2026 (Meko) é de R$ 101.839,86 e vencia em 03/11.", 29345.66, "PROC 2026", "Conferir no extrato do Itaú o que foi pago em 03/11 e o que falta do PROC 2026.", "Financeiro"),
 ("NFS-e 743 baixada duas vezes na 7600 (processos 1626 e 1726). O 1726 não tem NFS-e de R$ 575 no Hub; a 741 não chegou.", 575.00, "PROC 1726", "Pedir a NFS-e do processo 1726 à Conexão; Alfacont corrigir a baixa duplicada.", "Conexão / Alfacont"),
 ("Numerários pagos sem prestação de contas na 7600: 0126 (R$ 6.796,64), 0226 (R$ 8.697,79), 1126 (R$ 14.717,12), 1326 (R$ 3.678,94), 2426 (R$ 8.490,23).", 42380.72, "vários", "Pedir à Conexão a prestação de contas (demonstrativo do numerário) de cada processo; Alfacont baixar tributos, NFS-e e despesas.", "Conexão / Alfacont"),
 ("Processo 1826 com prestação parcial: sobram R$ 8.332,10 na 7600 (NFS-e 737/829 não baixadas).", 8332.10, "PROC 1826", "Junto com a pendência 1: definir as NFS-e devidas e pedir a devolução do saldo, se houver.", "Conexão / Alfacont"),
 ("Pagamento da Axis Shipping (NF 1467) lançado na conta da Conexão (7600).", 1271.80, "—", "Alfacont reclassificar para a conta da Axis.", "Alfacont"),
 ("No Alvo, os títulos das NFS-e com baixa de adiantamento nunca são baixados, mesmo os já compensados na contabilidade (ex.: 664 e 700). São 46 em aberto.", 52835.80, "vários", "Definir a rotina: baixar no Alvo contra o adiantamento (ADT) de cada processo, ou deixar só na contabilidade e tirar do contas a pagar.", "Pedro"),
 ("NFS-e 805 substitui a 672 (já lançada e contabilizada em 09/2026).", 1621.00, "PROC 1326", "Aguardando a Sandra (e-mail de 18/12).", "Sandra"),
 ("Título ADT PROC 9226 com a mesma observação do PROC 10326 (Relisys, PO 3408 e 3866).", 3085.21, "PROC 9226", "Conferir se é duplicidade ou erro de digitação na observação.", "Financeiro"),
 ("Processo 2326 com três NFS-e (809, 810 e 811 'NF-E').", 575.00, "PROC 2326", "Confirmar se a terceira (811) é devida.", "Conexão"),
 ("Nota 5154: o campo DUIMP no Alvo traz a DUIMP da 5079; a certa (26BR0002073556-2) está nos dados adicionais.", None, "PROC 1726", "Corrigir o campo no Alvo.", "Fiscal"),
 ("Processos com numerário pago em dezembro (1926, 2226, 2526, 2626, 2726, 3326) e notas de dezembro (2126, 2926, 3026): a contabilidade de 12/2026 ainda não chegou.", None, "vários", "Reconferir quando o razão de 12/2026 for carregado.", "Alfacont"),
]
for i, (t, v, p, a, q) in enumerate(PEND, 1):
    vals = [i, t, v, p, a, q]
    for c, val in enumerate(vals, 1): ws.cell(row=i + 1, column=c, value=val)
    style_row(ws, i + 1, len(cols), money_cols=(3,), wrap_cols=(2, 5))
ws.freeze_panes = "B2"

for s in wb.worksheets:
    s.sheet_view.zoomScale = 90
out = "conciliacao-conexao-2026-12-18.xlsx"
wb.save(out); print(out, len(procs), "processos")
