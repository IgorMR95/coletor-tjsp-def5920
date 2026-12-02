# -*- coding: utf-8 -*-
import base64, os, io, sys, math, html, re, datetime, unicodedata
from collections import Counter
import pandas as pd, numpy as np
from PIL import Image


def _to_b64(img):
    buf=io.BytesIO(); img.save(buf,'PNG'); return "data:image/png;base64,"+base64.b64encode(buf.getvalue()).decode()
_TRANSP="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
# ---------------- THEMES ----------------
def make_themes(logo_mr=None, logo_ely=None):
    NEU=dict(id='neutro', brand="Coletor TJSP — e-SAJ/TJSP", logo=_TRANSP, logoh=1,
      pageBg="#ffffff", coverGrad="linear-gradient(135deg,#0f2a6b 0%,#1847b4 55%,#1f5ae0 100%)",
      cardBg="#ffffff", cardBorder="#e6e9ef", ink="#1f2937", body="#374151", muted="#94a3b8",
      acc="#1f5ae0", acc2="#2f6df6", numInk="#ffffff", track="#eef1f5",
      topbar="linear-gradient(90deg,#0f2a6b,#1f5ae0,#2f6df6)", footBg="#0f172a", footText="#cbd5e1",
      coverInk="#ffffff", coverSub="#c7d6f5", footInk="#ffffff",
      grid="#e2e8f0", axis="#475569", label="#334155",
      series=["#1f5ae0","#2f6df6","#60a5fa","#0ea5e9","#94a3b8","#cbd5e1","#7c3aed","#0891b2"])
    NEU["resultado"]={'Procedente':'#10b981','Parcial':'#f59e0b','Improcedente':'#ef4444','Acordo/Homolog.':'#6366f1','Extinto':'#94a3b8','Outros':'#cbd5e1'}
    NEU["heat"]=("#f1f5f9","#1f5ae0")
    return {'neutro':NEU,'mr':NEU,'elysium':NEU}

# ---------------- DATA / METRICS ----------------
DAYM=30.4375
def _prepare(df):
    for c in ['valor_acao_num','ano_distribuicao','mes_distribuicao','tempo_ate_sentenca_dias',
              'tempo_ate_julgamento_recurso_dias','tempo_sentenca_julgamento_dias','qtd_partes','qtd_partes_sem_advogado']:
        if c in df: df[c]=pd.to_numeric(df[c],errors='coerce')
    if 'tem_sentenca' in df:
        df['tem_sentenca']=df['tem_sentenca'].astype(str).str.lower().isin(['true','1','1.0','sim','verdadeiro'])
    # CORREÇÃO: presença no cposg/cposgcr (só o nº) NÃO significa recurso/juizado.
    # Só conta se houver dados reais (relator/órgão/câmara), não apenas o número do processo.
    def ne(col):
        if col not in df.columns: return pd.Series(False,index=df.index)
        s=df[col].astype(str).str.strip()
        return df[col].notna() & (s.str.len()>0) & (~s.str.lower().isin(['nan','none','-','','na']))
    df['tem_segundo_grau']  = ne('SG_Relator')   | ne('SG_Orgao')
    df['tem_juizado_especial'] = ne('SGCR_Relator') | ne('SGCR_Partes_Raw')
    # bucket de mérito refinado (extinto → pagamento/prescrição/acordo/sem-mérito via inciso do CPC)
    if 'tem_sentenca' in df.columns:
        df['_bucket']=df.apply(lambda r: bucket_fino(r) if r.get('tem_sentenca') else None, axis=1)
    else:
        df['_bucket']=None
    return df
def load_excel(path):
    xls=pd.ExcelFile(path); sheet=None
    for s in ['dados','processos_arrumados']:
        if s in xls.sheet_names: sheet=s; break
    return _prepare(pd.read_excel(path,sheet_name=sheet or xls.sheet_names[0]))

# ---- recorte do relatório (comarca/vara/magistrado) — filtra a base antes das métricas ----
def apply_filtro(df, comarca=None, vara=None, magistrado=None):
    if comarca and 'comarca' in df.columns:
        df=df[df['comarca'].astype(str).str.strip()==str(comarca).strip()]
    if vara and 'vara_atual' in df.columns:
        df=df[df['vara_atual'].astype(str).str.strip()==str(vara).strip()]
    if magistrado and 'magistrado_sentenca' in df.columns:
        df=df[df['magistrado_sentenca'].astype(str).str.strip()==str(magistrado).strip()]
    return df
def recorte_label(comarca=None, vara=None, magistrado=None):
    parts=[]
    if comarca: parts.append(str(comarca))
    if vara: parts.append(str(vara))
    if magistrado: parts.append('Mag. '+str(magistrado))
    return ' · '.join(parts)

def bucket(r):
    r=str(r).lower()
    if 'improcedente' in r: return 'Improcedente'
    if 'parcial' in r: return 'Parcial'
    if 'procedente' in r: return 'Procedente'
    if 'homolog' in r: return 'Acordo/Homolog.'
    if 'extinto' in r: return 'Extinto'
    return 'Outros'
RES_ORDER=['Procedente','Parcial','Improcedente','Acordo/Homolog.','Extinto','Outros']

# ===== refinamento do "extinto" pelo ARTIGO/INCISO do CPC no dispositivo =====
# Uma sentença rotulada apenas "extinto" pode esconder desfechos opostos. Em vez de adivinhar
# por palavras soltas, lê-se o artigo+inciso citado na parte que decide:
#   924, II → satisfação (pagamento)=vitória | 924, III / 487, III"b" (transação)=acordo
#   487, II (prescrição/decadência) e 924, IV/V (renúncia/prescr. intercorrente)=derrota do autor
#   487, III"a" (reconhecimento da procedência)=vitória | 485 (qq inciso)/924, I/indeferimento=sem mérito
def norm_txt(s):
    if s is None or (isinstance(s,float) and pd.isna(s)): return ''
    s=unicodedata.normalize('NFKD',str(s)).encode('ascii','ignore').decode().lower()
    return re.sub(r'\s+',' ',s.replace('_x000d_',' ')).strip()
_DISP_ANCHORS=('pelo exposto','ante o exposto','diante do exposto','isto posto','posto isso','do exposto')
_ROM=r'(?:ix|iv|v?i{1,3}|v)'
_ART_RX=re.compile(r'art(?:igo|\.|)\s*(\d{3,4})((?:[\s,]+(?:incisos?|inc\.?|,|e)?\s*'+_ROM+r'\b)*)',re.I)
def _disp(t):
    t=norm_txt(t)
    for a in _DISP_ANCHORS:
        i=t.rfind(a)
        if i>=0: return t[i:i+500]
    ms=list(re.finditer(r'extin|julgo|declaro',t))
    return t[ms[-1].start():ms[-1].start()+500] if ms else t[-500:]
def _arts(d):
    out=set()
    for m in _ART_RX.finditer(d):
        num=m.group(1); incs=re.findall(_ROM,m.group(2) or '')
        if incs:
            for i in incs: out.add(f'{num}-{i}')
        else: out.add(num)
    return out
def refine_extinto(inteiro_teor):
    """Sub-classifica um 'extinto': 'Pagamento' | 'Acordo' | 'Perda' | 'SemMerito'."""
    d=_disp(inteiro_teor)
    if not d: return 'SemMerito'
    a=_arts(d)
    if '924-ii' in a: return 'Pagamento'
    if '487-iii' in a:
        if re.search(r'transa|acordo|compos[iç]',d): return 'Acordo'
        if 'renunc' in d: return 'Perda'
        if 'reconhec' in d: return 'Pagamento'
        return 'Acordo'
    if '924-iii' in a: return 'Acordo'
    if '487-ii' in a: return 'Perda'
    if '924-iv' in a or '924-v' in a: return 'Perda'
    if not any(x.startswith('485') or x.startswith('924') for x in a):
        if re.search(r'satisfa[cç]|integralmente\s+(quitad|pag)|adimplid|pel[oa]\s+pagamento',d): return 'Pagamento'
        if re.search(r'\btransa[cç]|\bacordo\b|compos[iç]',d): return 'Acordo'
        if re.search(r'prescri|decadenc',d): return 'Perda'
    return 'SemMerito'
EXT_LABELS={'Pagamento':'Extinto c/ pagamento (924 II)','Acordo':'Extinto c/ acordo (924 III/487 III)',
            'Perda':'Extinto por prescrição/renúncia','SemMerito':'Extinto sem mérito (485)'}
# bucket refinado (mantém as MESMAS categorias do RES_ORDER, sem novas cores):
#   pagamento/satisfação → conta como Procedente; prescrição/renúncia → Improcedente;
#   transação → Acordo/Homolog.; sem mérito → Extinto.
_EXT_TO_RES={'Pagamento':'Procedente','Acordo':'Acordo/Homolog.','Perda':'Improcedente','SemMerito':'Extinto'}
def bucket_fino(row):
    bk=bucket(row.get('resultado_sentenca'))
    if bk!='Extinto': return bk
    return _EXT_TO_RES[refine_extinto(row.get('inteiro_teor_sentenca'))]

def pct(a,b): return round(100*a/b) if b else 0
def meses(s):
    s=s.dropna(); s=s[s>0]
    return s/DAYM if len(s) else pd.Series([],dtype=float)

_ROLE_RX=re.compile(r'(apelante|agravante|recorrente|embargante|apelad[oa]|agravad[oa]|recorrid[oa]|interessad[oa])\s*:?:',re.I)
def parse_sg(raw):
    if not isinstance(raw,str): return []
    txt=raw.replace('\xa0',' '); out=[]; ms=list(_ROLE_RX.finditer(txt))
    for i,mt in enumerate(ms):
        role=mt.group(1).lower()
        seg=txt[mt.end(): ms[i+1].start() if i+1<len(ms) else len(txt)]
        sp=re.split(r'Advogad[oa]\s*:?',seg)
        nome=re.sub(r'\s+',' ',sp[0]).strip(' :')
        advs=[re.sub(r'\s+',' ',a).strip(' :') for a in sp[1:]]
        advs=[a for a in advs if a and a.lower()!='sem advogado']
        out.append((role,nome,advs))
    return out
APP_PFX=('apelant','agravant','recorrent','embargant'); APD_PFX=('apelad','agravad','recorrid')
def clean_nm(s): return re.sub(r'\s+',' ',str(s)).strip()[:34]

def _hon_pct(t):
    for m in re.finditer(r'honor[áa]rios', t, re.I):
        w=t[m.start():m.start()+170]
        if 'contratu' in w.lower(): continue
        mm=re.search(r'(\d{1,2})\s*%', w)
        if mm and 1<=int(mm.group(1))<=30: return int(mm.group(1))
    return None
def _hon_val(t):
    for m in re.finditer(r'honor[áa]rios', t, re.I):
        w=t[m.start():m.start()+170]
        if 'contratu' in w.lower(): continue
        mm=re.search(r'R\$\s*([\d\.]+,\d{2})', w)
        if mm:
            v=float(mm.group(1).replace('.','').replace(',','.'))
            if 100<=v<=1e6: return v
    return None
def _pct_near(t,word,lo,hi):
    m=re.search(word+r'[^.%]{0,40}?(\d{1,2})\s*%', t, re.I)
    return int(m.group(1)) if m and lo<=int(m.group(1))<=hi else None
_MARCOS=[('Citação',r'cita[çc][ãa]o|\bcitad'),('Liminar/tutela',r'liminar|tutela de urg|tutela antecip|tutela provis'),
         ('Penhora',r'penhora'),('Bloqueio',r'sisbajud|bacenjud|bloqueio'),('Leilão/hasta',r'leil[ãa]o|hasta p|aliena[çc][ãa]o judicial'),
         ('Levantamento (recebimento)',r'levantamento')]
def _movs(txt):
    out=[]
    for m in re.finditer(r'\[(\d{2}/\d{2}/\d{4})\]\s*([^\[]{0,90})', txt):
        d=pd.to_datetime(m.group(1),dayfirst=True,errors='coerce')
        if pd.notna(d): out.append((d,m.group(2).lower()))
    return out

def metrics(df):
    m={}
    n=len(df); m['n']=n
    sent=df[df['tem_sentenca']==True] if 'tem_sentenca' in df else df.iloc[0:0]
    m['comSent']=len(sent)
    anos=df['ano_distribuicao'].dropna().astype(int)
    m['periodo']= f"{anos.min()}–{anos.max()}" if len(anos) else "—"
    tm=meses(df['tempo_ate_sentenca_dias']) if 'tempo_ate_sentenca_dias' in df else pd.Series([],dtype=float)
    m['t']=dict(med=round(tm.median(),1) if len(tm) else 0, mean=round(tm.mean(),1) if len(tm) else 0,
                p25=round(tm.quantile(.25),1) if len(tm) else 0, p75=round(tm.quantile(.75),1) if len(tm) else 0,
                p90=round(tm.quantile(.90),1) if len(tm) else 0, count=len(tm))
    v=df['valor_acao_num'].dropna(); v=v[v>0]
    m['exp']=round(v.sum()); m['comValor']=len(v)
    # provisao
    prov=0.0
    for _,row in df.iterrows():
        val=row.get('valor_acao_num')
        if pd.isna(val) or val<=0: continue
        b=row.get('_bucket') if row.get('tem_sentenca') else None
        if b=='Procedente': prov+=val
        elif b=='Parcial': prov+=val*0.5
    m['prov']=round(prov)
    m['com2g']=int(df['tem_segundo_grau'].sum()) if 'tem_segundo_grau' in df else 0
    m['rec']=pct(m['com2g'], m['comSent']) if m['comSent'] else 0
    # recorribilidade KPI uses com2grau/comSent; turma recursal ~ tem_juizado_especial
    m['tr']=int(df['tem_juizado_especial'].sum()) if 'tem_juizado_especial' in df else 0
    # distrib resultados
    bs=sent['_bucket'] if len(sent) else pd.Series([],dtype=object)
    vc=bs.value_counts()
    m['resultados']=[(k,int(vc.get(k,0))) for k in RES_ORDER if vc.get(k,0)>0]
    # volume por ano
    m['volAno']=[(int(a),int(c)) for a,c in df['ano_distribuicao'].dropna().astype(int).value_counts().sort_index().items()]
    # mediana por ano
    g=df.dropna(subset=['ano_distribuicao','tempo_ate_sentenca_dias'])
    medAno=[]
    for a,sub in g.groupby(g['ano_distribuicao'].astype(int)):
        tt=meses(sub['tempo_ate_sentenca_dias'])
        if len(tt): medAno.append((int(a),round(tt.mean(),1)))
    m['medAno']=sorted(medAno)
    # heatmap mes x ano
    hm=df.dropna(subset=['ano_distribuicao','mes_distribuicao'])
    anos_h=sorted(hm['ano_distribuicao'].astype(int).unique())[-8:]
    mat={a:[0]*12 for a in anos_h}
    for _,r in hm.iterrows():
        a=int(r['ano_distribuicao']); mes=int(r['mes_distribuicao'])
        if a in mat and 1<=mes<=12: mat[a][mes-1]+=1
    m['heat']=(anos_h,[mat[a] for a in anos_h], max([max(v) for v in mat.values()],default=0))
    # exito por ano (stacked)
    ex=[]; sa=sent.dropna(subset=['ano_distribuicao'])
    for a,sub in sa.groupby(sa['ano_distribuicao'].astype(int)):
        bb=sub['_bucket'].value_counts().to_dict()
        ex.append((int(a),{k:int(bb.get(k,0)) for k in RES_ORDER}))
    m['exitoAno']=sorted(ex)[-12:]
    # exito por assunto (top by volume)
    m['exitoAssunto']=exito_por(sent,'assunto')
    m['exitoVara']=exito_por(sent,'vara_atual')
    # countBy helpers
    m['comarca']=topn(df,'comarca',10)
    m['classe']=topn(df,'classe',10)
    m['area']=topn(df,'area',8)
    m['assunto']=topn(df,'assunto',10)
    # tempos por chave
    m['slowAssunto']=slow_by(df,'assunto',8)
    m['slowVara']=slow_by(df,'vara_atual',8)
    # financeiro
    m['faixas']=faixas(v)
    m['pareto']=pareto(df)
    va=df.dropna(subset=['ano_distribuicao'])
    m['valAno']=[]
    for a,sub in va.groupby(va['ano_distribuicao'].astype(int)):
        pv=sub['valor_acao_num'][sub['valor_acao_num']>0]
        m['valAno'].append((int(a), int(round(pv.sum())) if len(pv) else 0, int(round(pv.mean())) if len(pv) else 0))
    m['valAno']=sorted(m['valAno'])
    # partes/advs
    m['partes']=top_names(df,'P1_Parte_1_Nome',12)
    m['advs']=top_names(df,'P1_Adv_1_Nome',12)
    m['semAdv']=int((df['qtd_partes_sem_advogado'].fillna(0)>0).sum()) if 'qtd_partes_sem_advogado' in df else 0
    # reforma
    rr=df['resultado_recurso'].dropna().astype(str).str.lower() if 'resultado_recurso' in df else pd.Series([],dtype=object)
    m['reforma']=dict(mant=int(rr.str.contains('improvido|mantid|negad').sum()),
                      ref=int(rr.str.contains('provido').sum() - rr.str.contains('improvido').sum()) if len(rr) else 0,
                      parc=int(rr.str.contains('parcial').sum()))
    m['reforma']['ref']=max(m['reforma']['ref'],0)
    # ----- extras p/ paridade com o relatório original -----
    yoy=[]; prev=None
    for a,c in m['volAno']:
        yoy.append((a,c, round((c-prev)/prev*100,1) if prev else 0)); prev=c
    m['yoy']=yoy
    cum=[]; s=0
    for a,c in m['volAno']: s+=c; cum.append((a,c,s))
    m['cumul']=cum
    co=[]
    for a,sub in va.groupby(va['ano_distribuicao'].astype(int)):
        co.append((int(a),len(sub),int(sub['tem_sentenca'].sum()),int(sub['tem_segundo_grau'].sum())))
    m['coorte']=sorted(co)
    tms=meses(df['tempo_ate_sentenca_dias'])
    edges=[(0,6,'0-6m'),(6,12,'6-12m'),(12,24,'1-2a'),(24,36,'2-3a'),(36,60,'3-5a'),(60,1e9,'5a+')]
    m['histPrazo']=[(lbl,int(((tms>=a)&(tms<b)).sum())) for a,b,lbl in edges]
    sp=[]; g2=df.dropna(subset=['assunto','tempo_ate_sentenca_dias'])
    key2=g2['assunto'].astype(str).str.slice(0,24)
    for k in key2.value_counts().head(6).index:
        tt=meses(g2[key2==k]['tempo_ate_sentenca_dias']).sort_values()
        if len(tt)>=3:
            sp.append((k,round(tt.min()),round(tt.quantile(.25)),round(tt.median()),round(tt.quantile(.75)),round(tt.quantile(.90)),len(tt)))
    m['spread']=sp
    m['slowMag']=slow_by(df,'magistrado_sentenca',8)
    def avgm(col):
        ss=meses(df[col]) if col in df else pd.Series([],dtype=float); return round(ss.mean(),1) if len(ss) else 0
    m['inst']=[('Prop.→Sent.',avgm('tempo_ate_sentenca_dias')),('Sent.→Acórdão',avgm('tempo_sentenca_julgamento_dias')),('Prop.→Acórdão',avgm('tempo_ate_julgamento_recurso_dias'))]
    sc=df.dropna(subset=['tempo_ate_sentenca_dias','valor_acao_num'])
    sc=sc[(sc['tempo_ate_sentenca_dias']>0)&(sc['valor_acao_num']>0)]
    m['scatter']=[(round(r['tempo_ate_sentenca_dias']/DAYM,1),float(r['valor_acao_num'])) for _,r in sc.head(400).iterrows()]
    m['funil']=[('Distribuídos',m['n']),('Com sentença',m['comSent']),('Com 2º grau',m['com2g'])]
    m['exitoMag']=exito_por(sent,'magistrado_sentenca')
    rec=[]
    ka=sent['assunto'].fillna('N/I').astype(str).str.slice(0,26)
    for k in ka.value_counts().head(8).index:
        sub=sent[ka==k]
        if len(sub)>=3: rec.append((k,round(100*sub['tem_segundo_grau'].sum()/len(sub))))
    m['recAssunto']=rec
    vmr=[]; sv=sent.dropna(subset=['valor_acao_num'])
    for b in RES_ORDER:
        sub=sv[(sv['_bucket']==b)&(sv['valor_acao_num']>0)]
        if len(sub): vmr.append((b,int(round(sub['valor_acao_num'].mean()))))
    m['valMedRes']=vmr
    pl=df['polo_alvo'].fillna('indefinido').astype(str).str.capitalize().value_counts() if 'polo_alvo' in df else pd.Series([],dtype=int)
    m['polo']=[(k,int(v)) for k,v in pl.items()]
    # benchmarking rápidos/lentos — vara unificada com comarca; 1º e 2º grau
    com_clean=df['comarca'].fillna('').astype(str).str.replace('Foro de ','',regex=False).str.replace('Foro ','',regex=False).str.strip()
    varakey=df['vara_atual'].fillna('N/I').astype(str).str.strip()+' — '+com_clean
    m['varaFast']=rank_time(df,varakey,'tempo_ate_sentenca_dias',7,True)
    m['varaSlow']=rank_time(df,varakey,'tempo_ate_sentenca_dias',7,False)
    mag=df['magistrado_sentenca'] if 'magistrado_sentenca' in df.columns else None
    m['magFast']=rank_time(df,mag,'tempo_ate_sentenca_dias',7,True)
    m['magSlow']=rank_time(df,mag,'tempo_ate_sentenca_dias',7,False)
    t2='tempo_sentenca_julgamento_dias' if 'tempo_sentenca_julgamento_dias' in df.columns else 'tempo_ate_julgamento_recurso_dias'
    cam=df['SG_Orgao'] if 'SG_Orgao' in df.columns else None
    rel=df['SG_Relator'] if 'SG_Relator' in df.columns else None
    m['camFast']=rank_time(df,cam,t2,7,True); m['camSlow']=rank_time(df,cam,t2,7,False)
    m['relFast']=rank_time(df,rel,t2,7,True); m['relSlow']=rank_time(df,rel,t2,7,False)
    m['exitoComarca']=exito_por(sent,'comarca')
    # advogados 1º grau: defendem (polo passivo = Adv_2); propõem = m['advs'] (Adv_1)
    m['advDefende']=top_names(df,'P1_Adv_2_Nome',12)
    # 2º grau: partes/advogados do recurso (parse de SG_Partes_Raw)
    cRec=Counter(); cRecAdv=Counter(); cRcdAdv=Counter()
    raws=df['SG_Partes_Raw'].dropna() if 'SG_Partes_Raw' in df.columns else []
    for raw in raws:
        for role,nome,advs in parse_sg(raw):
            ap=role.startswith(APP_PFX); ad=role.startswith(APD_PFX)
            if ad and nome: cRec[clean_nm(nome)]+=1
            if ap:
                for a in advs: cRecAdv[clean_nm(a)]+=1
            if ad:
                for a in advs: cRcdAdv[clean_nm(a)]+=1
    flt=lambda c:[(k,v) for k,v in c.most_common(25) if k and k.lower() not in ('','sem advogado','n/i')][:12]
    m['parteRecorrida']=flt(cRec); m['advRecorre']=flt(cRecAdv); m['advRecorrido']=flt(cRcdAdv)
    # comarcas/assuntos: % êxito (1ª inst.) e recorribilidade
    sg2=sent.copy()
    sg2['_g']=sg2['_bucket'].isin(('Procedente','Parcial','Acordo/Homolog.'))
    def exitorate(col,minc):
        key=sg2[col].fillna('N/I').astype(str).str.slice(0,28); rows=[]
        for k in key.value_counts().index:
            sub=sg2[key==k]
            if len(sub)>=minc and k.lower() not in ('n/i','nan'): rows.append((k,round(100*sub['_g'].mean())))
        return rows
    ce=exitorate('comarca',6)
    m['comExitoTop']=sorted(ce,key=lambda x:-x[1])[:8]; m['comExitoBottom']=sorted(ce,key=lambda x:x[1])[:8]
    m['assuntoExito1']=sorted(exitorate('assunto',5),key=lambda x:-x[1])[:8]
    keya=sent['assunto'].fillna('N/I').astype(str).str.slice(0,28); rr=[]
    for k in keya.value_counts().head(25).index:
        sub=sent[keya==k]
        if len(sub)>=4 and k.lower() not in ('n/i','nan'): rr.append((k,round(100*sub['tem_segundo_grau'].mean())))
    m['recAssunto']=sorted(rr,key=lambda x:-x[1])[:8]; m['recAssuntoLow']=sorted(rr,key=lambda x:x[1])[:8]
    # 2º grau extras: câmaras por volume + tempo até acórdão
    sgreal=df[df['tem_segundo_grau']==True]
    m['camVolume']=topn(sgreal,'SG_Orgao',10)
    ta=meses(df['tempo_sentenca_julgamento_dias']) if 'tempo_sentenca_julgamento_dias' in df.columns else pd.Series([],dtype=float)
    m['histAcordao']=[(lbl,int(((ta>=a)&(ta<b)).sum())) for a,b,lbl in [(0,3,'0-3m'),(3,6,'3-6m'),(6,12,'6-12m'),(12,24,'1-2a'),(24,1e9,'2a+')]]
    t2col='tempo_sentenca_julgamento_dias' if 'tempo_sentenca_julgamento_dias' in df.columns else None
    if 'data_julgamento_recurso' in df.columns and t2col:
        jr=df.dropna(subset=['data_julgamento_recurso',t2col]).copy()
        jr['_y']=jr['data_julgamento_recurso'].astype(str).str.extract(r'/(\d{4})')[0]
        mm2=[]
        for y,sub in jr.dropna(subset=['_y']).groupby('_y'):
            tt=meses(sub[t2col])
            if len(tt)>=2: mm2.append((int(y),round(tt.mean(),1)))
        m['medAno2']=sorted(mm2)
    else: m['medAno2']=[]
    # partes: ativo (propõem) e passivo (requeridas); partes sem advogado
    m['partesAtivo']=top_names(df,'P1_Parte_1_Nome',12)
    m['partesPassivo']=top_names(df,'P1_Parte_2_Nome',12)
    m['semAdvPartes']=int(pd.to_numeric(df['qtd_partes_sem_advogado'],errors='coerce').fillna(0).sum()) if 'qtd_partes_sem_advogado' in df.columns else 0
    # 2º grau: partes recorrentes (apelante) + sem advogado no recurso
    cRcte=Counter()
    for raw in raws:
        for role,nome,advs in parse_sg(raw):
            if role.startswith(APP_PFX) and nome: cRcte[clean_nm(nome)]+=1
    m['parteRecorrente']=flt(cRcte)
    sgr=df['SG_Partes_Raw'].dropna().astype(str) if 'SG_Partes_Raw' in df.columns else pd.Series([],dtype=object)
    m['semAdv2Proc']=int(sgr.str.contains('sem advogado',case=False).sum())
    m['semAdv2Partes']=int(sgr.str.count(r'(?i)sem advogado').sum())
    # partes SEM advogado por nome (presentes em + processos)
    NOADV={'','sem advogado','sem advogado(a)','réu revel','reu revel','ré revel','re revel','nan','none','não constituído','nao constituido','-','n/i'}
    csa1=Counter()
    for i in range(1,8):
        pc=f'P1_Parte_{i}_Nome'; ac=f'P1_Adv_{i}_Nome'
        if pc not in df.columns or ac not in df.columns: continue
        for p,a in zip(df[pc],df[ac]):
            if pd.isna(p): continue
            pn=clean_nm(p)
            if not pn or pn.lower() in NOADV: continue
            av=('' if pd.isna(a) else clean_nm(a)).lower()
            if av in NOADV: csa1[pn]+=1
    m['semAdvNomes1']=[(k,v) for k,v in csa1.most_common(25) if k.lower() not in NOADV][:14]
    csa2=Counter()
    for raw in raws:
        for role,nome,advs in parse_sg(raw):
            nm=clean_nm(nome)
            if nm and nm.lower() not in NOADV and not advs: csa2[nm]+=1
    m['semAdvNomes2']=[(k,v) for k,v in csa2.most_common(25) if k.lower() not in NOADV][:14]
    # ===== honorários / encargos (determinístico do inteiro teor) =====
    itx=df['inteiro_teor_sentenca'].fillna('').astype(str)
    valnum=pd.to_numeric(df['valor_acao_num'],errors='coerce')
    hp=itx.map(_hon_pct); hv=itx.map(_hon_val)
    hfin=[]
    for p,vv,vc in zip(hp,hv,valnum):
        if pd.notna(vv): hfin.append(vv)
        elif p is not None and pd.notna(vc) and vc>0: hfin.append(p/100.0*vc)
    hpv=hp.dropna(); hf=pd.Series(hfin,dtype=float)
    m['honPctMed']=int(hpv.median()) if len(hpv) else 0
    m['honPctDist']=[(f"{int(k)}%",int(c)) for k,c in hpv.value_counts().sort_index().items() if c>=3]
    m['honN']=int(len(hpv))
    m['honValMed']=int(hf.median()) if len(hf) else 0
    m['honValMean']=int(hf.mean()) if len(hf) else 0
    m['honValN']=int(len(hf))
    mp=itx.map(lambda t:_pct_near(t,'multa',1,20)).dropna()
    jp=itx.map(lambda t:_pct_near(t,'juros',1,5)).dropna()
    m['multaRate']=round(100*itx.str.contains('multa',case=False).mean())
    m['multaPctMed']=int(mp.median()) if len(mp) else 0
    m['jurosPctMed']=int(jp.median()) if len(jp) else 0
    m['jurosRate']=round(100*itx.str.contains('juros de mora',case=False).mean())
    m['correcaoRate']=round(100*itx.str.contains(r'corre[çc][ãa]o monet',case=False,regex=True).mean())
    m['art1336Rate']=round(100*itx.str.contains(r'1\.?336',regex=True).mean())
    # ===== marcos processuais (1ª movimentação = marco zero) =====
    parsed=df['ultimas_movimentacoes'].fillna('').astype(str).map(_movs)
    marcos=[]
    for nome,pat in _MARCOS:
        rx=re.compile(pat,re.I); times=[]
        for ms in parsed:
            if not ms: continue
            t0=min(d for d,_ in ms); ds=[d for d,seg in ms if rx.search(seg)]
            if ds:
                dt=(min(ds)-t0).days
                if dt>=0: times.append(dt/DAYM)
        s=pd.Series(times,dtype=float)
        marcos.append((nome, round(s.median(),1) if len(s) else None, round(s.mean(),1) if len(s) else None, len(s)))
    m['marcos']=marcos
    # ===== reincidência / concentração (não duplica rankings) =====
    reu=df['P1_Parte_2_Nome'].dropna().astype(str).str.strip()
    reu=reu[(reu.str.len()>3) & (~reu.str.lower().isin(_STOP_ADV))]
    vcr=reu.value_counts(); rein=vcr[vcr>=2]
    m['reincDev']=dict(distintos=int(vcr.size),reincidentes=int(rein.size),procReinc=int(rein.sum()),
                       pctProc=round(100*rein.sum()/max(len(reu),1)))
    adva=df['P1_Adv_1_Nome'].dropna().astype(str).str.strip()
    adva=adva[(adva.str.len()>3) & (~adva.str.lower().isin(_STOP_ADV))]
    vca=adva.value_counts()
    m['reincAdv']=dict(distintos=int(vca.size),esp5=int((vca>=5).sum()),top10share=round(100*vca.head(10).sum()/max(len(adva),1)))
    # ===== vale a pena (por classe top) =====
    sgv=sent.copy(); sgv['_g']=sgv['_bucket'].isin(('Procedente','Parcial','Acordo/Homolog.'))
    vp=[]
    for cl in sent['classe'].fillna('N/I').astype(str).value_counts().head(6).index:
        sub=sgv[sgv['classe'].astype(str)==cl]
        if len(sub)<8: continue
        ex=round(100*sub['_g'].mean())
        tk=int(pd.to_numeric(sub['valor_acao_num'],errors='coerce').dropna().median() or 0)
        tpv=(pd.to_numeric(sub['tempo_ate_sentenca_dias'],errors='coerce').dropna()/DAYM)
        tp=round(tpv.median(),1) if len(tpv) else 0
        vp.append((cl[:30],ex,tk,tp))
    m['valePena']=vp
    return m

def exito_por(sent,col):
    if col not in sent or len(sent)==0: return []
    out=[]
    vc=sent[col].fillna('N/I').astype(str).str.slice(0,32).value_counts().head(8)
    for k in vc.index:
        sub=sent[sent[col].fillna('N/I').astype(str).str.slice(0,32)==k]
        bb=sub['_bucket'].value_counts().to_dict()
        out.append((k,{kk:int(bb.get(kk,0)) for kk in RES_ORDER}))
    return out
def topn(df,col,n):
    if col not in df: return []
    return [(str(k)[:38],int(c)) for k,c in df[col].fillna('N/I').astype(str).value_counts().head(n).items()]
def slow_by(df,col,n):
    if col not in df or 'tempo_ate_sentenca_dias' not in df: return []
    g=df.dropna(subset=[col,'tempo_ate_sentenca_dias'])
    rows=[]
    for k,sub in g.groupby(g[col].astype(str).str.slice(0,32)):
        tt=meses(sub['tempo_ate_sentenca_dias'])
        if len(tt)>=2: rows.append((k,round(tt.mean(),1)))
    rows.sort(key=lambda x:-x[1]); return rows[:n]
def rank_time(df,key_series,time_col,n=8,fastest=True,minc=2):
    if key_series is None or time_col not in df.columns: return []
    g=pd.DataFrame({'_t':pd.to_numeric(df[time_col],errors='coerce'),'_k':key_series.astype(str).str.strip()})
    g=g[(g['_t']>0) & (~g['_k'].str.lower().isin(['nan','none','','-','n/i']))]
    rows=[]
    for k,sub in g.groupby('_k'):
        if len(sub)>=minc: rows.append((k[:30],round((sub['_t']/DAYM).mean(),1),len(sub)))
    rows.sort(key=lambda x:x[1],reverse=not fastest)
    return rows[:n]
def faixas(v):
    edges=[(0,5000,'<5k'),(5000,15000,'5–15k'),(15000,30000,'15–30k'),(30000,100000,'30–100k'),(100000,1e12,'100k+')]
    return [(lbl,int(((v>=a)&(v<b)).sum())) for a,b,lbl in edges]
def pareto(df):
    v=df[['numero','valor_acao_num']].dropna()
    v=v[v['valor_acao_num']>0].sort_values('valor_acao_num',ascending=False)
    tot=v['valor_acao_num'].sum() or 1; cum=0; out=[]
    for _,r in v.head(15).iterrows():
        cum+=r['valor_acao_num']; out.append((str(r['numero'])[-8:],float(r['valor_acao_num']),round(cum/tot*100,1)))
    return out, round(v.head(10)['valor_acao_num'].sum()/tot*100,1)
_STOP_ADV={'réu revel','reu revel','ré revel','re revel','sem advogado','sem advogado(a)','não constituído','nao constituido','autor','réu','reu','-','n/i','nan',''}
def top_names(df,col,n):
    if col not in df: return []
    s=df[col].dropna().astype(str).str.strip()
    s=s[(s.str.len()>2) & (~s.str.lower().isin(_STOP_ADV))]
    return [(k[:34],int(c)) for k,c in s.value_counts().head(n).items()]

# ---------------- CHART HELPERS (themed) ----------------
def esc(s): return html.escape(str(s))
def hx(c): return tuple(int(c[i:i+2],16) for i in (1,3,5))
def blend(c1,c2,f):
    a=hx(c1); b=hx(c2); return '#%02x%02x%02x'%tuple(int(a[i]+(b[i]-a[i])*f) for i in range(3))

def barh(data,color,t,valfmt=lambda v:f"{v:,}".replace(",","."),h=None):
    if not data: return '<div class="empty">Sem dados.</div>'
    mx=max(v for _,v in data) or 1
    return ''.join(
      f'<div class="barrow"><div class="barlbl" title="{esc(k)}">{esc(k)}</div>'
      f'<div class="bartrack" style="background:{t["track"]}"><div class="barfill" style="width:{max(v/mx*100,1):.0f}%;background:{color}"></div></div>'
      f'<div class="barval">{valfmt(v)}</div></div>' for k,v in data)

def barh_time(data,color,t,unit='m'):
    if not data: return '<div class="empty">Sem dados.</div>'
    mx=max(v for _,v,_ in data) or 1
    return ''.join(
      f'<div class="barrow"><div class="barlbl" title="{esc(k)}">{esc(k)}</div>'
      f'<div class="bartrack" style="background:{t["track"]}"><div class="barfill" style="width:{max(v/mx*100,1):.0f}%;background:{color}"></div></div>'
      f'<div class="barval2">{v}{unit} <span class="bn">· {c} proc</span></div></div>' for k,v,c in data)

def legend_res(t):
    return ''.join(f'<span class="lgi"><span class="dot" style="background:{t["resultado"][c]}"></span>{c}</span>' for c in RES_ORDER)
def stacked(rows,t):
    if not rows: return '<div class="empty">Sem dados.</div>'
    out=''
    for k,d in rows:
        tot=sum(d.values()) or 1
        segs=''.join(f'<span style="width:{d[c]/tot*100:.2f}%;background:{t["resultado"][c]}" title="{c}: {d[c]}"></span>' for c in RES_ORDER if d.get(c,0)>0)
        out+=f'<div class="strow"><div class="barlbl" title="{esc(k)}">{esc(k)}</div><div class="stbar">{segs}</div></div>'
    return f'<div class="lgrow">{legend_res(t)}</div>'+out

def heatmap(hm,t):
    anos,matrix,mx=hm
    if not anos: return '<div class="empty">Sem dados.</div>'
    M=['J','F','M','A','M','J','J','A','S','O','N','D']
    head=''.join(f'<div class="hcell hhdr">{m}</div>' for m in M)
    body=''
    for r,a in enumerate(anos):
        cells=''
        for c in range(12):
            v=matrix[r][c]; f=(v/mx) if mx else 0
            bg=blend(t['heat'][0],t['heat'][1],f) if v>0 else t['track']
            cells+=f'<div class="hcell" style="background:{bg};color:{t["ink"]}">{v or ""}</div>'
        body+=f'<div class="hrow"><div class="hyr">{a}</div>{cells}</div>'
    return f'<div class="heat"><div class="hrow"><div class="hyr"></div>{head}</div>{body}</div>'

def svg_line(data,color,t,w=700,h=210,yfmt=lambda v:f"{v:.0f}"):
    if len(data)<2: return '<div class="empty">Sem dados.</div>'
    xs=[d[0] for d in data]; ys=[d[1] for d in data]
    pad=34; ymax=max(ys)*1.1 or 1; ymin=0
    def X(i): return pad+ i*(w-pad-10)/(len(data)-1)
    def Y(v): return h-22-(v-ymin)/(ymax-ymin)*(h-40)
    pts=' '.join(f"{X(i):.1f},{Y(y):.1f}" for i,y in enumerate(ys))
    dots=''.join(f'<circle cx="{X(i):.1f}" cy="{Y(y):.1f}" r="3" fill="{color}"/>' for i,y in enumerate(ys))
    grid=''.join(f'<line x1="{pad}" y1="{h-22-k/4*(h-40):.1f}" x2="{w-10}" y2="{h-22-k/4*(h-40):.1f}" stroke="{t["grid"]}"/>'
                 f'<text x="4" y="{h-22-k/4*(h-40)+3:.1f}" fill="{t["axis"]}" font-size="9">{yfmt(ymax*k/4)}</text>' for k in range(5))
    xl=''
    step=max(1,len(data)//10)
    for i in range(0,len(data),step):
        xl+=f'<text x="{X(i):.1f}" y="{h-8}" fill="{t["axis"]}" font-size="9" text-anchor="middle">{xs[i]}</text>'
    return f'<svg width="{w}" height="{h}">{grid}<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="2.5"/>{dots}{xl}</svg>'

def svg_barv(data,color,t,w=700,h=210,valfmt=lambda v:f"{v}"):
    if not data: return '<div class="empty">Sem dados.</div>'
    ys=[v for _,v in data]; ymax=max(ys)*1.15 or 1; padL=40; padB=22; n=len(data)
    slot=(w-padL-12)/n; bw=slot*0.6
    out=''
    for k in range(5):
        yy=h-padB-k/4*(h-padB-14)
        out+=f'<line x1="{padL}" y1="{yy:.0f}" x2="{w-12}" y2="{yy:.0f}" stroke="{t["grid"]}"/>'
        out+=f'<text x="{padL-6}" y="{yy+3:.0f}" fill="{t["axis"]}" font-size="9" text-anchor="end">{round(ymax*k/4)}</text>'
    step=max(1,n//12)
    for i,(k,v) in enumerate(data):
        x=padL+i*slot+(slot-bw)/2; bh=v/ymax*(h-padB-14); y=h-padB-bh
        out+=f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{bh:.1f}" rx="3" fill="{color}"/>'
        if n<=16: out+=f'<text x="{x+bw/2:.1f}" y="{y-4:.1f}" fill="{t["label"]}" font-size="9" text-anchor="middle">{valfmt(v)}</text>'
        if i%step==0: out+=f'<text x="{x+bw/2:.1f}" y="{h-padB+13}" fill="{t["axis"]}" font-size="9" text-anchor="middle">{esc(k)}</text>'
    return f'<svg width="{w}" height="{h}">{out}</svg>'

def svg_pareto(pr,t,w=700,h=240):
    data,top10=pr
    if not data: return '<div class="empty">Sem dados.</div>'
    vals=[d[1] for d in data]; vmax=max(vals)*1.1 or 1; pad=40; n=len(data)
    bw=(w-pad-30)/n*0.6
    out=''
    for i,(lbl,v,cum) in enumerate(data):
        x=pad+i*(w-pad-30)/n
        bh=v/vmax*(h-50); y=h-30-bh
        out+=f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{bh:.1f}" fill="{t["acc"]}" rx="2"/>'
    cpts=' '.join(f"{pad+i*(w-pad-30)/n+bw/2:.1f},{h-30-(cum/100)*(h-50):.1f}" for i,(_,_,cum) in enumerate(data))
    out+=f'<polyline points="{cpts}" fill="none" stroke="{t["acc2"]}" stroke-width="2"/>'
    out+=''.join(f'<circle cx="{pad+i*(w-pad-30)/n+bw/2:.1f}" cy="{h-30-(cum/100)*(h-50):.1f}" r="2.5" fill="{t["acc2"]}"/>' for i,(_,_,cum) in enumerate(data))
    for k in range(5):
        out+=f'<text x="{w-26}" y="{h-30-k/4*(h-50)+3:.0f}" fill="{t["axis"]}" font-size="9">{k*25}%</text>'
    return f'<svg width="{w}" height="{h}">{out}</svg>'

def donut(res,t,size=180):
    tot=sum(v for _,v in res) or 1; acc=0; stops=[]
    for name,v in res:
        a=acc/tot*360; b=(acc+v)/tot*360; acc+=v
        stops.append(f"{t['resultado'].get(name,'#888')} {a:.1f}deg {b:.1f}deg")
    leg=''.join(f'<div class="lg"><span class="dot" style="background:{t["resultado"].get(n,"#888")}"></span>{n} <b>{round(v/tot*100)}%</b></div>' for n,v in res)
    return (f'<div class="chartrow"><div class="donut" style="background:conic-gradient({", ".join(stops)})">'
            f'<div class="dhole" style="background:{t["cardBg"]}"></div></div><div>{leg}</div></div>')

def donut_g(data,colors,t):
    tot=sum(v for _,v in data) or 1; acc=0; stops=[]
    for i,(n,v) in enumerate(data):
        a=acc/tot*360; b=(acc+v)/tot*360; acc+=v; stops.append(f"{colors[i%len(colors)]} {a:.1f}deg {b:.1f}deg")
    leg=''.join(f'<div class="lg"><span class="dot" style="background:{colors[i%len(colors)]}"></span>{esc(n)} <b>{round(v/tot*100)}%</b></div>' for i,(n,v) in enumerate(data))
    return f'<div class="chartrow"><div class="donut" style="background:conic-gradient({", ".join(stops)})"><div class="dhole" style="background:{t["cardBg"]}"></div></div><div>{leg}</div></div>'

def combo_svg(data,t,barcolor,linecolor,w=330,h=200,barfmt=None,linefmt=None):
    if not data: return '<div class="empty">Sem dados.</div>'
    barfmt=barfmt or (lambda v:f"{int(round(v))}"); linefmt=linefmt or (lambda v:f"{v:.0f}")
    xs=[d[0] for d in data]; bv=[d[1] for d in data]; lv=[d[2] for d in data]
    padL=46; padR=40; padB=20; n=len(data); slot=(w-padL-padR)/n; bw=slot*0.5
    bmax=max(bv)*1.15 or 1; lmin=min(0,min(lv)); lmax=max(lv)
    if lmax==lmin: lmax=lmin+1
    BX=lambda i: padL+i*slot+(slot-bw)/2
    BY=lambda v: h-padB-v/bmax*(h-padB-14)
    LY=lambda v: h-padB-(v-lmin)/(lmax-lmin)*(h-padB-14)
    out=''
    for k in range(5):
        yy=h-padB-k/4*(h-padB-14)
        out+=f'<line x1="{padL}" y1="{yy:.0f}" x2="{w-padR}" y2="{yy:.0f}" stroke="{t["grid"]}"/>'
        out+=f'<text x="{padL-5}" y="{yy+3:.0f}" fill="{t["axis"]}" font-size="8" text-anchor="end">{barfmt(bmax*k/4)}</text>'
        out+=f'<text x="{w-padR+4}" y="{yy+3:.0f}" fill="{linecolor}" font-size="8">{linefmt(lmin+(lmax-lmin)*k/4)}</text>'
    for i,v in enumerate(bv):
        y=BY(v); out+=f'<rect x="{BX(i):.1f}" y="{y:.1f}" width="{bw:.1f}" height="{max(h-padB-y,0):.1f}" rx="2" fill="{barcolor}"/>'
    out+=f'<polyline points="{" ".join(f"{BX(i)+bw/2:.1f},{LY(v):.1f}" for i,v in enumerate(lv))}" fill="none" stroke="{linecolor}" stroke-width="2"/>'
    out+=''.join(f'<circle cx="{BX(i)+bw/2:.1f}" cy="{LY(v):.1f}" r="2.2" fill="{linecolor}"/>' for i,v in enumerate(lv))
    for i in range(0,n,max(1,n//8)): out+=f'<text x="{BX(i)+bw/2:.1f}" y="{h-padB+12}" fill="{t["axis"]}" font-size="8" text-anchor="middle">{xs[i]}</text>'
    return f'<svg width="{w}" height="{h}">{out}</svg>'

def grouped_svg(data,t,w=330,h=200):
    if not data: return '<div class="empty">Sem dados.</div>'
    cols=[t['series'][0],t['series'][2],t['acc2']]
    allv=[v for r in data for v in r[1:]]; mx=max(allv)*1.15 or 1
    pad=28; n=len(data); slot=(w-pad-8)/n; bw=slot*0.26
    out=''
    for i,(x,a,b,c) in enumerate(data):
        for j,v in enumerate((a,b,c)):
            bx=pad+i*slot+slot*0.08+j*bw; y=h-18-v/mx*(h-34)
            out+=f'<rect x="{bx:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{max(h-18-y,0):.1f}" fill="{cols[j]}" rx="1"/>'
        if i%max(1,n//9)==0: out+=f'<text x="{pad+i*slot+slot/2:.1f}" y="{h-5}" fill="{t["axis"]}" font-size="8" text-anchor="middle">{x}</text>'
    lg=f'<div class="minilg"><span><i style="background:{cols[0]}"></i>Total</span><span><i style="background:{cols[1]}"></i>Sentença</span><span><i style="background:{cols[2]}"></i>2º grau</span></div>'
    return lg+f'<svg width="{w}" height="{h}">{out}</svg>'

def scatter_svg(pts,t,w=700,h=210):
    if not pts: return '<div class="empty">Sem dados.</div>'
    xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
    xmax=max(xs)*1.05 or 1; ymax=max(ys)*1.05 or 1; padL=54; padB=30
    X=lambda v: padL+v/xmax*(w-padL-14); Y=lambda v: h-padB-v/ymax*(h-padB-12)
    out=''
    for k in range(5):
        yy=h-padB-k/4*(h-padB-12)
        out+=f'<line x1="{padL}" y1="{yy:.0f}" x2="{w-14}" y2="{yy:.0f}" stroke="{t["grid"]}"/>'
        out+=f'<text x="{padL-6}" y="{yy+3:.0f}" fill="{t["axis"]}" font-size="9" text-anchor="end">{brlshort(ymax*k/4)}</text>'
        xv=xmax*k/4
        out+=f'<text x="{X(xv):.0f}" y="{h-padB+14}" fill="{t["axis"]}" font-size="9" text-anchor="middle">{xv:.0f}m</text>'
    out+=''.join(f'<circle cx="{X(x):.1f}" cy="{Y(y):.1f}" r="2.6" fill="{t["acc"]}" fill-opacity="0.42"/>' for x,y in pts)
    out+=f'<text x="{padL+(w-padL)/2:.0f}" y="{h-3}" fill="{t["axis"]}" font-size="9" text-anchor="middle">meses até sentença</text>'
    return f'<svg width="{w}" height="{h}">{out}</svg>'

def funnel_html(data,t):
    if not data: return '<div class="empty">Sem dados.</div>'
    w=320; h=190; mx=max(v for _,v in data) or 1; n=len(data); segh=(h-12)/n
    wf=[max(v/mx,0.16) for _,v in data]; cx=w/2; out=''
    for i,(name,v) in enumerate(data):
        wt=wf[i]*(w-30); wb=(wf[i+1] if i+1<n else wf[i]*0.55)*(w-30)
        y0=6+i*segh; y1=y0+segh-5
        c=t['series'][i%len(t['series'])]; tc=t['numInk'] if i<3 else t['ink']
        out+=f'<polygon points="{cx-wt/2:.1f},{y0:.1f} {cx+wt/2:.1f},{y0:.1f} {cx+wb/2:.1f},{y1:.1f} {cx-wb/2:.1f},{y1:.1f}" fill="{c}"/>'
        out+=f'<text x="{cx:.0f}" y="{(y0+y1)/2+4:.0f}" fill="{tc}" font-size="11" font-weight="700" text-anchor="middle">{esc(name)}: {v}</text>'
    return f'<div style="display:flex;justify-content:center"><svg width="{w}" height="{h}">{out}</svg></div>'

def treemap_svg(data,t,w=700,h=220):
    if not data: return '<div class="empty">Sem dados.</div>'
    data=data[:8]; tot=sum(v for _,v in data) or 1; x=0; out=''
    for i,(name,v) in enumerate(data):
        bw=v/tot*w; c=t['series'][i%len(t['series'])]; tc=t['numInk'] if i<3 else t['ink']
        out+=f'<rect x="{x:.1f}" y="0" width="{bw:.1f}" height="{h}" fill="{c}" stroke="{t["pageBg"]}" stroke-width="2"/>'
        if bw>44:
            out+=f'<text x="{x+6:.1f}" y="17" fill="{tc}" font-size="9.5" font-weight="700">{esc(name[:max(2,int(bw/6.2))])}</text><text x="{x+6:.1f}" y="31" fill="{tc}" font-size="9">{v}</text>'
        x+=bw
    return f'<svg width="{w}" height="{h}">{out}</svg>'

def spread_html(data,t):
    if not data: return '<div class="empty">Sem dados.</div>'
    mx=max(d[5] for d in data) or 1; P=lambda v:v/mx*100; out='<div class="spread">'
    for k,mn,p25,med,p75,p90,cnt in data:
        out+=(f'<div class="sprow"><div class="splbl" title="{esc(k)}">{esc(k)}</div>'
              f'<div class="sptrack" style="background:{t["track"]}">'
              f'<div class="spwh" style="left:{P(mn):.0f}%;width:{max(P(p90)-P(mn),1):.0f}%;background:{t["muted"]}"></div>'
              f'<div class="spbox" style="left:{P(p25):.0f}%;width:{max(P(p75)-P(p25),1):.0f}%;border-color:{t["acc"]}"></div>'
              f'<div class="spmed" style="left:{P(med):.0f}%;background:{t["acc"]}"></div></div>'
              f'<div class="spval">{med}m·n{cnt}</div></div>')
    return out+f'<div class="csub" style="margin-top:4px">caixa=p25–p75 · traço=mediana · linha=mín–p90 (meses)</div></div>'

def table_marcos(data,t):
    body=''
    for n,med,mean,c in data:
        if not c: continue
        body+=f'<tr><td class="tl">{esc(n)}</td><td>{med}m</td><td>{mean}m</td><td>{c}</td></tr>'
    return (f'<table class="mtab"><thead><tr><th class="tl">Marco processual</th><th>Tempo mediano</th>'
            f'<th>Tempo médio</th><th>Nº de casos</th></tr></thead><tbody>{body}</tbody></table>')
def timeline_marcos(data,t,w=700,h=92):
    pts=sorted([(n,med) for n,med,mn,c in data if c and med is not None],key=lambda x:x[1])
    if not pts: return ''
    pad=48; y=50; step=(w-2*pad)/max(len(pts)-1,1)
    out=f'<line x1="{pad}" y1="{y}" x2="{w-pad}" y2="{y}" stroke="{t["acc2"]}" stroke-width="2"/>'
    for i,(n,mv) in enumerate(pts):
        x=pad+i*step
        out+=f'<circle cx="{x:.0f}" cy="{y}" r="5" fill="{t["acc"]}"/>'
        out+=f'<text x="{x:.0f}" y="{y-12}" fill="{t["ink"]}" font-size="8.5" text-anchor="middle" font-weight="700">{esc(n.split("(")[0].strip())}</text>'
        out+=f'<text x="{x:.0f}" y="{y+18}" fill="{t["acc"]}" font-size="9.5" text-anchor="middle">{mv}m</text>'
    return f'<svg width="{w}" height="{h}">{out}</svg>'

# ---------------- HTML ASSEMBLY ----------------
def brl(n): return "R$ "+f"{int(n):,}".replace(",",".")
def brlshort(n):
    n=abs(n)
    if n>=1e6: return f"R$ {n/1e6:.1f}M"
    if n>=1e3: return f"R$ {n/1e3:.0f}k"
    return f"R$ {n:.0f}"

def insights(m,alvo):
    out=[]
    out.append(f"Foram analisados <b>{m['n']} processos</b>, no período <b>{m['periodo']}</b>.")
    if m['t']['med']: out.append(f"Tempo até a sentença: <b>mediana de {m['t']['med']} meses</b> (média {m['t']['mean']}; P90 {m['t']['p90']}).")
    if m['resultados']:
        tot=sum(v for _,v in m['resultados']); d={k:v for k,v in m['resultados']}
        out.append(f"Dos {tot} com sentença: <b>{pct(d.get('Procedente',0),tot)}% procedentes</b>, {pct(d.get('Parcial',0),tot)}% parciais e {pct(d.get('Improcedente',0),tot)}% improcedentes.")
    out.append(f"Exposição total (valor das causas): <b>{brl(m['exp'])}</b>; provisão provável estimada: <b>{brl(m['prov'])}</b>.")
    if m['pareto'][0]: out.append(f"Concentração de risco: os <b>10 maiores processos</b> somam {m['pareto'][1]}% do valor total.")
    if m['partes']: out.append(f"Parte mais recorrente (potencial alvo): <b>{esc(m['partes'][0][0])}</b> em {m['partes'][0][1]} processos.")
    if m['comSent']: out.append(f"Recorribilidade de <b>{m['rec']}%</b> (processos com sentença que sobem ao 2º grau).")
    return out

def _wr_total(m):
    rs=m.get('resultados',[]); tot=sum(v for _,v in rs) or 1; d={k:v for k,v in rs}
    return round(100*(d.get('Procedente',0)+d.get('Parcial',0)+d.get('Acordo/Homolog.',0))/tot)
def _acordo_pct(m):
    rs=m.get('resultados',[]); tot=sum(v for _,v in rs) or 1; d={k:v for k,v in rs}
    return round(100*d.get('Acordo/Homolog.',0)/tot)
def marco_get(m,nome):
    for n,med,mn,c in m.get('marcos',[]):
        if n.startswith(nome) and c and med is not None: return med
    return None
def sumario_gestor(m):
    wr=_wr_total(m); cit=marco_get(m,'Citação'); lev=marco_get(m,'Levantamento'); pen=marco_get(m,'Penhora')
    t=f"<b>{wr}%</b> das ações com sentença terminam com ganho (total, parcial ou acordo). "
    t+=f"O tempo típico até a sentença é de <b>{m['t']['med']} meses</b>"
    if cit: t+=f", com citação em ~{cit}m"
    if pen: t+=f" e penhora em ~{pen}m"
    if lev: t+=f"; quando há recebimento (levantamento), ele ocorre em ~{lev}m"
    t+=". "
    if m['honPctMed']: t+=f"Vencendo, além da dívida o condomínio recupera <b>honorários de sucumbência de ~{m['honPctMed']}%</b> (mediana ~{brlshort(m['honValMed'])}). "
    rd=m['reincDev']
    if rd['reincidentes']: t+=f"Há <b>{rd['reincidentes']} devedores reincidentes</b> (≥2 ações), sinal de inadimplência crônica."
    return t
def sumario_advogado(m):
    t=f"Honorário de sucumbência mediano de <b>{m['honPctMed']}%</b> (~{brlshort(m['honValMed'])} por ação). "
    t+=f"Prazo mediano até a sentença de <b>{m['t']['med']}m</b>; recorribilidade de <b>{m['rec']}%</b>. "
    if m['multaPctMed'] or m['jurosPctMed']: t+=f"Encargos típicos fixados: multa <b>{m['multaPctMed']}%</b> e juros de mora <b>{m['jurosPctMed']}%</b>. "
    vf=m.get('varaFast'); vs=m.get('varaSlow')
    if vf and vs: t+=f"O tempo varia bastante por vara (de ~{vf[0][1]:.0f}m a ~{vs[0][1]:.0f}m) — vale escolher bem a estratégia processual."
    return t
def recomendacoes(m):
    wr=_wr_total(m); acp=_acordo_pct(m); r=[]
    if wr>=65: r.append(f"A judicialização apresenta <b>alta taxa de êxito histórica ({wr}%)</b> — é uma via consistente de recuperação.")
    elif wr>=45: r.append(f"Êxito histórico moderado (<b>{wr}%</b>) — selecionar bem os casos e instruir com documentação completa eleva a chance.")
    else: r.append(f"Êxito histórico baixo (<b>{wr}%</b>) — convém avaliar caso a caso antes de litigar.")
    if acp<15: r.append(f"Acordos são minoria (<b>{acp}%</b>): a maioria se resolve por decisão — instrução sólida tende a valer mais que apostar em composição.")
    else: r.append(f"Parcela relevante (<b>{acp}%</b>) termina em acordo: propor composição cedo pode encurtar o ciclo.")
    if m['t']['med']>=12: r.append(f"Prazos longos (mediana <b>{m['t']['med']}m</b> até sentença): pedidos de tutela/efetividade desde o início ajudam a antecipar resultado.")
    cit=marco_get(m,'Citação')
    if cit and cit>3: r.append(f"A citação leva ~<b>{cit}m</b>: endereço atualizado do devedor reduz esse tempo.")
    r.append("<i>Tendências estatísticas observadas no histórico do TJSP; não constituem garantia de resultado.</i>")
    return r

def page(t,num,title,sub,inner,pg,total=19):
    return f'''<div class="page"><div class="topbar"></div>
    <div class="phead"><span>Relatório de Inteligência Processual · TJSP</span><span>{esc(ALVO)}</span></div>
    <div class="ptitle"><div class="pnum">{num}</div><div><h2>{title}</h2><div class="psub">{sub}</div></div></div>
    <div class="body">{inner}</div>
    <div class="foot">{t["brand"]} · fonte: e-SAJ/TJSP · pág. __PGN__/__TOT__</div></div>'''

def card(title,inner,sub=""):
    s=f'<span class="csub">{sub}</span>' if sub else ""
    return f'<div class="card"><div class="chd"><h3>{title}</h3>{s}</div>{inner}</div>'

def build_html(t,m):
    kdefs=[("Processos",str(m['n']),""),("Com sentença",str(m['comSent']),f"{pct(m['comSent'],m['n'])}%"),
           ("Tempo mediano",f"{m['t']['med']}m" if m['t']['med'] else "—","até sentença"),
           ("Recorribilidade",f"{m['rec']}%",""),("Exposição total",brlshort(m['exp']),""),
           ("Provisão provável",brlshort(m['prov']),""),("Com 2º grau",str(m['com2g']),""),("Juizado esp.",str(m['tr']),"")]
    accs=[t['acc'],t['acc2']]
    kpis=''.join(f'<div class="kpi"><div class="kbar" style="background:{accs[i%2]}"></div><div class="klab">{l}</div><div class="kval">{v}</div><div class="ksub">{s}</div></div>' for i,(l,v,s) in enumerate(kdefs))
    ach=''.join(f'<li><span class="ar">›</span><span>{a}</span></li>' for a in insights(m,ALVO))
    rec=m.get('recorte') or ''
    rows=[("Alvo da pesquisa",ALVO)]
    if rec: rows.append(("Recorte",rec))
    rows+=[("Processos analisados",str(m['n'])),("Período coberto",m['periodo']),
          ("Com sentença",f"{m['comSent']} ({pct(m['comSent'],m['n'])}%)"),("Exposição total",brl(m['exp'])),("Gerado em",datetime.date.today().strftime("%d/%m/%Y"))]
    fich=''.join(f'<div class="frow"><span class="fk">{k}</span><span class="fv">{esc(v)}</span></div>' for k,v in rows)
    csub="Tribunal de Justiça de São Paulo — e-SAJ" + (f"<br>Recorte: {esc(rec)}" if rec else "")

    p_capa=f'''<div class="page"><div class="topbar"></div>
      <div class="cover-h"><img class="cover-logo" src="{t['logo']}"/><h1>Relatório de Inteligência<br>Processual</h1><div class="csubt">{csub}</div></div>
      <div class="cover-body"><div class="ficha"><h3>Ficha técnica</h3>{fich}</div></div>
      <div class="conf"><b>Confidencial.</b> Documento gerado automaticamente a partir de dados públicos do e-SAJ/TJSP por {t['brand']}. As métricas são estimativas computacionais; ver Metodologia.</div></div>'''
    half=lambda a,b:f'<div class="grid2">{a}{b}</div>'
    idx_items=[("1","Sumário Executivo","2 leituras (gestor / advogado) e principais achados"),("2","Volume & Tendências","evolução temporal e sazonalidade"),
        ("3","Prazos, Benchmarking & Marcos","duração, varas/magistrados, câmaras/relatores e marcos processuais"),("4","Resultados & Êxito","sentenças, êxito por magistrado, comarca e território"),
        ("5","Financeiro, Honorários & Encargos","valores, honorários, multas e juros"),("6","Composição da Carteira","classe, área, comarca e assuntos"),
        ("7","Partes & Advogados","1º e 2º grau, partes sem advogado"),("8","Vale a pena litigar?","quadro de decisão e recomendações"),("9","Metodologia","fontes, cálculos e regras")]
    idx='<ol class="idx">'+''.join(f'<li><span class="inum">{n}</span><div><div class="it">{tt}</div><div class="id">{d}</div></div></li>' for n,tt,d in idx_items)+'</ol>'
    p_idx=page(t,"","Índice","Estrutura do relatório",idx,2)
    p_sum=page(t,"1","Sumário Executivo","Visão geral da carteira",
        f'<div class="kgrid">{kpis}</div>'
        +half(card("Leitura para o gestor (síndico / administradora)",f'<div class="leitura"><p>{sumario_gestor(m)}</p></div>'),
              card("Leitura para o advogado",f'<div class="leitura"><p>{sumario_advogado(m)}</p></div>'))
        +f'<div class="findings"><h3>Principais achados</h3><ul>{ach}</ul></div>',3)
    p_vol=page(t,"2","Volume & Tendências","Evolução temporal do ajuizamento",
        half(card("Novos processos por ano",svg_line(m['volAno'],t['acc'],t,w=330,h=190),"série anual"),
             card("Crescimento ano a ano (YoY)",combo_svg(m['yoy'],t,t['acc'],t['acc2'],linefmt=lambda v:f"{v:.0f}%"),"volume + variação %"))
        +card("Sazonalidade (mês × ano)",heatmap(m['heat'],t),"quando os processos são ajuizados")
        +card("Volume acumulado",combo_svg(m['cumul'],t,t['acc2'],t['acc'],w=700,h=180),"estoque de processos ao longo dos anos"),4)
    kp5=''.join(f'<div class="kpi"><div class="kbar" style="background:{accs[i%2]}"></div><div class="klab">{l}</div><div class="kval">{v}</div><div class="ksub">{s}</div></div>' for i,(l,v,s) in enumerate([("Tempo médio",f"{m['t']['mean']}m",""),("Tempo típico",f"{m['t']['med']}m","metade sai antes"),("25% mais rápidos",f"{m['t']['p25']}m","saem em até"),("75% dos casos",f"{m['t']['p75']}m","saem em até"),("90% dos casos",f"{m['t']['p90']}m","saem em até")]))
    mm=lambda v:f"{v}m"
    SUB1="tempo médio da propositura da ação até a sentença (em meses)"
    SUB2="tempo médio da propositura do recurso e seu julgamento (em meses)"
    p_przA=page(t,"3","Prazos — Duração e fases","Tempos, dispersão e fases processuais (1º grau)",
        f'<div class="kgrid five">{kp5}</div>'
        +card("Dispersão do tempo por assunto",spread_html(m['spread'],t),"meses (caixa=p25–p75, traço=mediana, linha=mín–p90)")
        +card("Valor × tempo",scatter_svg(m['scatter'],t,w=700,h=170),"correlação valor da causa × meses até sentença")
        +card("Tempo médio de duração de cada fase processual",svg_barv(m['inst'],t['acc'],t,w=700,h=160,valfmt=mm),"meses por etapa"),5)
    p_przB=page(t,"3","Prazos — Benchmarking (1º grau)","Varas e magistrados mais rápidos e mais lentos",
        half(card("Varas mais RÁPIDAS",barh_time(m['varaFast'],t['acc'],t),SUB1),
             card("Varas mais LENTAS",barh_time(m['varaSlow'],t['acc2'],t),SUB1))
        +half(card("Magistrados mais RÁPIDOS",barh_time(m['magFast'],t['acc'],t),SUB1),
              card("Magistrados mais LENTOS",barh_time(m['magSlow'],t['acc2'],t),SUB1)),6)
    p_przC=page(t,"3","Prazos — Benchmarking (2º grau)","Câmaras e relatores mais rápidos e mais lentos",
        half(card("Câmaras mais RÁPIDAS",barh_time(m['camFast'],t['acc'],t),SUB2),
             card("Câmaras mais LENTAS",barh_time(m['camSlow'],t['acc2'],t),SUB2))
        +half(card("Relatores mais RÁPIDOS",barh_time(m['relFast'],t['acc'],t),SUB2),
              card("Relatores mais LENTOS",barh_time(m['relSlow'],t['acc2'],t),SUB2)),7)
    p_przD=page(t,"3","Prazos — Tempo médio por ano & faixas","Propositura→sentença e recurso→julgamento",
        card("Evolução do tempo médio entre a propositura da ação e sua sentença, por ano",svg_barv([(str(a),v) for a,v in m['medAno']],t['acc'],t,w=700,h=190,valfmt=lambda v:f"{round(v)}"),"meses · por ano de distribuição")
        +card("Evolução do tempo médio entre a propositura do recurso e seu julgamento, por ano",svg_barv([(str(a),v) for a,v in m['medAno2']],t['acc2'],t,w=700,h=190,valfmt=lambda v:f"{round(v)}"),"meses · por ano de julgamento")
        +half(card("Tempo da ação até a sentença (faixas)",svg_barv(m['histPrazo'],t['acc'],t,w=330,h=175),"nº de processos por faixa"),
              card("Tempo do recurso até o acórdão (faixas)",svg_barv(m['histAcordao'],t['acc2'],t,w=330,h=175),"nº de processos por faixa")),8)
    p_marcos=page(t,"3","Marcos processuais","Tempo da distribuição até cada marco",
        card("Tempo até cada marco (mediana, média e nº de casos)",table_marcos(m['marcos'],t),"marco zero = 1ª movimentação do processo")
        +card("Linha do tempo dos marcos",timeline_marcos(m['marcos'],t),"ordenada pelo tempo mediano")
        +'<div class="meth"><p class="note">Marcos extraídos das movimentações datadas. O <b>nº de casos</b> indica em quantos processos o marco foi identificado — quanto menor, menos representativo.</p></div>',9)
    p_resA=page(t,"4","Resultados & Êxito","Mérito das sentenças",
        half(card("Resultados das sentenças",donut(m['resultados'],t),"distribuição geral"),
             card("Funil de fase processual",funnel_html(m['funil'],t),"da distribuição ao recurso"))
        +card("Êxito por ano",stacked([(str(a),d) for a,d in m['exitoAno']],t),"% de cada resultado")
        +card("Êxito por assunto",stacked(m['exitoAssunto'],t),"top por volume"),9)
    p_resB=page(t,"4","Êxito por magistrado, comarca e assunto","Onde e com quem se ganha (1º grau)",
        card("Êxito por magistrado",stacked(m['exitoMag'],t),"top por volume")
        +half(card("Êxito por comarca",stacked(m['exitoComarca'],t),"top por volume"),
              card("Assuntos com maior êxito (1º grau)",barh(m['assuntoExito1'],t['acc'],t,valfmt=lambda v:f"{v}%"),"% de ganho total/parcial")),10)
    p_exit=page(t,"4","Êxito territorial & Recorribilidade","Comarcas e assuntos (1º grau)",
        half(card("Comarcas com MAIOR % de êxito",barh(m['comExitoTop'],t['acc'],t,valfmt=lambda v:f"{v}%"),"ganho total/parcial · mín. 6 sentenças"),
             card("Comarcas com MENOR % de êxito",barh(m['comExitoBottom'],t['acc2'],t,valfmt=lambda v:f"{v}%"),"ganho total/parcial · mín. 6 sentenças"))
        +half(card("Assuntos com MAIOR recorribilidade",barh(m['recAssunto'],t['acc'],t,valfmt=lambda v:f"{v}%"),"% que sobe ao 2º grau"),
              card("Assuntos com MENOR recorribilidade",barh(m['recAssuntoLow'],t['acc2'],t,valfmt=lambda v:f"{v}%"),"% que sobe ao 2º grau")),11)
    kp3=(f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Valor total</div><div class="kval">{brlshort(m["exp"])}</div><div class="ksub">{m["comValor"]} c/ valor</div></div>'
         f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Provisão provável</div><div class="kval">{brlshort(m["prov"])}</div></div>'
         f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Concentração top-10</div><div class="kval">{m["pareto"][1]}%</div></div>')
    p_fin=page(t,"5","Financeiro & Exposição","Valores e concentração de risco",
        f'<div class="kgrid three">{kp3}</div>'
        +card("Curva ABC (Pareto)",svg_pareto(m['pareto'],t),"maiores processos e % acumulado")
        +half(card("Faixas de valor da causa",svg_barv(m['faixas'],t['acc'],t,w=330,h=175),"por porte"),
              card("Valor médio por resultado",barh(m['valMedRes'],t['acc2'],t,valfmt=brlshort),"ticket por desfecho"))
        +card("Valor por ano",combo_svg(m['valAno'],t,t['acc'],t['acc2'],w=700,h=170,barfmt=brlshort,linefmt=brlshort),"total e médio"),12)
    enc=[("Multa (art. 1.336 §1º)",m['multaRate']),("Juros de mora",m['jurosRate']),("Correção monetária",m['correcaoRate'])]
    khon=(f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Honorário sucumbência</div><div class="kval">{m["honPctMed"]}%</div><div class="ksub">mediana</div></div>'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Honorário em R$</div><div class="kval">{brlshort(m["honValMed"])}</div><div class="ksub">mediana por ação</div></div>'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Multa típica</div><div class="kval">{m["multaPctMed"]}%</div></div>'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Juros de mora</div><div class="kval">{m["jurosPctMed"]}%</div></div>')
    p_hon=page(t,"5","Honorários, multas e encargos","Extraídos das sentenças (1º grau)",
        f'<div class="kgrid">{khon}</div>'
        +half(card("Distribuição do % de honorários",svg_barv(m['honPctDist'],t['acc'],t,w=330,h=185),f"n={m['honN']} sentenças com % identificado"),
              card("Encargos citados nas sentenças",barh(enc,t['acc2'],t,valfmt=lambda v:f"{v}%"),"% das sentenças que mencionam"))
        +'<div class="meth"><p class="note">Honorários e encargos lidos do <b>inteiro teor</b> por padrões de texto (sem IA). O honorário em R$ usa o valor fixado quando há; senão, o <b>% sobre o valor da causa</b>.</p></div>',14)
    p_comp=page(t,"6","Composição da Carteira","Natureza dos processos",
        card("Assuntos (treemap)",treemap_svg(m['assunto'],t),"proporção por volume")
        +half(card("Por classe processual",barh(m['classe'],t['acc'],t),"top classes"),
              card("Por área do direito",barh(m['area'],t['acc2'],t),"distribuição"))
        +card("Por comarca / foro",barh(m['comarca'],t['acc'],t),"dispersão territorial"),13)
    bignum=lambda val,txt: f'<div class="bignum" style="color:{t["acc"]}">{val}</div><div class="bigsub">{txt}</div>'
    p_part=page(t,"7","Partes & Advogados (1º grau)","Litigantes, advogados e oportunidades",
        half(card("Partes que mais PROPÕEM ações",barh(m['partesAtivo'],t['acc'],t),"polo ativo"),
             card("Partes que mais são REQUERIDAS",barh(m['partesPassivo'],t['acc2'],t),"polo passivo"))
        +half(card("Advogados que mais PROPÕEM ações",barh(m['advs'],t['acc'],t),"polo ativo"),
              card("Advogados que mais atuam pelos REQUERIDOS",barh(m['advDefende'],t['acc2'],t),"polo passivo"))
        +half(card("Processos com parte sem advogado",bignum(m['semAdv'],"processos com ao menos 1 parte sem advogado")),
              card("Partes sem advogado",bignum(m['semAdvPartes'],"total de partes sem advogado")))
        ,14)
    note1='<div class="meth" style="margin-top:6px"><p class="note">São partes que litigam <b>sem advogado constituído</b> — situação relevante para o acesso à justiça; quanto mais processos, maior a recorrência.</p></div>'
    p_part1b=page(t,"7","Partes sem advogado (1º grau)","Quem litiga sem representação",
        card("Partes SEM advogado presentes em mais processos",barh(m['semAdvNomes1'],t['acc'],t),"nº de processos (1º grau)")+note1,15)
    p_part2=page(t,"7","Recursos — Partes & Advogados (2º grau)","Quem recorre e quem é recorrido",
        half(card("Partes que mais RECORREM",barh(m['parteRecorrente'],t['acc'],t),"apelante / agravante"),
             card("Partes que mais são RECORRIDAS",barh(m['parteRecorrida'],t['acc2'],t),"apelado / agravado"))
        +half(card("Advogados que mais PROPÕEM recursos",barh(m['advRecorre'],t['acc'],t),"advogam p/ o recorrente"),
              card("Advogados que mais atuam pelos RECORRIDOS",barh(m['advRecorrido'],t['acc2'],t),"advogam p/ o recorrido"))
        +half(card("Processos com parte sem advogado (2º grau)",bignum(m['semAdv2Proc'],"recursos com ao menos 1 parte sem advogado")),
              card("Partes sem advogado (2º grau)",bignum(m['semAdv2Partes'],"total de partes sem advogado nos recursos")))
        ,16)
    note2='<div class="meth" style="margin-top:6px"><p class="note">Partes <b>sem advogado constituído no recurso</b> — figuram nos autos de 2º grau sem representação.</p></div>'
    p_part2b=page(t,"7","Partes sem advogado (2º grau)","Sem representação no recurso",
        card("Partes SEM advogado presentes em mais processos (2º grau)",barh(m['semAdvNomes2'],t['acc'],t),"nº de recursos")+note2,17)
    vprows=''.join(f'<tr><td class="tl">{esc(cl)}</td><td>{ex}%</td><td>{brlshort(tk)}</td><td>{tp}m</td></tr>' for cl,ex,tk,tp in m['valePena'])
    vptab=f'<table class="vptab"><thead><tr><th class="tl">Tipo de ação</th><th>% êxito</th><th>Ticket mediano</th><th>Tempo mediano</th></tr></thead><tbody>{vprows}</tbody></table>'
    rd=m['reincDev']; ra=m['reincAdv']
    conc=(f'<div class="kgrid three">'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Devedores reincidentes</div><div class="kval">{rd["reincidentes"]}</div><div class="ksub">≥2 ações ({rd["pctProc"]}% dos processos)</div></div>'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc2"]}"></div><div class="klab">Advogados especialistas</div><div class="kval">{ra["esp5"]}</div><div class="ksub">≥5 ações no polo ativo</div></div>'
          f'<div class="kpi"><div class="kbar" style="background:{t["acc"]}"></div><div class="klab">Concentração (top 10 advs)</div><div class="kval">{ra["top10share"]}%</div><div class="ksub">das ações</div></div></div>')
    recs=''.join(f'<li><span class="ar">›</span><span>{x}</span></li>' for x in recomendacoes(m))
    p_decisao=page(t,"8","Vale a pena litigar?","Quadro de decisão e recomendações",
        card("Atratividade por tipo de ação",vptab,"% êxito × ticket × tempo (1º grau)")
        +conc
        +f'<div class="findings"><h3>Recomendações</h3><ul class="recs">{recs}</ul></div>',20)
    p_met1=page(t,"9","Metodologia","Fontes de dados e coleta",
        '<div class="meth"><h4>Fontes</h4><p>Todos os dados são coletados diretamente dos sistemas públicos do e-SAJ/TJSP, via requisições HTTP (sem login e sem CAPTCHA):</p>'
        '<p><b>CPOPG</b> — capa do 1º grau (classe, assunto, foro, vara, juiz, valor da causa, partes e movimentações). <b>CJPG</b> — banco de sentenças de 1º grau (texto da decisão, magistrado, data). <b>CPOSG</b> — 2º grau (relator, órgão julgador, julgamento do recurso). <b>CPOSGCR</b> — colégio / turmas recursais.</p>'
        '<p>A descoberta parte do modo de busca escolhido (nome da parte, CPF/CNPJ, advogado, OAB, número ou busca textual no CJPG). Cada processo é então enriquecido com os demais sistemas. O valor textual original é preservado; um valor numérico (valor_acao_num) é derivado para os cálculos.</p>'
        '<h4>Datas e prazos</h4><p>Datas são lidas em dd/mm/aaaa. O tempo até a sentença é a diferença, em dias, entre a distribuição (CPOPG) e a disponibilização da sentença (CJPG); o tempo até o acórdão usa a data de julgamento do recurso (CPOSG). A conversão para meses usa o fator 30,4375 dias/mês.</p>'
        '<p>Percentis (P25, mediana/P50, P75, P90) são calculados por interpolação linear sobre os valores ordenados. A mediana é destacada por ser mais robusta a outliers que a média — quando a média supera a mediana em mais de 25%, há casos longos puxando o número para cima.</p></div>',18)
    p_met2=page(t,"9","Metodologia (continuação)","Classificações e fórmulas",
        '<div class="meth"><h4>Classificação de sentença</h4><p>O texto da decisão (CJPG) é normalizado (minúsculas, sem acentos) e classificado por expressões regulares em procedente, parcial, improcedente, homologação, extinto, prejudicado, deferido, indeferido, denegado, desistência e embargos rejeitados — agrupados em Procedente, Parcial, Improcedente, Acordo/Homologação, Extinto e Outros.</p>'
        '<p class="note"><b>Atenção ao polo:</b> "procedente" significa que o pedido do autor foi acolhido — favorável ao autor e desfavorável ao réu. A leitura de "êxito" deve considerar o polo do alvo pesquisado (autor/réu).</p>'
        '<h4>Classificação de recurso (2º grau)</h4><p>A partir das movimentações do CPOSG identifica-se o julgamento e classifica-se em provido, improvido (mantida) ou parcial. A recorribilidade é o percentual de processos com sentença que possuem recurso em 2º grau.</p>'
        '<h4>Financeiro</h4><p>Exposição total = soma do valor das causas com valor informado. Provisão provável = valor da causa × 100% se procedente, × 50% se parcial e 0% nos demais casos. Curva ABC (Pareto) = processos ordenados por valor decrescente, com a linha de % acumulado evidenciando a concentração de risco.</p>'
        '<h4>Partes e advogados</h4><p>Partes e advogados da capa são normalizados por instância. Partes recorrentes = contagem de nomes nos processos (excluído o alvo). Parte sem advogado = bloco de parte sem o rótulo "Advogado(a):" — possível oportunidade de captação.</p>'
        '<h4>Limitações</h4><p>As classificações por regex são best-effort; campos ausentes aparecem como N/I. Processos em segredo de justiça podem não expor a capa pública. O e-SAJ pode aplicar limitação de taxa em rajadas. O valor da causa nem sempre reflete o proveito econômico real. <b>As métricas são tendências estatísticas e não constituem garantia de resultado.</b></p></div>',19)
    p_met3=page(t,"9","Metodologia — Honorários, marcos e recomendações","Como cada novo indicador é calculado",
        '<div class="meth"><h4>Honorários e encargos</h4><p>Lidos do texto da sentença (inteiro teor) por expressões: "honorários … N%" e "honorários … R$ X". O <b>honorário em R$</b> usa o valor fixado quando expresso; quando só há percentual, estima-se como <b>% × valor da causa</b>. Multa, juros de mora e correção são detectados por menção no texto; "art. 1.336 §1º" indica a multa moratória condominial (tipicamente 2%).</p>'
        '<h4>Marcos processuais</h4><p>Extraídos das movimentações <b>datadas</b> do processo. O marco zero é a <b>primeira movimentação</b>. Para cada marco (citação, liminar/tutela, penhora, bloqueio, leilão, levantamento) considera-se a <b>primeira ocorrência</b>, e o tempo é a diferença até ela. O <b>nº de casos</b> mostra em quantos processos o marco foi identificado.</p>'
        '<h4>Reincidência e concentração</h4><p>Devedor reincidente = mesma parte no polo passivo em <b>2 ou mais</b> processos. Concentração = participação dos 10 maiores advogados do polo ativo no total de ações.</p>'
        '<h4>Vale a pena litigar? — regras das recomendações</h4>'
        '<p>O quadro combina, por tipo de ação: <b>% de êxito</b> (procedente + parcial + acordo), <b>ticket mediano</b> (valor da causa) e <b>tempo mediano</b> até a sentença. As recomendações seguem regras fixas: êxito ≥ 65% → "via consistente"; 45–64% → "selecionar casos"; abaixo de 45% → "avaliar caso a caso". Acordos abaixo de 15% → "instrução vale mais que composição". Tempo mediano ≥ 12 meses → "pedir tutela/efetividade". Citação acima de 3 meses → "endereço atualizado reduz o prazo". São <b>tendências estatísticas, não garantia de resultado</b>.</p></div>',23)
    pages=(p_capa+p_idx+p_sum+p_vol+p_przA+p_przB+p_przC+p_przD+p_marcos+p_resA+p_resB+p_exit
           +p_fin+p_hon+p_comp+p_part+p_part1b+p_part2+p_part2b+p_decisao+p_met1+p_met2+p_met3)
    tot=pages.count('__PGN__')+1; cnt=[1]
    def _pn(_): cnt[0]+=1; return str(cnt[0])
    pages=re.sub('__PGN__',_pn,pages).replace('__TOT__',str(tot))
    return CSS(t)+f'<body>{pages}</body></html>'

def CSS(t):
    return f'''<!doctype html><html><head><meta charset="utf-8"><style>
@page{{size:A4;margin:0;}}
*{{margin:0;padding:0;box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:'Segoe UI',Arial,sans-serif;}}
.page{{width:210mm;height:297mm;background:{t['pageBg']};position:relative;overflow:hidden;page-break-after:always;}}
.topbar{{position:absolute;top:0;left:0;right:0;height:5px;background:{t['topbar']};z-index:5;}}
.cover-h{{background:{t['coverGrad']};padding:64px 56px 50px;}}
.cover-logo{{height:{t['logoh']}px;margin-bottom:32px;}}
.cover-h h1{{font-size:42px;font-weight:800;line-height:1.08;color:{t['coverInk']};}}
.csubt{{font-size:16px;margin-top:13px;color:{t['coverSub']};}}
.cover-body{{padding:42px 56px;}}
.ficha{{background:{t['cardBg']};border:1px solid {t['cardBorder']};border-radius:18px;padding:30px;max-width:480px;}}
.ficha h3{{font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;color:{t['acc']};margin-bottom:16px;}}
.frow{{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid {t['cardBorder']};}}
.frow:last-child{{border:0;}} .fk{{font-size:12px;color:{t['muted']};}} .fv{{font-size:14px;font-weight:700;color:{t['ink']};}}
.conf{{position:absolute;bottom:0;left:0;right:0;background:{t['footBg']};color:{t['footText']};font-size:10px;line-height:1.5;padding:18px 56px;border-top:2px solid {t['acc']};}}
.conf b{{color:{t['footInk']};}}
.phead{{display:flex;justify-content:space-between;font-size:9px;letter-spacing:1.5px;text-transform:uppercase;color:{t['muted']};font-weight:700;padding:26px 40px 0;}}
.ptitle{{display:flex;align-items:center;gap:12px;padding:12px 40px 0;}}
.pnum{{width:36px;height:36px;border-radius:10px;background:{t['acc']};color:{t['numInk']};display:flex;align-items:center;justify-content:center;font-weight:900;font-size:15px;}}
.ptitle h2{{font-size:18px;font-weight:900;text-transform:uppercase;letter-spacing:.5px;color:{t['ink']};}}
.ptitle .psub{{font-size:11px;color:{t['muted']};margin-top:2px;}}
.body{{padding:18px 40px;}}
.grid2{{display:grid;grid-template-columns:1fr 1fr;gap:14px;}}
.kgrid{{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px;}}
.kgrid.five{{grid-template-columns:repeat(5,1fr);}} .kgrid.three{{grid-template-columns:repeat(3,1fr);}}
.kpi{{background:{t['cardBg']};border:1px solid {t['cardBorder']};border-radius:11px;padding:11px 11px 11px 14px;position:relative;overflow:hidden;}}
.kbar{{position:absolute;left:0;top:0;bottom:0;width:4px;}}
.klab{{font-size:9px;font-weight:800;letter-spacing:.8px;text-transform:uppercase;color:{t['muted']};}}
.kval{{font-size:21px;font-weight:900;color:{t['ink']};margin-top:2px;}} .ksub{{font-size:9px;color:{t['muted']};}}
.findings{{background:{t['cardBg']};border:1px solid {t['cardBorder']};border-radius:14px;padding:20px;}}
.findings h3{{font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:{t['acc']};margin-bottom:13px;}}
.findings li{{list-style:none;display:flex;gap:9px;font-size:12.5px;color:{t['body']};line-height:1.45;margin-bottom:10px;}}
.findings b{{color:{t['ink']};}} .ar{{color:{t['acc']};font-weight:900;}}
.card{{background:{t['cardBg']};border:1px solid {t['cardBorder']};border-radius:12px;padding:14px;margin-bottom:13px;}}
.chd{{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;}}
.card h3{{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;color:{t['ink']};}}
.csub{{font-size:9px;color:{t['muted']};}}
.barrow{{display:flex;align-items:center;gap:8px;margin-bottom:7px;}}
.barlbl{{width:150px;font-size:10px;color:{t['body']};text-align:right;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}}
.bartrack{{flex:1;border-radius:5px;height:15px;}} .barfill{{height:15px;border-radius:5px;}}
.barval{{width:46px;font-size:10px;font-weight:700;color:{t['ink']};text-align:right;}}
.barval2{{width:96px;font-size:10px;font-weight:700;color:{t['ink']};text-align:right;}} .bn{{color:{t['muted']};font-weight:400;font-size:8.5px;}}
.strow{{display:flex;align-items:center;gap:8px;margin-bottom:6px;}}
.stbar{{flex:1;height:15px;border-radius:4px;overflow:hidden;display:flex;}} .stbar span{{height:15px;}}
.lgrow,.lg{{display:flex;}} .lgrow{{flex-wrap:wrap;gap:12px;margin-bottom:10px;}}
.lgi{{font-size:9.5px;color:{t['body']};display:flex;align-items:center;gap:5px;}}
.dot{{width:10px;height:10px;border-radius:3px;display:inline-block;}}
.chartrow{{display:flex;gap:22px;align-items:center;}}
.donut{{width:180px;height:180px;border-radius:50%;position:relative;flex-shrink:0;}}
.dhole{{position:absolute;inset:30px;border-radius:50%;}}
.lg{{font-size:11.5px;color:{t['body']};margin-bottom:8px;align-items:center;gap:8px;}} .lg b{{color:{t['ink']};}}
.heat{{display:inline-block;}} .hrow{{display:flex;gap:2px;margin-bottom:2px;}}
.hcell{{width:42px;height:18px;border-radius:3px;font-size:8px;display:flex;align-items:center;justify-content:center;}}
.hhdr{{color:{t['muted']};background:transparent!important;font-weight:700;}} .hyr{{width:34px;font-size:9px;color:{t['muted']};display:flex;align-items:center;font-weight:700;}}
.foot{{position:absolute;bottom:0;left:0;right:0;text-align:center;font-size:8px;color:{t['muted']};padding:8px;}}
.empty{{font-size:11px;color:{t['muted']};padding:20px;text-align:center;}}
.bignum{{font-size:46px;font-weight:900;text-align:center;padding-top:18px;}} .bigsub{{font-size:11px;color:{t['muted']};text-align:center;padding-bottom:18px;}}
.meth h4{{font-size:13px;color:{t['acc']};margin:12px 0 4px;}} .meth p{{font-size:11.5px;color:{t['body']};line-height:1.5;margin-bottom:6px;}}
.meth .note{{background:{t['cardBg']};border:1px solid {t['cardBorder']};border-radius:8px;padding:10px;}}
.idx li{{list-style:none;display:flex;gap:14px;align-items:center;padding:9px 0;border-bottom:1px solid {t['cardBorder']};}}
.idx .inum{{width:30px;height:30px;border-radius:8px;background:{t['cardBg']};border:1px solid {t['cardBorder']};color:{t['acc']};display:flex;align-items:center;justify-content:center;font-weight:900;font-size:13px;flex-shrink:0;}}
.idx .it{{font-size:13px;font-weight:700;color:{t['ink']};}} .idx .id{{font-size:10px;color:{t['muted']};}}
.funnel{{padding:12px 0;display:flex;flex-direction:column;align-items:center;gap:8px;}}
.fnbar{{height:32px;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;}}
.spread{{padding-top:4px;}} .sprow{{display:flex;align-items:center;gap:8px;margin-bottom:8px;}}
.splbl{{width:140px;font-size:10px;color:{t['body']};text-align:right;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}}
.sptrack{{flex:1;height:16px;border-radius:4px;position:relative;}}
.spwh{{position:absolute;top:50%;height:2px;transform:translateY(-50%);}}
.spbox{{position:absolute;top:1px;height:14px;border:1.5px solid;border-radius:3px;}}
.spmed{{position:absolute;top:0;height:16px;width:2px;}} .spval{{width:64px;font-size:9px;color:{t['muted']};}}
.minilg{{display:flex;gap:12px;font-size:9px;color:{t['body']};margin-bottom:4px;}} .minilg i{{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:3px;}} .minilg span{{display:flex;align-items:center;}}
.mtab{{width:100%;border-collapse:collapse;font-size:12px;}}
.mtab th{{text-align:center;font-size:9px;font-weight:800;letter-spacing:.6px;text-transform:uppercase;color:{t['muted']};padding:8px 6px;border-bottom:1px solid {t['cardBorder']};}}
.mtab td{{text-align:center;padding:9px 6px;border-bottom:1px solid {t['cardBorder']};color:{t['ink']};font-weight:700;}}
.mtab td.tl,.mtab th.tl{{text-align:left;color:{t['body']};font-weight:600;}}
.mtab tbody tr:last-child td{{border-bottom:0;}}
.leitura h4{{font-size:11px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:{t['acc']};margin-bottom:8px;}}
.leitura p{{font-size:12.5px;line-height:1.55;color:{t['body']};}} .leitura b{{color:{t['ink']};}}
.vptab{{width:100%;border-collapse:collapse;font-size:12px;}}
.vptab th{{text-align:center;font-size:9px;font-weight:800;text-transform:uppercase;color:{t['muted']};padding:7px 5px;border-bottom:1px solid {t['cardBorder']};}}
.vptab td{{text-align:center;padding:8px 5px;border-bottom:1px solid {t['cardBorder']};color:{t['ink']};font-weight:700;}}
.vptab td.tl,.vptab th.tl{{text-align:left;color:{t['body']};font-weight:600;}}
.recs li{{list-style:none;display:flex;gap:9px;font-size:12.5px;color:{t['body']};line-height:1.5;margin-bottom:9px;}} .recs b{{color:{t['ink']};}}
</style></head>'''

ALVO=""
def generate(excel_path, theme_id, alvo, out_html, logo_mr=None, logo_ely=None, comarca=None, vara=None, magistrado=None):
    """CLI/app: lê um Excel processos_arrumados, gera o HTML temático em out_html.
    Recorte opcional por comarca/vara/magistrado antes de calcular as métricas."""
    th=make_themes(logo_mr,logo_ely)[theme_id]
    df=load_excel(excel_path)
    df=apply_filtro(df, comarca, vara, magistrado)
    if len(df)==0:
        raise ValueError('Nenhum processo no recorte selecionado (comarca/vara/magistrado).')
    globals()['ALVO']=alvo or "Pesquisa TJSP"
    m=metrics(df); m['recorte']=recorte_label(comarca, vara, magistrado)
    with open(out_html,'w',encoding='utf-8') as f: f.write(build_html(th,m))
    return out_html

if __name__=="__main__":
    import argparse
    ap=argparse.ArgumentParser()
    ap.add_argument('--excel'); ap.add_argument('--theme',default='neutro')
    ap.add_argument('--alvo',default='Pesquisa TJSP'); ap.add_argument('--out-html',dest='out_html')
    ap.add_argument('--logo-mr',dest='logo_mr'); ap.add_argument('--logo-ely',dest='logo_ely')
    ap.add_argument('--comarca',default=None); ap.add_argument('--vara',default=None); ap.add_argument('--magistrado',default=None)
    args,_=ap.parse_known_args()
    if args.excel:   # modo app: 1 relatório
        print("OK",generate(args.excel,args.theme,args.alvo,args.out_html,args.logo_mr,args.logo_ely,args.comarca,args.vara,args.magistrado))
    else:
        ap.error('--excel é obrigatório')
