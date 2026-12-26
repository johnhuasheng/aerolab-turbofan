"""Write materials/AeroLab_CFX1000.sldmat: aero-engine materials (room-temperature typical values, SI units)."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "materials", "AeroLab_CFX1000.sldmat")

# name, class, E[Pa], nu, G[Pa], alpha[1/K], rho[kg/m3], k[W/mK], c[J/kgK], UTS[Pa], YS[Pa], appearance p2m, note
MATS = [
    ("GH4169 (Inconel 718) 时效", "镍基高温合金", 200e9, 0.29, 77.2e9, 13.0e-6, 8190, 11.4, 435, 1375e6, 1100e6, r"\metal\nickel\satin finish nickel.p2m", "压气机后面级盘/叶片、低压涡轮"),
    ("DD6 (CMSX-4) 镍基单晶 <001>", "镍基高温合金", 130e9, 0.38, 47.1e9, 12.5e-6, 8780, 10.0, 420, 1050e6, 950e6, r"\metal\nickel\burnished nickel.p2m", "高压涡轮单晶叶片，各向异性按 <001> 取值"),
    ("GH3536 (Hastelloy X) 固溶", "镍基高温合金", 205e9, 0.32, 77.6e9, 13.9e-6, 8220, 9.2, 486, 785e6, 360e6, r"\metal\nickel\matte nickel.p2m", "燃烧室火焰筒"),
    ("GH3625 (Inconel 625) 退火", "镍基高温合金", 205.8e9, 0.31, 78.6e9, 12.8e-6, 8440, 9.8, 410, 930e6, 517e6, r"\metal\nickel\sandblasted nickel.p2m", "尾喷管、掺混器"),
    ("TC4 (Ti-6Al-4V) 固溶时效", "钛合金", 113.8e9, 0.34, 44e9, 8.6e-6, 4430, 6.7, 526, 1100e6, 950e6, r"\metal\titanium\satin finish titanium.p2m", "风扇盘、机匣、前面级压气机"),
    ("T800/环氧 准各向同性层合板", "复合材料", 60e9, 0.30, 23e9, 3.0e-6, 1580, 5.0, 900, 800e6, 800e6, r"\plastic\composite\carbon fiber eproxy 2d.p2m", "风扇叶片、反推叶栅（等效各向同性）"),
    ("40CrNiMoA (AISI 4340) 调质", "结构钢", 205e9, 0.29, 80e9, 12.3e-6, 7850, 44.5, 475, 1080e6, 930e6, r"\metal\steel\machined steel.p2m", "传动轴、低压转子、机匣连接件"),
    ("Cr4Mo4V (M50) 轴承钢", "结构钢", 203e9, 0.28, 79.3e9, 11.5e-6, 7600, 36.0, 460, 2200e6, 1900e6, r"\metal\steel\polished steel.p2m", "主轴承、齿轮"),
    ("1Cr18Ni9Ti (AISI 321) 镀铬", "不锈钢", 193e9, 0.27, 77e9, 16.6e-6, 8000, 16.0, 500, 620e6, 240e6, r"\metal\chrome\chromium plate.p2m", "作动筒、管路、紧固件"),
    ("7075-T6 铝合金", "铝合金", 72e9, 0.33, 26.9e9, 23.6e-6, 2810, 130.0, 960, 572e6, 503e6, r"\painted\car\white.p2m", "短舱蒙皮（涂装）"),
    ("ZL114A 铸铝 (A357-T6)", "铝合金", 72e9, 0.33, 27e9, 21.5e-6, 2680, 150.0, 900, 310e6, 250e6, r"\metal\aluminum\cast aluminum.p2m", "附件机匣、FADEC 壳体"),
    ("铝蜂窝夹层声衬 (等效)", "复合材料", 5e9, 0.30, 1.9e9, 23.0e-6, 700, 10.0, 900, 50e6, 50e6, r"\metal\aluminum\matte aluminum.p2m", "风扇机匣声衬，等效实体密度"),
]

MATKEY = {  # web matKey -> material name
    "superalloy": "GH4169 (Inconel 718) 时效",
    "turbineWarm": "GH4169 (Inconel 718) 时效",
    "turbineHot": "DD6 (CMSX-4) 镍基单晶 <001>",
    "combustorLiner": "GH3536 (Hastelloy X) 固溶",
    "combustor": "GH3536 (Hastelloy X) 固溶",
    "exhaust": "GH3625 (Inconel 625) 退火",
    "titanium": "TC4 (Ti-6Al-4V) 固溶时效",
    "carbonBlade": "T800/环氧 准各向同性层合板",
    "cascade": "T800/环氧 准各向同性层合板",
    "steel": "40CrNiMoA (AISI 4340) 调质",
    "brassSteel": "Cr4Mo4V (M50) 轴承钢",
    "chrome": "1Cr18Ni9Ti (AISI 321) 镀铬",
    "nacelle": "7075-T6 铝合金",
    "spinner": "7075-T6 铝合金",
    "accessory": "ZL114A 铸铝 (A357-T6)",
    "acousticLiner": "铝蜂窝夹层声衬 (等效)",
}
PIPE_MAT = "1Cr18Ni9Ti (AISI 321) 镀铬"  # tubes in the 'pipe' group are stainless whatever their web look


def material_for(matKey, group):
    if group == "pipe" and matKey == "accessory":
        return PIPE_MAT
    return MATKEY.get(matKey, "40CrNiMoA (AISI 4340) 调质")


def appearance_for(name):
    for m in MATS:
        if m[0] == name:
            return m[11]
    return None


def write():
    from xml.sax.saxutils import escape as e
    out = ['<?xml version="1.0" encoding="utf-16"?>',
           '<mstns:materials xmlns:mstns="http://www.solidworks.com/sldmaterials" '
           'xmlns:msdata="urn:schemas-microsoft-com:xml-msdata" '
           'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
           'xmlns:sldcolorswatch="http://www.solidworks.com/sldcolorswatch" version="2008.03">',
           '  <curves id="curve0">', '    <point x="1.0" y="1.0"/>', '    <point x="2.0" y="1.0"/>',
           '    <point x="3.0" y="1.0"/>', '  </curves>']
    classes = []
    for m in MATS:
        if m[1] not in classes:
            classes.append(m[1])
    mid = 9000
    for c in classes:
        out.append(f'  <classification name="{e(c)}">')
        for m in MATS:
            if m[1] != c:
                continue
            name, _, E, nu, G, a, rho, k, cp, uts, ys, shader, note = m
            mid += 1
            out += [f'    <material name="{e(name)}" matid="{mid}" description="{e(note)}">',
                    '      <physicalproperties>',
                    f'        <EX displayname="弹性模量" value="{E:.6f}"/>',
                    f'        <NUXY displayname="泊松比" value="{nu:.6f}"/>',
                    f'        <GXY displayname="抗剪模量" value="{G:.6f}"/>',
                    f'        <ALPX displayname="热膨胀系数" value="{a:.9f}"/>',
                    f'        <DENS displayname="质量密度" value="{rho:.6f}"/>',
                    f'        <KX displayname="热导率" value="{k:.6f}"/>',
                    f'        <C displayname="比热" value="{cp:.6f}"/>',
                    f'        <SIGXT displayname="张力强度" value="{uts:.6f}"/>',
                    f'        <SIGYLD displayname="屈服强度" value="{ys:.6f}"/>',
                    '        <materialmodel name="线性弹性同向性" type="0"/>',
                    '      </physicalproperties>',
                    '      <shaders>',
                    f'        <pwshader2 path="{e(shader)}" name="{e(os.path.splitext(os.path.basename(shader))[0])}" isNewShader="1"/>',
                    '        <cgshader2 name="defaultplastic"/>',
                    '      </shaders>',
                    '      <xhatch name="ISO (钢)" angle="0.0" scale="1.0"/>',
                    '    </material>']
        out.append('  </classification>')
    out.append('</mstns:materials>')
    with open(OUT, "w", encoding="utf-16") as f:
        f.write("\n".join(out))
    return OUT


if __name__ == "__main__":
    print(write())

LIB_NAME = "AeroLab_CFX1000"  # installed copy lives in SolidWorks' custom-material folder
APPEARANCE_ROOT = r"C:\SW2025\SW\SOLIDWORKS\data\graphics\Materials"

