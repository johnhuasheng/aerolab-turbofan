"""Open built web parts, count detail features, and save an isometric close-up PNG of each.
Usage: python inspect_parts.py 1,5,14 [outdir]"""
import glob, math, os, sys
from collections import Counter
import build_sw_native as B
from build_sw_native import W

HERE = os.path.dirname(os.path.abspath(__file__))
PART_DIR = os.path.join(HERE, "SW_Native", "WebParts")
ids = [int(x) for x in sys.argv[1].split(",")]
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "SW_Native", "Closeups")
os.makedirs(out, exist_ok=True)
sw = B.connect()
for i in ids:
    path = glob.glob(os.path.join(PART_DIR, f"P{i:03d}_*.SLDPRT"))[0]
    r = sw.OpenDoc6(path, 1, 1, "", 0, 0)
    doc = W(r[0] if isinstance(r, tuple) else r, "IModelDoc2")
    c = Counter()
    f = W(doc.FirstFeature(), "IFeature")
    while f is not None:
        c[f.GetTypeName2()] += 1
        nf = f.GetNextFeature()
        f = W(nf, "IFeature") if nf is not None else None
    arcs = 0
    keep = {k: v for k, v in c.items() if k in ("Fillet", "Chamfer", "Cut", "ICE", "Revolution", "Extrusion", "Blend", "BlendCut", "MoveCopyBody")}
    try:
        W(doc.Extension, "IModelDocExtension").ViewDisplayRealView = True
    except Exception:
        pass
    doc.ShowNamedView2("*Isometric", 7)
    W(doc.ActiveView, "IModelView").RotateAboutCenter(math.radians(-10), math.radians(15))
    doc.ViewZoomtofit2()
    png = os.path.join(out, os.path.basename(path).replace(".SLDPRT", ".png"))
    bmp = png[:-4] + ".bmp"
    if doc.SaveBMP(bmp, 1600, 1200):
        from PIL import Image
        Image.open(bmp).save(png); os.remove(bmp)
    else:
        doc.SaveAs3(png, 0, 1)
    print(i, keep)
    sw.CloseDoc(doc.GetTitle())
