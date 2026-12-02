# -*- coding: utf-8 -*-
# Relatório de PERFIL DE LITIGÂNCIA — para buscas por nome da parte, CPF/CNPJ, OAB ou
# nome do advogado. NÃO altera report_full.py: reusa temas, CSS, métricas e helpers de
# gráfico de lá; só adiciona o que é específico de "perfil de uma entidade" (detecção de
# polo, êxito sob a ótica do alvo, contrapartes, advogados próprios/adversários).
import os, re, sys, unicodedata, difflib, datetime
from collections import Counter
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import report_full as RF  # noqa: E402

# ---------------- normalização / matching de nomes ----------------
def norm(s):
    if s is None or (isinstance(s, float) and pd.isna(s)): return ''
    s = unicodedata.normalize('NFKD', str(s)).encode('ascii', 'ignore').decode()
    s = re.sub(r'[^A-Za-z0-9 ]', ' ', s).upper()
    s = re.sub(r'\bS\s*A\b', 'SA', s)
    return re.sub(r'\s+', ' ', s).strip()

def name_ratio(a, b):
    a, b = norm(a), norm(b)
    if not a or not b: return 0.0
    if a in b or b in a: return 0.92
    return difflib.SequenceMatcher(None, a, b).ratio()

MAXI = 7
def parte_cols(i): return (f'P1_Parte_{i}_Tipo', f'P1_Parte_{i}_Nome')
def adv_cols(i): return (f'P1_Adv_{i}_Tipo', f'P1_Adv_{i}_Nome')

AUTOR_PFX = ('reqte', 'exeqte', 'embargte', 'autor', 'reconvinte', 'apelante', 'agravante', 'exequen')
REU_PFX = ('reqdo', 'reqda', 'exectdo', 'exectda', 'embargdo', 'embargda', 'reu', 'ré', 'executad', 'apelad', 'agravad')
def polo_of_tipo(tipo):
    t = norm(tipo).lower()
    if any(t.startswith(p.upper().lower()) or t.startswith(p) for p in AUTOR_PFX): return 'autor'
    if any(t.startswith(p.upper().lower()) or t.startswith(p) for p in REU_PFX): return 'reu'
    return 'indefinido'

def opp_polo(tp):
    """Polo oposto ao do alvo (para separar contrapartes/adversários de co-partes do mesmo lado)."""
    return 'reu' if tp == 'autor' else ('autor' if tp == 'reu' else None)

# ---------------- reparse do partes_raw (fonte completa: várias adv por parte) ----------------
# As colunas estruturadas P1_Adv_i costumam guardar só o 1º advogado de cada parte; quando uma
# parte tem vários advogados, os demais somem. O texto bruto `partes_raw` tem todos — então o
# reparse abaixo reconstrói P1_Parte_i / P1_Adv_i (advogados de cada parte juntos por ' ; ').
_ADV_RX = re.compile(r'(?:advogad[oa]s?|adv\.?|advogad[oa]\s*\(a\))\s*:?\s*(.+)', re.I)
def parse_partes_raw(raw):
    if raw is None or (isinstance(raw, float) and pd.isna(raw)): return []
    txt = str(raw).replace('\xa0', ' ')
    out = []
    for line in re.split(r'[\r\n]+', txt):
        line = line.strip()
        if not line: continue
        segs = [s.strip() for s in line.split('|')]
        m = re.match(r'([^:]{1,45}):\s*(.+)', segs[0])
        if not m: continue
        tipo, nome = m.group(1).strip(), m.group(2).strip()
        advs = []
        for s in segs[1:]:
            am = _ADV_RX.match(s)
            if am and am.group(1).strip(): advs.append(am.group(1).strip())
        if nome: out.append((tipo, nome, advs))
    return out

def split_advs(field):
    if field is None or (isinstance(field, float) and pd.isna(field)): return []
    return [s.strip() for s in str(field).split(' ; ') if s.strip()]

def field_best_adv_ratio(field, canonical):
    best = 0.0
    for a in split_advs(field):
        r = name_ratio(a, canonical)
        if r > best: best = r
    return best

def rebuild_parties(df):
    """Reconstrói P1_Parte_i/P1_Adv_i a partir do partes_raw (todos os advogados de cada parte).
    Linhas sem partes_raw parseável mantêm as colunas originais."""
    if 'partes_raw' not in df.columns: return df
    df = df.copy()
    parsed = [parse_partes_raw(x) for x in df['partes_raw']]
    for i in range(1, MAXI + 1):
        ct, cn, ca = f'P1_Parte_{i}_Tipo', f'P1_Parte_{i}_Nome', f'P1_Adv_{i}_Nome'
        old_t = df[ct] if ct in df.columns else pd.Series([None] * len(df))
        old_n = df[cn] if cn in df.columns else pd.Series([None] * len(df))
        old_a = df[ca] if ca in df.columns else pd.Series([None] * len(df))
        tp, nm, ad = [], [], []
        for pos, parties in enumerate(parsed):
            if not parties:  # mantém original
                tp.append(old_t.iat[pos]); nm.append(old_n.iat[pos]); ad.append(old_a.iat[pos]); continue
            if i <= len(parties):
                t, n, a = parties[i - 1]
                tp.append(t); nm.append(n); ad.append(' ; '.join(a) if a else None)
            else:
                tp.append(None); nm.append(None); ad.append(None)
        df[ct] = tp; df[cn] = nm; df[ca] = ad
    return df

# ---------------- resolução do nome canônico do alvo ----------------
def resolve_target(df, mode, query, kind=None):
    """Retorna (nome_canonico, kind) — kind='parte' (busca por nome/CPF/CNPJ) ou 'adv' (OAB/nome de advogado).
    kind pode ser forçado (relatório escolhido pelo usuário); se None, é inferido pelo modo de busca."""
    if kind is None:
        kind = 'adv' if mode in ('NUMOAB', 'NMADVOGADO') else 'parte'
    cols = [adv_cols(i)[1] for i in range(1, MAXI + 1)] if kind == 'adv' else [parte_cols(i)[1] for i in range(1, MAXI + 1)]
    cols = [c for c in cols if c in df.columns]
    raw_names = pd.concat([df[c] for c in cols], ignore_index=True).dropna().astype(str)
    if kind == 'adv':  # cada célula pode ter vários advogados juntos → separa
        exploded = []
        for v in raw_names:
            exploded.extend(split_advs(v))
        all_names = pd.Series(exploded, dtype=object)
    else:
        all_names = raw_names
    all_names = all_names[all_names.str.strip().str.len() > 2]
    if mode in ('DOCPARTE', 'NUMOAB'):
        # busca por documento/nº OAB: o alvo é quem aparece em quase todos os processos —
        # não temos o documento nas colunas públicas, então inferimos pelo nome mais frequente.
        vc = all_names.value_counts()
        return (vc.index[0] if len(vc) else (query or ''), kind)
    # busca por nome (parte ou advogado): usa a query como âncora e pega a grafia mais
    # frequente entre os nomes que "batem" com ela (cobre variações de escrita).
    matches = all_names[all_names.map(lambda n: name_ratio(n, query) >= 0.72)]
    if len(matches):
        return (matches.value_counts().index[0], kind)
    return (query or '', kind)

# ---------------- classificação de polo por processo ----------------
def classify_rows(df, canonical, kind, thresh=0.72):
    n = len(df)
    polo = ['indefinido'] * n
    matched = [False] * n
    match_idx = [None] * n  # índice (1..7) da coluna onde o alvo foi encontrado
    cols = range(1, MAXI + 1)
    for pos in range(n):
        row = df.iloc[pos]
        best = None
        if kind == 'parte':
            for i in cols:
                tc, nc = parte_cols(i)
                if nc not in df.columns: continue
                nome = row.get(nc)
                if pd.isna(nome): continue
                r = name_ratio(nome, canonical)
                if r >= thresh and (best is None or r > best[0]):
                    best = (r, i, row.get(tc))
        else:  # kind == 'adv' -> o alvo é o advogado; o polo é o do cliente dele (mesmo índice)
            for i in cols:
                ta, na = adv_cols(i)
                if na not in df.columns: continue
                field = row.get(na)
                if pd.isna(field): continue
                r = field_best_adv_ratio(field, canonical)  # cada parte pode ter vários advogados
                if r >= thresh and (best is None or r > best[0]):
                    tc, _ = parte_cols(i)
                    best = (r, i, row.get(tc) if tc in df.columns else None)
        if best:
            matched[pos] = True
            match_idx[pos] = best[1]
            polo[pos] = polo_of_tipo(best[2]) if best[2] is not None else 'indefinido'
    out = df.copy()
    out['_polo'] = polo
    out['_matched'] = matched
    out['_idx'] = match_idx
    return out

# ---------------- contrapartes e advogados (excluindo o alvo) ----------------
def counterparties(df, canonical):
    """Contrapartes = partes de POLO OPOSTO ao do alvo (co-autores/co-réus do mesmo lado não entram)."""
    c = Counter()
    for i in range(1, MAXI + 1):
        tc, nc = parte_cols(i)
        if nc not in df.columns: continue
        has_tc = tc in df.columns
        for pos in range(len(df)):
            idx = df['_idx'].iat[pos]
            if idx == i: continue  # é o próprio alvo nesse processo
            opp = opp_polo(df['_polo'].iat[pos])
            if opp is not None and has_tc and polo_of_tipo(df[tc].iat[pos]) != opp:
                continue  # mesma parte do mesmo lado do alvo → não é contraparte
            nome = df[nc].iat[pos]
            if pd.isna(nome): continue
            nm = RF.clean_nm(nome)
            if nm and name_ratio(nm, canonical) < 0.72 and nm.lower() not in RF._STOP_ADV:
                c[nm] += 1
    return [(k, v) for k, v in c.most_common(30)][:12]

def lawyers_side(df, side_indices_is_own):
    """side_indices_is_own=True -> advogados do PRÓPRIO alvo (mesmo índice do match);
    False -> advogados ADVERSÁRIOS (índice diferente do match)."""
    c = Counter()
    for i in range(1, MAXI + 1):
        tc, _ = parte_cols(i)
        _, na = adv_cols(i)
        if na not in df.columns: continue
        has_tc = tc in df.columns
        for pos in range(len(df)):
            idx = df['_idx'].iat[pos]
            if idx is None: continue
            if side_indices_is_own:
                if i != idx: continue  # advogados da própria parte do alvo
            else:
                # adversários = advogados de parte de POLO OPOSTO ao do alvo
                opp = opp_polo(df['_polo'].iat[pos])
                if opp is not None:
                    if not has_tc or polo_of_tipo(df[tc].iat[pos]) != opp: continue
                elif i == idx:
                    continue
            field = df[na].iat[pos]
            if pd.isna(field): continue
            for nome in split_advs(field):
                nm = RF.clean_nm(nome)
                if nm and nm.lower() not in RF._STOP_ADV: c[nm] += 1
    return [(k, v) for k, v in c.most_common(30)][:12]

def clients_of_lawyer(df):
    """Quando o alvo é advogado: as partes que ele representa (mesmo índice do match)."""
    c = Counter()
    for i in range(1, MAXI + 1):
        _, nc = parte_cols(i)
        if nc not in df.columns: continue
        for pos in range(len(df)):
            if df['_idx'].iat[pos] != i: continue
            nome = df[nc].iat[pos]
            if pd.isna(nome): continue
            nm = RF.clean_nm(nome)
            if nm: c[nm] += 1
    return [(k, v) for k, v in c.most_common(30)][:12]

# ---------------- êxito sob a ótica do alvo ----------------
# O refinamento do "extinto" pelos incisos do CPC (487/924/485) vive em report_full (RF)
# e é reusado aqui — a diferença é que, para o perfil, precisamos do desfecho DISTINTO
# (Pagamento/Prescrição) para invertê-lo conforme o polo (autor × réu).
FAV_ORDER = ['Favorável', 'Parcialmente favorável', 'Desfavorável', 'Acordo/Homolog.', 'Extinto', 'Outros']
FAV_COLORS_KEY = {'Favorável': 'Procedente', 'Parcialmente favorável': 'Parcial', 'Desfavorável': 'Improcedente',
                  'Acordo/Homolog.': 'Acordo/Homolog.', 'Extinto': 'Extinto', 'Outros': 'Outros'}

def eff_bucket(row):
    """Bucket de mérito refinado (distinto): se 'extinto', usa o inciso do dispositivo via RF."""
    bk = RF.bucket(row.get('resultado_sentenca'))
    if bk == 'Extinto':
        return {'Pagamento': 'Pagamento', 'Acordo': 'Acordo/Homolog.',
                'Perda': 'Prescricao', 'SemMerito': 'Extinto'}[RF.refine_extinto(row.get('inteiro_teor_sentenca'))]
    return bk

def recode_favoravel(bk, polo):
    if bk == 'Acordo/Homolog.': return 'Acordo/Homolog.'
    if bk == 'Extinto': return 'Extinto'  # sem mérito — neutro (nem vitória nem derrota)
    if bk == 'Outros': return 'Outros'
    if bk == 'Pagamento':   # satisfação da obrigação (924 II): exequente recebeu
        return 'Desfavorável' if polo == 'reu' else 'Favorável'
    if bk == 'Prescricao':  # prescrição/decadência/renúncia (487 II, 924 IV/V): autor perde o mérito
        return 'Favorável' if polo == 'reu' else 'Desfavorável'
    if polo == 'reu':
        return {'Procedente': 'Desfavorável', 'Parcial': 'Parcialmente favorável', 'Improcedente': 'Favorável'}.get(bk, 'Outros')
    # autor OU indefinido: leitura padrão (favorável ao autor)
    return {'Procedente': 'Favorável', 'Parcial': 'Parcialmente favorável', 'Improcedente': 'Desfavorável'}.get(bk, 'Outros')

# ---------------- desempenho por recorte (êxito recodificado pela ótica do alvo) ----------------
_FAV_SET = ('Favorável', 'Parcialmente favorável')
def _fav_flag(row):
    return recode_favoravel(eff_bucket(row), row['_polo']) in _FAV_SET

def exito_alvo_por(msent, col, minc=3):
    """% de êxito (ótica do alvo) por categoria, entre os casos com sentença e polo."""
    if col not in msent.columns or not len(msent): return []
    key = msent[col].fillna('N/I').astype(str).str.slice(0, 28)
    rows = []
    for k in key.value_counts().index:
        sub = msent[key == k]
        if len(sub) >= minc and k.lower() not in ('n/i', 'nan'):
            rows.append((k, round(100 * sub.apply(_fav_flag, axis=1).mean())))
    return sorted(rows, key=lambda x: -x[1])

def foro_perf(msent, col, minc=3):
    """(foro, nº de casos, % de êxito) ordenado por volume — 'onde o alvo mais atua'."""
    if col not in msent.columns or not len(msent): return []
    key = msent[col].fillna('N/I').astype(str).str.slice(0, 30)
    rows = []
    for k in key.value_counts().index:
        sub = msent[key == k]
        if len(sub) >= minc and k.lower() not in ('n/i', 'nan'):
            rows.append((k, int(len(sub)), round(100 * sub.apply(_fav_flag, axis=1).mean())))
    return rows[:10]  # já vem por volume (value_counts)

def confrontos_adv(dfx, minc=3):
    """Placar do alvo (advogado) contra cada advogado adversário: (nome, nº, % vitória do cliente)."""
    tot, win = Counter(), Counter()
    for pos in range(len(dfx)):
        row = dfx.iloc[pos]
        if not row['_matched'] or row['_polo'] not in ('autor', 'reu') or row.get('tem_sentenca') != True: continue
        fav = _fav_flag(row); idx = row['_idx']; seen = set(); opp = opp_polo(row['_polo'])
        for i in range(1, MAXI + 1):
            if i == idx: continue
            tc, na = parte_cols(i)[0], adv_cols(i)[1]
            if na not in dfx.columns: continue
            if opp is not None and tc in dfx.columns and polo_of_tipo(row.get(tc)) != opp: continue  # só adversários
            field = row.get(na)
            if pd.isna(field): continue
            for nome in split_advs(field):
                nm = RF.clean_nm(nome)
                if not nm or nm.lower() in RF._STOP_ADV or nm in seen: continue
                seen.add(nm); tot[nm] += 1
                if fav: win[nm] += 1
    rows = [(k, tot[k], round(100 * win[k] / tot[k])) for k in tot if tot[k] >= minc]
    return sorted(rows, key=lambda x: -x[1])[:10]

def own_lawyers_perf(dfx, minc=3):
    """Advogados que representam o alvo (parte) e seu desempenho: (nome, nº, % êxito)."""
    tot, win = Counter(), Counter()
    for pos in range(len(dfx)):
        row = dfx.iloc[pos]
        if not row['_matched'] or row['_polo'] not in ('autor', 'reu') or row.get('tem_sentenca') != True: continue
        fav = _fav_flag(row); idx = int(row['_idx'])
        _, na = adv_cols(idx)
        if na not in dfx.columns: continue
        field = row.get(na)
        if pd.isna(field): continue
        for nome in split_advs(field):
            nm = RF.clean_nm(nome)
            if not nm or nm.lower() in RF._STOP_ADV: continue
            tot[nm] += 1
            if fav: win[nm] += 1
    rows = [(k, tot[k], round(100 * win[k] / tot[k])) for k in tot if tot[k] >= minc]
    return sorted(rows, key=lambda x: -x[1])[:10]

def _recurso_bucket(r):
    s = str(r).lower()
    if 'parcial' in s: return 'Parcial'
    if 'improv' in s or 'mantid' in s or 'negad' in s or 'nao prov' in s: return 'Improvido (mantida)'
    if 'prov' in s or 'reform' in s: return 'Provido (reforma)'
    return 'Outros/N/I'
def recurso_dist(mrows):
    sub = mrows[mrows['tem_segundo_grau'] == True] if 'tem_segundo_grau' in mrows.columns else mrows.iloc[0:0]
    if not len(sub) or 'resultado_recurso' not in sub.columns: return []
    vc = sub['resultado_recurso'].map(_recurso_bucket).value_counts()
    return [(k, int(vc.get(k, 0))) for k in ['Provido (reforma)', 'Improvido (mantida)', 'Parcial', 'Outros/N/I'] if vc.get(k, 0) > 0]

def _distintos_share(dfx, canonical, own):
    """Conta contrapartes (own=False) ou clientes (own=True) distintos + share dos top-5."""
    cc = Counter()
    for pos in range(len(dfx)):
        row = dfx.iloc[pos]
        if not row['_matched']: continue
        idx = row['_idx']; opp = opp_polo(row['_polo'])
        for i in range(1, MAXI + 1):
            if own and i != idx: continue
            if not own:
                if i == idx: continue
                tc = parte_cols(i)[0]
                if opp is not None and tc in dfx.columns and polo_of_tipo(row.get(tc)) != opp: continue
            _, nc = parte_cols(i)
            if nc not in dfx.columns: continue
            nome = row.get(nc)
            if pd.isna(nome): continue
            nm = RF.clean_nm(nome)
            if not nm or nm.lower() in RF._STOP_ADV: continue
            if (not own) and name_ratio(nm, canonical) >= 0.72: continue
            cc[nm] += 1
    tot = sum(cc.values()) or 1
    return len(cc), round(100 * sum(v for _, v in cc.most_common(5)) / tot)

def exito_recoded(sub, polo):
    """Êxito recodificado pela ótica do alvo, restrito a um polo — retorna ([(cat,n)], pctFav)."""
    s = sub[sub['tem_sentenca'] == True]
    if not len(s): return [], 0
    vc = s.apply(lambda r: recode_favoravel(eff_bucket(r), polo), axis=1).value_counts()
    ex = [(k, int(vc.get(k, 0))) for k in FAV_ORDER if vc.get(k, 0) > 0]
    tot = sum(v for _, v in ex) or 1
    dd = dict(ex)
    return ex, round(100 * (dd.get('Favorável', 0) + dd.get('Parcialmente favorável', 0)) / tot)

def honorarios_split(sub, polo):
    """Separa honorários RECEBIDOS (casos favoráveis) de PAGOS (sucumbência, casos desfavoráveis).
    polo=None usa o polo de cada linha (agregado); senão fixa o polo."""
    rec, pay = [], []
    for pos in range(len(sub)):
        row = sub.iloc[pos]
        if row.get('tem_sentenca') != True: continue
        pl = polo if polo else row.get('_polo')
        if pl not in ('autor', 'reu'): continue
        tt = row.get('inteiro_teor_sentenca')
        if tt is None or (isinstance(tt, float) and pd.isna(tt)): continue
        tt = str(tt)
        hv = RF._hon_val(tt)
        if hv is None:
            hp = RF._hon_pct(tt); vc = row.get('valor_acao_num')
            if hp is not None and pd.notna(vc) and vc > 0: hv = hp / 100.0 * vc
        if hv is None: continue
        oc = recode_favoravel(eff_bucket(row), pl)
        if oc in ('Favorável', 'Parcialmente favorável'): rec.append(hv)
        elif oc == 'Desfavorável': pay.append(hv)
    med = lambda a: int(pd.Series(a, dtype=float).median()) if a else 0
    return dict(recMed=med(rec), recN=len(rec), payMed=med(pay), payN=len(pay))

def build_section(dfx, polo, canonical, kind):
    """Consolida TODAS as métricas de um polo (como autor OU como réu / representando cada lado)."""
    P = dfx[(dfx['_matched']) & (dfx['_polo'] == polo)]
    d = {'n': int(len(P))}
    try:
        d['M'] = RF.metrics(P) if len(P) >= 4 else None
    except Exception:
        d['M'] = None
    d['exito'], d['pctFav'] = exito_recoded(P, polo)
    msentP = P[P['tem_sentenca'] == True]
    d['exitoAssunto'] = exito_alvo_por(msentP, 'assunto')[:8]
    ec = exito_alvo_por(msentP, 'comarca', minc=4)
    d['exitoComarcaTop'] = ec[:6]
    d['exitoComarcaBottom'] = sorted(ec, key=lambda x: x[1])[:6]
    d['contrapartes'] = counterparties(P, canonical)
    d['advOpp'] = lawyers_side(P, False)
    vt = pd.to_numeric(P['valor_acao_num'], errors='coerce').dropna(); vt = vt[vt > 0]
    d['ticketMed'] = int(vt.median()) if len(vt) else 0
    d['hon'] = honorarios_split(P, polo)
    if kind == 'adv':
        d['confrontos'] = confrontos_adv(P)
        d['foroVara'] = foro_perf(msentP, 'vara_atual')
        d['foroMag'] = foro_perf(msentP, 'magistrado_sentenca')
    return d

def metrics_entity(df, mode, query, kind=None):
    df = rebuild_parties(df)  # reparse partes_raw → captura TODOS os advogados de cada parte
    canonical, kind = resolve_target(df, mode, query, kind)
    dfx = classify_rows(df, canonical, kind)
    m = RF.metrics(df)  # reusa 100% do cálculo genérico (volume, prazos, financeiro, honorários, marcos, composição...)
    n = len(dfx)
    matched = dfx[dfx['_matched']]
    m['alvo_nome'] = canonical
    m['alvo_kind'] = kind
    m['pctIdent'] = round(100 * len(matched) / n) if n else 0
    vc_polo = matched['_polo'].value_counts()
    m['nAutor'] = int(vc_polo.get('autor', 0))
    m['nReu'] = int(vc_polo.get('reu', 0))
    m['nIndef'] = int(vc_polo.get('indefinido', 0)) + (n - len(matched))
    # êxito sob a ótica do alvo (só processos com sentença E polo identificado)
    # usa eff_bucket: refina 'extinto' pelos incisos do CPC (pagamento=vitória, prescrição=derrota)
    sent = dfx[(dfx['tem_sentenca'] == True) & (dfx['_polo'].isin(['autor', 'reu']))]
    fav = sent.apply(lambda r: recode_favoravel(eff_bucket(r), r['_polo']), axis=1)
    vcf = fav.value_counts()
    m['exitoAlvo'] = [(k, int(vcf.get(k, 0))) for k in FAV_ORDER if vcf.get(k, 0) > 0]
    tot_fav = sum(v for _, v in m['exitoAlvo']) or 1
    dfav = dict(m['exitoAlvo'])
    m['pctFavoravel'] = round(100 * (dfav.get('Favorável', 0) + dfav.get('Parcialmente favorável', 0)) / tot_fav)
    # detalhamento do "extinto" (todos com sentença, independente de polo) — mostra o que ele esconde
    sent_all = dfx[dfx['tem_sentenca'] == True]
    ext_all = sent_all[sent_all['resultado_sentenca'].map(lambda r: RF.bucket(r) == 'Extinto')]
    m['nExtinto'] = int(len(ext_all))
    if len(ext_all):
        vce = ext_all['inteiro_teor_sentenca'].map(RF.refine_extinto).value_counts()
        m['extintoBreak'] = [(RF.EXT_LABELS[k], int(vce.get(k, 0))) for k in ('Pagamento', 'Acordo', 'Perda', 'SemMerito') if vce.get(k, 0) > 0]
    else:
        m['extintoBreak'] = []
    # contrapartes / advogados
    m['contrapartes'] = counterparties(dfx, canonical)
    if kind == 'parte':
        m['advProprios'] = lawyers_side(dfx, True)
        m['advAdversarios'] = lawyers_side(dfx, False)
        m['clientes'] = []
    else:
        m['advProprios'] = []
        m['advAdversarios'] = lawyers_side(dfx, False)
        m['clientes'] = clients_of_lawyer(dfx)

    # ---- SEÇÕES por polo (como autor / como réu; representando autor / réu) ----
    m['sec'] = {'autor': build_section(dfx, 'autor', canonical, kind),
                'reu': build_section(dfx, 'reu', canonical, kind)}
    m['honAgg'] = honorarios_split(dfx[dfx['_matched']], None)
    # extras agregados (Perfil e card recursal)
    mrows = dfx[dfx['_matched']]
    vt = pd.to_numeric(mrows['valor_acao_num'], errors='coerce').dropna(); vt = vt[vt > 0]
    m['advTicket'] = int(vt.median()) if len(vt) else 0
    m['advCliDistintos'] = m['advEspec'] = m['advRecPct'] = 0
    m['advCliShare'] = 0
    m['advRecurDist'] = []
    if kind == 'adv':
        m['advCliDistintos'], m['advCliShare'] = _distintos_share(dfx, canonical, own=True)
        va = mrows['assunto'].fillna('N/I').astype(str).value_counts(); tota = va.sum() or 1
        cum = 0; k80 = 0
        for v in va.values:
            cum += v; k80 += 1
            if cum / tota >= 0.8: break
        m['advEspec'] = k80
        n2 = int(mrows['tem_segundo_grau'].sum()) if 'tem_segundo_grau' in mrows.columns else 0
        m['advRecPct'] = round(100 * n2 / len(mrows)) if len(mrows) else 0
        m['advRecurDist'] = recurso_dist(mrows)
    return m

# ---------------- recomendações estratégicas (determinísticas, sob o perfil do alvo) ----------------
def estrategia_entity(m):
    """Sugestões de como litigar diante do perfil — derivadas só dos números coletados."""
    is_adv = m['alvo_kind'] == 'adv'
    lado = 'do cliente' if is_adv else 'do alvo'
    r = []
    nA, nR = m['nAutor'], m['nReu']
    tot = nA + nR
    if tot:
        if nA >= nR:
            sh = round(100 * nA / tot)
            r.append((f"Atua predominantemente <b>pelo autor</b> ({sh}% dos casos com polo identificado) — perfil de <b>litigância ativa</b>. A estratégia deve priorizar instrução probatória robusta na inicial e, quando cabível, tutela de urgência para antecipar o resultado."
                      if is_adv else
                      f"Figura predominantemente como <b>autor</b> ({sh}%) — perfil de quem <b>propõe</b> ações. Padronizar petições iniciais e antecipar provas tende a encurtar o ciclo e elevar o êxito."))
        else:
            sh = round(100 * nR / tot)
            r.append((f"Atua predominantemente <b>pelo réu</b> ({sh}%) — perfil <b>defensivo</b>. O foco tende a ser contestação sólida, teses de improcedência e controle rigoroso de prazos; avaliar composição quando o custo de sucumbência for alto."
                      if is_adv else
                      f"Figura predominantemente como <b>réu</b> ({sh}%) — perfil <b>defensivo</b>. Priorizar defesa técnica e considerar acordo quando a exposição financeira for relevante."))
    pf = m['pctFavoravel']
    if pf >= 60:
        r.append(f"Êxito {lado} é <b>alto ({pf}%)</b> nos casos com sentença e polo identificado — a via judicial é consistente para este perfil.")
    elif pf >= 40:
        r.append(f"Êxito {lado} é <b>moderado ({pf}%)</b> — selecionar bem os casos e reforçar a instrução eleva a taxa de sucesso.")
    elif pf > 0:
        r.append(f"Êxito {lado} é <b>baixo ({pf}%)</b> — convém avaliar caso a caso e considerar composição antes de litigar.")
    ae = m.get('assuntoExito1') or []
    if ae:
        r.append(f"Maior êxito por assunto: <b>{RF.esc(ae[0][0])}</b> (~{ae[0][1]}%) — onde o histórico é mais favorável; priorizar/qualificar esses casos.")
    vf = m.get('varaFast') or []
    if vf:
        r.append(f"Vara mais rápida da propositura à sentença neste perfil: <b>{RF.esc(vf[0][0])}</b> (~{vf[0][1]}m) — útil para estimar prazos e escolher foro quando houver competência concorrente.")
    if m['t'].get('med') and m['t']['med'] >= 12:
        r.append(f"Prazo mediano longo (<b>{m['t']['med']}m</b> até sentença) — pedidos de tutela de urgência/efetividade no início ajudam a antecipar o resultado.")
    if m.get('rec'):
        r.append(f"Recorribilidade de <b>{m['rec']}%</b> — {'prever' if m['rec'] >= 30 else 'baixa probabilidade de'} fase recursal ao dimensionar custo e prazo total.")
    if m['honPctMed']:
        r.append(f"Honorário de sucumbência mediano de <b>{m['honPctMed']}%</b> (~{RF.brlshort(m['honValMed'])}) — parâmetro para precificar a atuação e a exposição em caso de derrota.")
    if is_adv and m.get('advAdversarios'):
        a0 = m['advAdversarios'][0]
        r.append(f"Adversário mais recorrente: <b>{RF.esc(a0[0])}</b> ({a0[1]} processos) — vale mapear as teses que ele costuma sustentar.")
    elif (not is_adv) and m.get('contrapartes'):
        c0 = m['contrapartes'][0]
        r.append(f"Contraparte mais recorrente: <b>{RF.esc(c0[0])}</b> ({c0[1]} processos) — litigância repetida com o mesmo polo permite padronizar a abordagem.")
    r.append("<i>Sugestões derivadas de forma determinística do histórico coletado no TJSP; são tendências observadas, não garantia de resultado.</i>")
    return r

# ---------------- montagem das páginas (reusa page/card/charts do report_full) ----------------
def _half(a, b): return f'<div class="grid2">{a}{b}</div>'

def perf_table(rows, name_hdr):
    """Tabela (nome | nº casos | % êxito) reusando o estilo .vptab do report_full."""
    if not rows: return '<div class="empty">Sem dados suficientes.</div>'
    trs = ''.join(f'<tr><td class="tl">{RF.esc(k)}</td><td>{n}</td><td>{p}%</td></tr>' for k, n, p in rows)
    return (f'<table class="vptab"><thead><tr><th class="tl">{name_hdr}</th><th>Nº casos</th><th>% êxito</th></tr></thead>'
            f'<tbody>{trs}</tbody></table>')

def _kpis(defs, accs):
    return ''.join(f'<div class="kpi"><div class="kbar" style="background:{accs[i%2]}"></div>'
                   f'<div class="klab">{l}</div><div class="kval">{v}</div><div class="ksub">{s}</div></div>'
                   for i, (l, v, s) in enumerate(defs))

def render_section(t, m, polo, kind, accs):
    """Corpo analítico COMPLETO de um polo (mesmos gráficos do relatório, filtrados por polo)."""
    page, card = RF.page, RF.card
    sec = m['sec'][polo]; M = sec['M']
    is_adv = kind == 'adv'
    num = 'A' if polo == 'autor' else 'B'
    if is_adv:
        stitle = "REPRESENTANDO O AUTOR" if polo == 'autor' else "REPRESENTANDO O RÉU"
        contra_hdr = "Réus enfrentados (adversários dos clientes)" if polo == 'autor' else "Autores enfrentados"
        adv_hdr = "Advogados adversários (defendem esses réus)" if polo == 'autor' else "Advogados adversários (representam esses autores)"
    else:
        stitle = "COMO AUTOR (polo ativo)" if polo == 'autor' else "COMO RÉU (polo passivo)"
        contra_hdr = "Réus que você mais processa" if polo == 'autor' else "Quem mais processa você"
        adv_hdr = "Advogados que defendem esses réus" if polo == 'autor' else "Advogados que representam esses autores"
    lside = "autor" if polo == 'autor' else "réu"
    # perspectiva do êxito (mesmo critério do Perfil): sempre o interesse da parte/cliente
    persp = "ótica do cliente" if is_adv else "ótica do alvo"
    persp_full = (f"ótica do cliente que ele representa ({'o autor' if polo == 'autor' else 'o réu'})" if is_adv
                  else f"ótica do alvo ({'como autor' if polo == 'autor' else 'como réu'})")
    recode_note = ("favorável = pedido procedente" if polo == 'autor'
                   else "favorável = pedido improcedente (a defesa vence)")
    quem = "cliente" if is_adv else "alvo"

    if sec['n'] == 0:
        return page(t, num, stitle, "Sem atuação identificada neste polo",
            '<div class="empty" style="margin-top:60px">O alvo não atuou como ' + lside
            + ' em nenhum processo identificado desta base.</div>', 1)
    # KPIs de abertura da seção
    kdefs = [("Processos", str(sec['n']), "neste polo"),
             ("Tempo mediano", f"{M['t']['med']}m" if M and M['t']['med'] else "—", "até sentença"),
             (f"Êxito ({persp})", f"{sec['pctFav']}%", "casos c/ sentença"),
             ("Ticket mediano", RF.brlshort(sec['ticketMed']), "valor da causa"),
             ("Honor. recebidos", RF.brlshort(sec['hon']['recMed']), f"{sec['hon']['recN']} ganhos"),
             ("Honor. pagos", RF.brlshort(sec['hon']['payMed']), f"{sec['hon']['payN']} perdidos")]
    kg = f'<div class="kgrid">{_kpis(kdefs, accs)}</div>'
    if M is None:
        # poucos casos: uma página compacta
        ecols = [t['resultado'].get(FAV_COLORS_KEY[k], t['muted']) for k, _ in sec['exito']]
        donut = RF.donut_g(sec['exito'], ecols, t) if sec['exito'] else '<div class="empty">Sem sentenças.</div>'
        body = kg + _half(card("Êxito (ótica do alvo)", donut, "favorável × desfavorável"),
                          card(contra_hdr, RF.barh(sec['contrapartes'], t['acc'], t), "partes mais recorrentes"))
        return page(t, num, f"{stitle} — Resumo", "Poucos casos neste polo para o detalhamento completo", body, 1)

    mm = lambda v: f"{v}m"
    SUB1 = "propositura da ação até a sentença (meses)"
    SUB2 = "propositura do recurso e seu julgamento (meses)"
    # 1) Volume & Tendências
    pV = page(t, num, f"{stitle} — Volume & Tendências", "Evolução temporal do ajuizamento",
        kg
        + _half(card("Novos processos por ano", RF.svg_line(M['volAno'], t['acc'], t, w=330, h=190), "série anual"),
                card("Crescimento ano a ano (YoY)", RF.combo_svg(M['yoy'], t, t['acc'], t['acc2'], linefmt=lambda v: f"{v:.0f}%"), "volume + variação %"))
        + card("Sazonalidade (mês × ano)", RF.heatmap(M['heat'], t), "quando são ajuizados")
        + card("Volume acumulado", RF.combo_svg(M['cumul'], t, t['acc2'], t['acc'], w=700, h=180), "estoque ao longo dos anos"), 1)
    # 2) Prazos — duração e fases
    kp5 = _kpis([("Tempo médio", f"{M['t']['mean']}m", ""), ("Tempo típico", f"{M['t']['med']}m", ""),
                 ("25% + rápidos", f"{M['t']['p25']}m", ""), ("75% dos casos", f"{M['t']['p75']}m", ""), ("90% dos casos", f"{M['t']['p90']}m", "")], accs)
    pPa = page(t, num, f"{stitle} — Prazos: duração e fases", "Tempos, dispersão e fases processuais (1º grau)",
        f'<div class="kgrid five">{kp5}</div>'
        + card("Dispersão do tempo por assunto", RF.spread_html(M['spread'], t), "meses (caixa=p25–p75, traço=mediana)")
        + card("Valor × tempo", RF.scatter_svg(M['scatter'], t, w=700, h=170), "valor da causa × meses até sentença")
        + card("Tempo médio de cada fase processual", RF.svg_barv(M['inst'], t['acc'], t, w=700, h=160, valfmt=mm), "meses por etapa"), 1)
    # 3) Prazos — benchmarking 1º grau
    b1 = _half(card("Varas mais RÁPIDAS", RF.barh_time(M['varaFast'], t['acc'], t), SUB1),
               card("Varas mais LENTAS", RF.barh_time(M['varaSlow'], t['acc2'], t), SUB1)) \
        + _half(card("Magistrados mais RÁPIDOS", RF.barh_time(M['magFast'], t['acc'], t), SUB1),
                card("Magistrados mais LENTOS", RF.barh_time(M['magSlow'], t['acc2'], t), SUB1))
    if is_adv and sec.get('foroVara'):
        b1 += _half(card("Onde joga em casa — varas", perf_table(sec['foroVara'], 'Vara'), "volume e % de êxito"),
                    card("Onde joga em casa — magistrados", perf_table(sec['foroMag'], 'Magistrado'), "volume e % de êxito"))
    pPb = page(t, num, f"{stitle} — Prazos: benchmarking (1º grau)", "Varas e magistrados mais rápidos e lentos", b1, 1)
    # 4) Prazos — benchmarking 2º grau
    pPc = page(t, num, f"{stitle} — Prazos: benchmarking (2º grau)", "Câmaras e relatores",
        _half(card("Câmaras mais RÁPIDAS", RF.barh_time(M['camFast'], t['acc'], t), SUB2),
              card("Câmaras mais LENTAS", RF.barh_time(M['camSlow'], t['acc2'], t), SUB2))
        + _half(card("Relatores mais RÁPIDOS", RF.barh_time(M['relFast'], t['acc'], t), SUB2),
                card("Relatores mais LENTOS", RF.barh_time(M['relSlow'], t['acc2'], t), SUB2)), 1)
    # 5) Prazos — evolução & faixas
    pPd = page(t, num, f"{stitle} — Prazos: evolução & faixas", "Propositura→sentença e recurso→julgamento",
        card("Evolução do tempo médio até a sentença, por ano", RF.svg_barv([(str(a), v) for a, v in M['medAno']], t['acc'], t, w=700, h=190, valfmt=lambda v: f"{round(v)}"), "meses · por ano de distribuição")
        + card("Evolução do tempo médio do recurso até o julgamento, por ano", RF.svg_barv([(str(a), v) for a, v in M['medAno2']], t['acc2'], t, w=700, h=190, valfmt=lambda v: f"{round(v)}"), "meses · por ano de julgamento")
        + _half(card("Tempo da ação até a sentença (faixas)", RF.svg_barv(M['histPrazo'], t['acc'], t, w=330, h=175), "nº por faixa"),
                card("Tempo do recurso até o acórdão (faixas)", RF.svg_barv(M['histAcordao'], t['acc2'], t, w=330, h=175), "nº por faixa")), 1)
    # 6) Marcos
    pM = page(t, num, f"{stitle} — Marcos processuais", "Tempo da distribuição até cada marco",
        card("Tempo até cada marco (mediana, média e nº de casos)", RF.table_marcos(M['marcos'], t), "marco zero = 1ª movimentação")
        + card("Linha do tempo dos marcos", RF.timeline_marcos(M['marcos'], t), "ordenada pelo tempo mediano"), 1)
    # 7) Êxito & recorribilidade (recodificado pela ótica do polo)
    ecols = [t['resultado'].get(FAV_COLORS_KEY[k], t['muted']) for k, _ in sec['exito']]
    donut = RF.donut_g(sec['exito'], ecols, t) if sec['exito'] else '<div class="empty">Sem sentenças neste polo.</div>'
    pE = page(t, num, f"{stitle} — Êxito & recorribilidade", f"Favorável × desfavorável pela {persp_full}",
        _half(card(f"Resultado ({persp})", donut, f"{persp_full} — {recode_note}"),
              card("Êxito por assunto", RF.barh(sec['exitoAssunto'], t['acc'], t, valfmt=lambda v: f"{v}%"), f"% favorável ao {quem} · mín. 3 casos"))
        + _half(card("Comarcas com MAIOR % de êxito", RF.barh(sec['exitoComarcaTop'], t['acc'], t, valfmt=lambda v: f"{v}%"), f"{persp} · mín. 4"),
                card("Comarcas com MENOR % de êxito", RF.barh(sec['exitoComarcaBottom'], t['acc2'], t, valfmt=lambda v: f"{v}%"), f"{persp} · mín. 4"))
        + _half(card("Assuntos com MAIOR recorribilidade", RF.barh(M['recAssunto'], t['acc'], t, valfmt=lambda v: f"{v}%"), "% que sobe ao 2º grau"),
                card("Assuntos com MENOR recorribilidade", RF.barh(M['recAssuntoLow'], t['acc2'], t, valfmt=lambda v: f"{v}%"), "% que sobe ao 2º grau")), 1)
    # 8) Financeiro & exposição
    kp3 = _kpis([("Valor total", RF.brlshort(M['exp']), f"{M['comValor']} c/ valor"),
                 ("Provisão provável", RF.brlshort(M['prov']), ""), ("Concentração top-10", f"{M['pareto'][1]}%", "")], accs)
    pF = page(t, num, f"{stitle} — Financeiro & exposição", "Valores e concentração de risco",
        f'<div class="kgrid three">{kp3}</div>'
        + card("Curva ABC (Pareto)", RF.svg_pareto(M['pareto'], t), "maiores processos e % acumulado")
        + _half(card("Faixas de valor da causa", RF.svg_barv(M['faixas'], t['acc'], t, w=330, h=175), "por porte"),
                card("Valor médio por resultado", RF.barh(M['valMedRes'], t['acc2'], t, valfmt=RF.brlshort), "ticket por desfecho"))
        + card("Valor por ano", RF.combo_svg(M['valAno'], t, t['acc'], t['acc2'], w=700, h=170, barfmt=RF.brlshort, linefmt=RF.brlshort), "total e médio"), 1)
    # 9) Honorários, multas & encargos + recebe/paga
    enc = [("Multa (art. 1.336 §1º)", M['multaRate']), ("Juros de mora", M['jurosRate']), ("Correção monetária", M['correcaoRate'])]
    ho = sec['hon']
    honk = _kpis([("Honorário sucumbência", f"{M['honPctMed']}%", "mediana"),
                  ("Honorários RECEBIDOS", RF.brlshort(ho['recMed']), f"{ho['recN']} casos ganhos"),
                  ("Honorários PAGOS", RF.brlshort(ho['payMed']), f"{ho['payN']} casos perdidos")], accs)
    pH = page(t, num, f"{stitle} — Honorários, multas & encargos", "O que recebe e o que paga",
        f'<div class="kgrid three">{honk}</div>'
        + _half(card("Distribuição do % de honorários", RF.svg_barv(M['honPctDist'], t['acc'], t, w=330, h=185), f"n={M['honN']} sentenças"),
                card("Encargos citados nas sentenças", RF.barh(enc, t['acc2'], t, valfmt=lambda v: f"{v}%"), "% das sentenças que mencionam"))
        + '<div class="meth"><p class="note"><b>Recebidos</b> = honorários de sucumbência nos casos em que o alvo venceu; <b>pagos</b> = quando o alvo perdeu (é condenado a pagar). Lidos do inteiro teor (sem IA).</p></div>', 1)
    # 10) Composição
    pC = page(t, num, f"{stitle} — Composição da carteira", "Natureza dos processos neste polo",
        card("Assuntos (treemap)", RF.treemap_svg(M['assunto'], t), "proporção por volume")
        + _half(card("Por classe processual", RF.barh(M['classe'], t['acc'], t), "top classes"),
                card("Por área do direito", RF.barh(M['area'], t['acc2'], t), "distribuição"))
        + card("Por comarca / foro", RF.barh(M['comarca'], t['acc'], t), "dispersão territorial"), 1)
    # 11) Contrapartes & advogados
    ck = _half(card(contra_hdr, RF.barh(sec['contrapartes'], t['acc'], t), "partes mais recorrentes"),
               card(adv_hdr, RF.barh(sec['advOpp'], t['acc2'], t), "advogados da parte contrária"))
    if is_adv and sec.get('confrontos'):
        ck += card("Placar contra adversários recorrentes", perf_table(sec['confrontos'], 'Advogado adversário'), "nº de confrontos e % de vitória do cliente · mín. 3")
    pK = page(t, num, f"{stitle} — Contrapartes & advogados", "Contra quem litiga neste polo", ck, 1)

    return pV + pPa + pPb + pPc + pPd + pM + pE + pF + pH + pC + pK

def build_html_entity(t, m):
    RF.ALVO = m['alvo_nome']
    page, card = RF.page, RF.card
    accs = [t['acc'], t['acc2']]
    kind = m['alvo_kind']
    is_adv = kind == 'adv'

    # ---- capa ----
    rec = m.get('recorte') or ''
    rows = [("Alvo da pesquisa", m['alvo_nome']), ("Tipo de busca", 'Advogado/OAB' if m['alvo_kind'] == 'adv' else 'Parte/CPF/CNPJ')]
    if rec: rows.append(("Recorte", rec))
    rows += [("Processos analisados", str(m['n'])), ("Período coberto", m['periodo']),
             ("Polo identificado", f"{m['pctIdent']}% dos processos"), ("Gerado em", datetime.date.today().strftime("%d/%m/%Y"))]
    fich = ''.join(f'<div class="frow"><span class="fk">{k}</span><span class="fv">{RF.esc(v)}</span></div>' for k, v in rows)
    _csub = "Tribunal de Justiça de São Paulo — e-SAJ" + (f"<br>Recorte: {RF.esc(rec)}" if rec else "")
    p_capa = f'''<div class="page"><div class="topbar"></div>
      <div class="cover-h"><img class="cover-logo" src="{t['logo']}"/><h1>Perfil de Litigância<br>Processual</h1><div class="csubt">{_csub}</div></div>
      <div class="cover-body"><div class="ficha"><h3>Ficha técnica</h3>{fich}</div></div>
      <div class="conf"><b>Confidencial.</b> Documento gerado automaticamente a partir de dados públicos do e-SAJ/TJSP por {t['brand']}. O polo de cada processo é inferido por comparação de nomes; ver Metodologia.</div></div>'''

    base_idx = [("Perfil do Alvo", "polo, êxito sob a ótica do alvo e principais achados"),
                ("Volume & Tendências", "evolução temporal e sazonalidade"),
                ("Prazos, Fases & Benchmarking", "duração, fases, varas/magistrados, câmaras/relatores e evolução por ano"),
                ("Marcos processuais", "tempo até cada marco"),
                ("Êxito & Recorribilidade", "favorável × desfavorável, por ano/assunto/magistrado, comarcas e recursos"),
                ("Financeiro, Honorários & Encargos", "valores, concentração, honorários, multas e juros"),
                ("Composição da Carteira", "classe, área, comarca e assuntos"),
                ("Contrapartes & Advogados", "quem litiga contra o alvo, e com quem")]
    if is_adv:
        base_idx += [("Seção A — Representando o AUTOR", "volume, prazos, êxito, adversários e financeiro do lado ativo"),
                     ("Seção B — Representando o RÉU", "o mesmo, quando atua pela defesa"),
                     ("Seção C — Visão agregada", "todos os processos juntos (autor + réu)")]
    else:
        base_idx += [("Seção A — Como AUTOR", "volume, prazos, êxito, contra quem processa e financeiro (polo ativo)"),
                     ("Seção B — Como RÉU", "o mesmo, quando é processado (polo passivo)"),
                     ("Seção C — Visão agregada", "todos os processos juntos (autor + réu)")]
    base_idx += [("Estratégia", "como litigar diante deste perfil"),
                 ("Metodologia", "fontes, cálculos e limitações")]
    idx_items = [(str(i + 1), tt, d) for i, (tt, d) in enumerate(base_idx)]
    idx = '<ol class="idx">' + ''.join(f'<li><span class="inum">{n}</span><div><div class="it">{tt}</div><div class="id">{d}</div></div></li>' for n, tt, d in idx_items) + '</ol>'
    p_idx = page(t, "", "Índice", "Estrutura do relatório", idx, 2)

    # ---- 1. Perfil do alvo ----
    lab_autor = "Representou autores" if is_adv else "Como autor"
    lab_reu = "Representou réus" if is_adv else "Como réu"
    sub_polo = "processos em que atua pelo autor/réu" if is_adv else "autor × réu × indefinido"
    ttl_polo = "Lado que o advogado representa" if is_adv else "Polo do alvo"
    lab_fav = "Êxito (ótica do cliente)" if is_adv else "Favorável ao alvo"
    _ha = m['honAgg']
    kdefs = [("Processos", str(m['n']), ""), ("Polo identificado", f"{m['pctIdent']}%", "dos processos"),
             (lab_autor, str(m['nAutor']), ""), (lab_reu, str(m['nReu']), ""),
             (lab_fav, f"{m['pctFavoravel']}%", "dos casos c/ sentença"),
             ("Tempo mediano", f"{m['t']['med']}m" if m['t']['med'] else "—", "até sentença"),
             ("Honor. recebidos", RF.brlshort(_ha['recMed']), f"mediana · {_ha['recN']} casos"),
             ("Honor. pagos", RF.brlshort(_ha['payMed']), f"sucumbência · {_ha['payN']} casos")]
    if is_adv:  # KPIs próprios do perfil de advogado
        kdefs += [("Ticket mediano", RF.brlshort(m['advTicket']), "valor das causas"),
                  ("Top-5 clientes", f"{m['advCliShare']}%", f"de {m['advCliDistintos']} clientes"),
                  ("Especialização", f"{m['advEspec']} assuntos", "=80% da carteira")]
    kpis = ''.join(f'<div class="kpi"><div class="kbar" style="background:{accs[i%2]}"></div><div class="klab">{l}</div><div class="kval">{v}</div><div class="ksub">{s}</div></div>' for i, (l, v, s) in enumerate(kdefs))
    donut_labels = ([("Pelo autor", m['nAutor']), ("Pelo réu", m['nReu']), ("Indefinido", m['nIndef'])] if is_adv
                    else [("Autor", m['nAutor']), ("Réu", m['nReu']), ("Indefinido", m['nIndef'])])
    polo_donut = RF.donut_g(donut_labels, [t['acc'], t['acc2'], t['muted']], t)
    ach = []
    ident_txt = ("O lado representado pelo advogado foi identificado" if is_adv else "O polo do alvo foi identificado")
    ach.append(f"{ident_txt} em <b>{m['pctIdent']}%</b> dos processos ({m['n']} no total).")
    if m['nAutor'] or m['nReu']:
        if is_adv:
            ach.append(f"Atuou <b>pelo autor</b> em {m['nAutor']} processos e <b>pelo réu</b> em {m['nReu']}.")
        else:
            ach.append(f"Atua como <b>autor</b> em {m['nAutor']} processos e como <b>réu</b> em {m['nReu']}.")
    lado = "do lado que o advogado representa" if is_adv else "sob a ótica do alvo"
    ach.append(f"Nos casos com sentença e polo identificado, o resultado foi <b>favorável em {m['pctFavoravel']}%</b> das vezes ({lado}).")
    if m['contrapartes']:
        ach.append(f"Contraparte mais recorrente: <b>{RF.esc(m['contrapartes'][0][0])}</b> ({m['contrapartes'][0][1]} processos).")
    achl = ''.join(f'<li><span class="ar">›</span><span>{a}</span></li>' for a in ach)
    p_perfil = page(t, "1", "Perfil do Alvo", "Visão geral — as seções A (autor) e B (réu) detalham cada polo; a C consolida ambos",
        f'<div class="kgrid">{kpis}</div>'
        + card(ttl_polo, polo_donut, sub_polo)
        + f'<div class="findings"><h3>Principais achados</h3><ul>{achl}</ul></div>', 3)

    # ---- 2. Volume (reusa exatamente os mesmos gráficos/keys do report_full) ----
    p_vol = page(t, "2", "Volume & Tendências", "Evolução temporal do ajuizamento",
        _half(card("Novos processos por ano", RF.svg_line(m['volAno'], t['acc'], t, w=330, h=190), "série anual"),
              card("Crescimento ano a ano (YoY)", RF.combo_svg(m['yoy'], t, t['acc'], t['acc2'], linefmt=lambda v: f"{v:.0f}%"), "volume + variação %"))
        + card("Sazonalidade (mês × ano)", RF.heatmap(m['heat'], t), "quando os processos são ajuizados")
        + card("Volume acumulado", RF.combo_svg(m['cumul'], t, t['acc2'], t['acc'], w=700, h=180), "estoque de processos ao longo dos anos"), 4)

    # ---- 3a. Prazos — duração, dispersão e fases (reusa) ----
    mm = lambda v: f"{v}m"
    SUB1 = "tempo médio da propositura da ação até a sentença (em meses)"
    SUB2 = "tempo médio da propositura do recurso e seu julgamento (em meses)"
    kp5 = ''.join(f'<div class="kpi"><div class="kbar" style="background:{accs[i%2]}"></div><div class="klab">{l}</div><div class="kval">{v}</div></div>'
                  for i, (l, v) in enumerate([("Tempo médio", f"{m['t']['mean']}m"), ("Tempo típico", f"{m['t']['med']}m"),
                                               ("25% mais rápidos", f"{m['t']['p25']}m"), ("75% dos casos", f"{m['t']['p75']}m"), ("90% dos casos", f"{m['t']['p90']}m")]))
    p_przA = page(t, "3", "Prazos — Duração e fases", "Tempos, dispersão e fases processuais (1º grau)",
        f'<div class="kgrid five">{kp5}</div>'
        + card("Dispersão do tempo por assunto", RF.spread_html(m['spread'], t), "meses (caixa=p25–p75, traço=mediana, linha=mín–p90)")
        + card("Valor × tempo", RF.scatter_svg(m['scatter'], t, w=700, h=170), "correlação valor da causa × meses até sentença")
        + card("Tempo médio de duração de cada fase processual", RF.svg_barv(m['inst'], t['acc'], t, w=700, h=160, valfmt=mm), "meses por etapa"), 4)

    # ---- 3b. Benchmarking 1º grau: varas + magistrados ----
    p_przB = page(t, "3", "Prazos — Benchmarking (1º grau)", "Varas e magistrados mais rápidos e mais lentos nos casos deste perfil",
        _half(card("Varas mais RÁPIDAS", RF.barh_time(m['varaFast'], t['acc'], t), SUB1),
              card("Varas mais LENTAS", RF.barh_time(m['varaSlow'], t['acc2'], t), SUB1))
        + _half(card("Magistrados mais RÁPIDOS", RF.barh_time(m['magFast'], t['acc'], t), SUB1),
                card("Magistrados mais LENTOS", RF.barh_time(m['magSlow'], t['acc2'], t), SUB1)), 5)

    # ---- 3c. Benchmarking 2º grau: câmaras + relatores ----
    p_przC = page(t, "3", "Prazos — Benchmarking (2º grau)", "Câmaras e relatores mais rápidos e mais lentos",
        _half(card("Câmaras mais RÁPIDAS", RF.barh_time(m['camFast'], t['acc'], t), SUB2),
              card("Câmaras mais LENTAS", RF.barh_time(m['camSlow'], t['acc2'], t), SUB2))
        + _half(card("Relatores mais RÁPIDOS", RF.barh_time(m['relFast'], t['acc'], t), SUB2),
                card("Relatores mais LENTOS", RF.barh_time(m['relSlow'], t['acc2'], t), SUB2)), 6)

    # ---- 3d. Evolução do tempo por ano e faixas ----
    p_przD = page(t, "3", "Prazos — Evolução por ano & faixas", "Propositura→sentença e recurso→julgamento",
        card("Evolução do tempo médio entre a propositura da ação e sua sentença, por ano", RF.svg_barv([(str(a), v) for a, v in m['medAno']], t['acc'], t, w=700, h=190, valfmt=lambda v: f"{round(v)}"), "meses · por ano de distribuição")
        + card("Evolução do tempo médio entre a propositura do recurso e seu julgamento, por ano", RF.svg_barv([(str(a), v) for a, v in m['medAno2']], t['acc2'], t, w=700, h=190, valfmt=lambda v: f"{round(v)}"), "meses · por ano de julgamento")
        + _half(card("Tempo da ação até a sentença (faixas)", RF.svg_barv(m['histPrazo'], t['acc'], t, w=330, h=175), "nº de processos por faixa"),
                card("Tempo do recurso até o acórdão (faixas)", RF.svg_barv(m['histAcordao'], t['acc2'], t, w=330, h=175), "nº de processos por faixa")), 7)

    # ---- 4. Marcos processuais (reusa) ----
    p_marcos = page(t, "4", "Marcos processuais", "Tempo da distribuição até cada marco",
        card("Tempo até cada marco (mediana, média e nº de casos)", RF.table_marcos(m['marcos'], t), "marco zero = 1ª movimentação do processo")
        + card("Linha do tempo dos marcos", RF.timeline_marcos(m['marcos'], t), "ordenada pelo tempo mediano"), 8)

    # ---- 5a. Êxito sob a ótica do alvo (recodificado por polo) ----
    exito_colors = [t['resultado'].get(FAV_COLORS_KEY[k], t['muted']) for k, _ in m['exitoAlvo']]
    donut_fav = RF.donut_g(m['exitoAlvo'], exito_colors, t) if m['exitoAlvo'] else '<div class="empty">Sem dados suficientes.</div>'
    _persp_agg = "ótica do cliente representado" if is_adv else "ótica do alvo (a parte)"
    _sub_exito = (f"Favorável × desfavorável pela {_persp_agg}, somando autor + réu (cada processo lido do lado do "
                  + ("cliente)" if is_adv else "alvo)"))
    _sub_donut = ("recodificado pela ótica do cliente: quando representa o autor, procedente = favorável; quando representa o réu, improcedência = favorável" if is_adv
                  else "recodificado pela ótica do alvo: quando autor, procedente = favorável; quando réu, improcedência = favorável")
    ext_card = (card(f"O que há dentro dos {m['nExtinto']} \"extintos\"", RF.barh(m['extintoBreak'], t['acc2'], t), "classificado pelo inciso do CPC no dispositivo (485/487/924)")
                if m.get('extintoBreak') else card("Detalhamento dos \"extintos\"", '<div class="empty">Sem casos extintos com sentença.</div>', "classificado pelo inciso do CPC"))
    p_exito = page(t, "5", f"Êxito sob a {_persp_agg}", _sub_exito,
        _half(card(f"Resultado ({_persp_agg})", donut_fav, _sub_donut), ext_card)
        + _half(card("Êxito por assunto (leitura genérica)", RF.barh(m['assuntoExito1'], t['acc'], t, valfmt=lambda v: f"{v}%"), "% de ganho total/parcial · favorável ao autor"),
                card("Êxito por ano", RF.stacked([(str(a), d) for a, d in m['exitoAno']], t), "% de cada resultado (leitura genérica)"))
        + card("Êxito por magistrado", RF.stacked(m['exitoMag'], t), "top por volume (leitura genérica)")
        + '<div class="meth"><p class="note">O donut recodifica o resultado pela ótica do alvo: além de procedente/improcedente, o <b>"extinto" é refinado pelo inciso do CPC</b> — satisfação/pagamento (art. 924, II) conta como favorável ao autor; prescrição/decadência/renúncia (art. 487, II e 924, IV/V) como desfavorável; transação como acordo; e o 485 (sem mérito) permanece neutro. As quebras por ano, assunto e magistrado usam a <b>leitura genérica</b> (favorável ao autor), sem esse ajuste.</p></div>', 9)

    # ---- 5b. Êxito territorial & recorribilidade ----
    p_exitB = page(t, "5", "Êxito territorial & Recorribilidade", "Comarcas e assuntos (1º grau)",
        _half(card("Comarcas com MAIOR % de êxito", RF.barh(m['comExitoTop'], t['acc'], t, valfmt=lambda v: f"{v}%"), "ganho total/parcial · mín. 6 sentenças"),
              card("Comarcas com MENOR % de êxito", RF.barh(m['comExitoBottom'], t['acc2'], t, valfmt=lambda v: f"{v}%"), "ganho total/parcial · mín. 6 sentenças"))
        + _half(card("Assuntos com MAIOR recorribilidade", RF.barh(m['recAssunto'], t['acc'], t, valfmt=lambda v: f"{v}%"), "% que sobe ao 2º grau"),
                card("Assuntos com MENOR recorribilidade", RF.barh(m['recAssuntoLow'], t['acc2'], t, valfmt=lambda v: f"{v}%"), "% que sobe ao 2º grau")), 10)

    # ---- 6a. Financeiro & Exposição (reusa) ----
    kp3 = (f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Valor total</div><div class="kval">{RF.brlshort(m["exp"])}</div><div class="ksub">{m["comValor"]} c/ valor</div></div>'
           f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Provisão provável</div><div class="kval">{RF.brlshort(m["prov"])}</div></div>'
           f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Concentração top-10</div><div class="kval">{m["pareto"][1]}%</div></div>')
    p_fin = page(t, "6", "Financeiro & Exposição", "Valores e concentração de risco",
        f'<div class="kgrid three">{kp3}</div>'
        + card("Curva ABC (Pareto)", RF.svg_pareto(m['pareto'], t), "maiores processos e % acumulado")
        + _half(card("Faixas de valor da causa", RF.svg_barv(m['faixas'], t['acc'], t, w=330, h=175), "por porte"),
                card("Valor médio por resultado", RF.barh(m['valMedRes'], t['acc2'], t, valfmt=RF.brlshort), "ticket por desfecho"))
        + card("Valor por ano", RF.combo_svg(m['valAno'], t, t['acc'], t['acc2'], w=700, h=170, barfmt=RF.brlshort, linefmt=RF.brlshort), "total e médio"), 11)

    # ---- 6b. Honorários, multas e encargos ----
    enc = [("Multa (art. 1.336 §1º)", m['multaRate']), ("Juros de mora", m['jurosRate']), ("Correção monetária", m['correcaoRate'])]
    khon = (f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Honorário sucumbência</div><div class="kval">{m["honPctMed"]}%</div><div class="ksub">mediana</div></div>'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Honorário em R$</div><div class="kval">{RF.brlshort(m["honValMed"])}</div><div class="ksub">mediana por ação</div></div>'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Multa típica</div><div class="kval">{m["multaPctMed"]}%</div></div>'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Juros de mora</div><div class="kval">{m["jurosPctMed"]}%</div></div>')
    p_hon = page(t, "6", "Honorários, multas e encargos", "Extraídos das sentenças (1º grau)",
        f'<div class="kgrid">{khon}</div>'
        + _half(card("Distribuição do % de honorários", RF.svg_barv(m['honPctDist'], t['acc'], t, w=330, h=185), f"n={m['honN']} sentenças com % identificado"),
                card("Encargos citados nas sentenças", RF.barh(enc, t['acc2'], t, valfmt=lambda v: f"{v}%"), "% das sentenças que mencionam"))
        + '<div class="meth"><p class="note">Honorários e encargos lidos do <b>inteiro teor</b> por padrões de texto (sem IA). O honorário em R$ usa o valor fixado quando há; senão, o <b>% sobre o valor da causa</b>.</p></div>', 12)

    # ---- 7. Composição (reusa) ----
    p_comp = page(t, "7", "Composição da Carteira", "Natureza dos processos do alvo",
        card("Assuntos (treemap)", RF.treemap_svg(m['assunto'], t), "proporção por volume")
        + _half(card("Por classe processual", RF.barh(m['classe'], t['acc'], t), "top classes"),
                card("Por área do direito", RF.barh(m['area'], t['acc2'], t), "distribuição"))
        + card("Por comarca / foro", RF.barh(m['comarca'], t['acc'], t), "dispersão territorial"), 13)

    # ---- 8. Contrapartes & Advogados (exclui o alvo) ----
    if m['alvo_kind'] == 'parte':
        adv_block = _half(card("Advogados PRÓPRIOS do alvo", RF.barh(m['advProprios'], t['acc'], t), "quem já representou o alvo"),
                           card("Advogados ADVERSÁRIOS", RF.barh(m['advAdversarios'], t['acc2'], t), "quem litigou contra o alvo"))
    else:
        adv_block = _half(card("Clientes do advogado", RF.barh(m['clientes'], t['acc'], t), "partes que ele representa"),
                           card("Advogados ADVERSÁRIOS", RF.barh(m['advAdversarios'], t['acc2'], t), "quem litigou contra os clientes dele"))
    p_contra = page(t, "8", "Contrapartes & Advogados", "Quem litiga contra o alvo, e com quem",
        card("Contrapartes mais recorrentes", RF.barh(m['contrapartes'], t['acc'], t), "excluindo o próprio alvo")
        + adv_block, 14)

    # ---- SEÇÕES A e B: corpo analítico completo, um por polo ----
    _ta = ("Seção A<br>Representando o AUTOR" if is_adv else "Seção A<br>Como AUTOR")
    _tb = ("Seção B<br>Representando o RÉU" if is_adv else "Seção B<br>Como RÉU")
    _sa = (f'Todos os indicadores a seguir consideram apenas os {m["sec"]["autor"]["n"]} processos em que '
           + ('o advogado patrocina o autor' if is_adv else 'o alvo figura como autor') + ' (polo ativo).')
    _sb = (f'Todos os indicadores a seguir consideram apenas os {m["sec"]["reu"]["n"]} processos em que '
           + ('o advogado patrocina o réu' if is_adv else 'o alvo figura como réu') + ' (polo passivo).')
    div_aut = f'<div class="page"><div class="topbar"></div><div class="cover-h" style="margin-top:220px"><h1>{_ta}</h1><div class="csubt">{_sa}</div></div></div>'
    div_reu = f'<div class="page"><div class="topbar"></div><div class="cover-h" style="margin-top:220px"><h1>{_tb}</h1><div class="csubt">{_sb}</div></div></div>'
    alvo_pages = (div_aut + render_section(t, m, 'autor', kind, accs)
                  + div_reu + render_section(t, m, 'reu', kind, accs))

    # ---- 11. Estratégia — como litigar diante deste perfil (NOVO) ----
    vprows = ''.join(f'<tr><td class="tl">{RF.esc(cl)}</td><td>{ex}%</td><td>{RF.brlshort(tk)}</td><td>{tp}m</td></tr>' for cl, ex, tk, tp in m['valePena'])
    vptab = (f'<table class="vptab"><thead><tr><th class="tl">Tipo de ação</th><th>% êxito</th><th>Ticket mediano</th><th>Tempo mediano</th></tr></thead><tbody>{vprows}</tbody></table>'
             if vprows else '<div class="empty">Sem dados suficientes.</div>')
    rd = m['reincDev']
    conc = (f'<div class="kgrid three">'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Partes recorrentes</div><div class="kval">{rd["reincidentes"]}</div><div class="ksub">≥2 ações ({rd["pctProc"]}% dos processos)</div></div>'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Recorribilidade</div><div class="kval">{m["rec"]}%</div><div class="ksub">sobe ao 2º grau</div></div>'
            f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Êxito {"do cliente" if is_adv else "do alvo"}</div><div class="kval">{m["pctFavoravel"]}%</div><div class="ksub">c/ sentença e polo</div></div></div>')
    estr = ''.join(f'<li><span class="ar">›</span><span>{x}</span></li>' for x in estrategia_entity(m))
    _estr_sub = ("Leitura estratégica para quem representa este advogado, seus clientes e adversários"
                 if is_adv else "Leitura estratégica para litigar a favor ou contra este alvo")
    p_estr = page(t, "11", "Estratégia — como litigar diante deste perfil", _estr_sub,
        f'<div class="findings"><h3>Recomendações</h3><ul class="recs">{estr}</ul></div>'
        + card("Atratividade por tipo de ação", vptab, "% êxito × ticket × tempo (leitura genérica, 1º grau)")
        + conc, 15)

    # ---- 12. Metodologia (adaptada) ----
    p_met = page(t, "12", "Metodologia", "Fontes, cálculos e limitações do perfil de litigância",
        '<div class="meth"><h4>Fontes</h4><p>Mesma coleta pública do e-SAJ/TJSP (CPOPG, CJPG, CPOSG, CPOSGCR) usada nos relatórios temáticos — aqui, todos os processos retornados pela busca por nome, CPF/CNPJ, OAB ou nome de advogado.</p>'
        '<h4>Nome canônico do alvo</h4><p>Para buscas por <b>CPF/CNPJ ou nº OAB</b>, o e-SAJ público não expõe o documento nas capas dos processos — por isso o nome do alvo é <b>inferido pela frequência</b>: como o alvo aparece em praticamente todos os processos retornados, seu nome é o mais recorrente entre as partes (ou advogados). Para buscas por <b>nome</b>, usa-se a grafia mais frequente entre as que correspondem à busca.</p>'
        + (f'<h4>Detecção de polo</h4><p>Como o alvo é um <b>advogado</b>, a busca é feita nas colunas de <b>advogado</b> de cada processo (até 7 por processo). Onde o nome do advogado corresponde ao alvo, o polo considerado é o do <b>cliente que ele representa</b> naquele processo (o tipo de participação da parte que ele patrocina — autor ou réu). Assim, "representou autores/réus" conta em quantos processos ele atuou por cada lado. <b>O lado representado foi identificado em {m["pctIdent"]}% dos processos.</b></p>'
           if is_adv else
           f'<h4>Detecção de polo</h4><p>Cada processo é varrido nas colunas de partes (até 7 por processo) comparando o nome com o nome canônico do alvo (similaridade textual). Quando há correspondência, o tipo de participação (Requerente/Requerido, Exequente/Executado etc.) define o polo. <b>O polo foi identificado em {m["pctIdent"]}% dos processos</b> desta base — os demais entram como "indefinido" e não influenciam o cálculo de êxito.</p>')
        + ('<h4>Êxito sob a ótica do cliente</h4><p>A leitura de êxito é feita do ponto de vista do <b>cliente representado</b>: quando o advogado atua pelo autor, procedente = favorável; quando atua pelo réu, improcedente = favorável.</p>'
           if is_adv else
           '<h4>Êxito sob a ótica do alvo</h4><p>Quando o alvo é <b>autor</b>, a leitura é a padrão (procedente = favorável). Quando é <b>réu</b>, a leitura é invertida (improcedente = favorável ao alvo; procedente = desfavorável).</p>')
        + '<h4>Refinamento do "extinto" pelos incisos do CPC</h4><p>Uma sentença rotulada apenas como "extinto" pode esconder desfechos opostos. Em vez de inferir por palavras soltas, lê-se o <b>artigo e inciso citados no dispositivo</b>: <b>art. 924, II</b> (satisfação da obrigação / pagamento) → favorável ao exequente; <b>art. 924, III</b> e <b>art. 487, III</b> alínea "b" (transação) → acordo; <b>art. 487, II</b> (prescrição/decadência) e <b>art. 924, IV e V</b> (renúncia do crédito / prescrição intercorrente) → desfavorável ao autor; <b>art. 487, III</b> alínea "a" (reconhecimento da procedência) → favorável ao autor; <b>art. 485</b> em qualquer inciso, <b>art. 924, I</b> e indeferimento da inicial → <b>sem mérito</b> (neutro, pois o autor pode reajuizar). Quando o dispositivo não cita o artigo, recorre-se a termos-chave apenas para os casos de pagamento, acordo ou prescrição; no mais, permanece "sem mérito".</p>'
        + '<h4>Contrapartes e advogados</h4><p>O próprio alvo é excluído das listas de partes e advogados recorrentes. "Contrapartes" são as demais partes nos mesmos processos; "advogados adversários" são os advogados que atuam pelo lado oposto ao do alvo.</p>'
        + '<h4>Benchmarking e estratégia</h4><p>Varas, magistrados, câmaras e relatores são ranqueados pelo tempo médio (propositura→sentença no 1º grau; recurso→julgamento no 2º grau), com mínimo de casos para entrar no ranking. As recomendações estratégicas são geradas de forma <b>determinística</b> a partir destes números (polo predominante, êxito, assunto mais favorável, prazos, recorribilidade e adversários) — <b>sem uso de IA generativa</b>.</p>'
        + '<p class="note"><b>Limitações:</b> a detecção de polo é uma heurística de comparação de nomes — variações de grafia podem não ser reconhecidas. Os benchmarkings e a atratividade por tipo de ação usam a leitura genérica de êxito (favorável ao autor). As métricas são tendências estatísticas e não constituem garantia de resultado.</p></div>', 16)

    # estrutura: Perfil → Seção A (autor) → Seção B (réu) → Seção C (agregada) → Estratégia → Metodologia
    div_agg = (f'<div class="page"><div class="topbar"></div><div class="cover-h" style="margin-top:220px">'
               f'<h1>Seção C<br>Visão agregada</h1><div class="csubt">Todos os {m["n"]} processos juntos — '
               f'atuação como autor e como réu somadas.</div></div></div>')
    sec_c = (p_vol + p_przA + p_przB + p_przC + p_przD + p_marcos
             + p_exito + p_exitB + p_fin + p_hon + p_comp + p_contra)
    pages = (p_capa + p_idx + p_perfil + alvo_pages + div_agg + sec_c + p_estr + p_met)
    tot = pages.count('__PGN__') + 1
    cnt = [1]
    def _pn(_): cnt[0] += 1; return str(cnt[0])
    pages = re.sub('__PGN__', _pn, pages).replace('__TOT__', str(tot))
    return RF.CSS(t) + f'<body>{pages}</body></html>'

# ---------------- CLI ----------------
def generate(excel_path, theme_id, mode, query, out_html, logo_mr=None, logo_ely=None, kind=None,
             comarca=None, vara=None, magistrado=None):
    th = RF.make_themes(logo_mr, logo_ely)[theme_id]
    df = RF.load_excel(excel_path)
    df = RF.apply_filtro(df, comarca, vara, magistrado)
    if len(df) == 0:
        raise ValueError('Nenhum processo no recorte selecionado (comarca/vara/magistrado).')
    m = metrics_entity(df, mode, query, kind)
    m['recorte'] = RF.recorte_label(comarca, vara, magistrado)
    with open(out_html, 'w', encoding='utf-8') as f:
        f.write(build_html_entity(th, m))
    return out_html, m

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--excel', required=True); ap.add_argument('--theme', default='mr')
    ap.add_argument('--mode', required=True, help='NMPARTE|DOCPARTE|NUMOAB|NMADVOGADO')
    ap.add_argument('--query', required=True)
    ap.add_argument('--kind', default=None, choices=['adv', 'parte'],
                    help="força o tipo de relatório (adv=advogado, parte=pessoa/empresa); se omitido, infere pelo modo")
    ap.add_argument('--out-html', dest='out_html', required=True)
    ap.add_argument('--logo-mr', dest='logo_mr'); ap.add_argument('--logo-ely', dest='logo_ely')
    ap.add_argument('--comarca', default=None); ap.add_argument('--vara', default=None); ap.add_argument('--magistrado', default=None)
    args = ap.parse_args()
    out, m = generate(args.excel, args.theme, args.mode, args.query, args.out_html, args.logo_mr, args.logo_ely, args.kind,
                      args.comarca, args.vara, args.magistrado)
    print("OK", out, "| alvo=", m['alvo_nome'], "| kind=", m['alvo_kind'], "| pctIdent=", m['pctIdent'])
