"""Open the finished top assembly and save the hero view + a cutaway side view as PNG."""
import math, os, sys, time
import build_sw_native as B
from build_sw_native import W

HERE = os.path.dirname(os.path.abspath(__file__))
ASM = os.path.join(HERE, "SW_Native", "CFX1000_Web_Full_Assembly.SLDASM")
sw = B.connect()
try:
    sw.FrameState = 1  # maximised
except Exception:
    pass
t0 = time.time()
r = sw.OpenDoc6(ASM, 2, 1, "", 0, 0)
doc = W(r[0] if isinstance(r, tuple) else r, "IModelDoc2")
print("opened", round(time.time() - t0), "s")
B.hero_view(doc)
doc.GraphicsRedraw2()
doc.SaveAs3(os.path.join(HERE, "SW_Native", "CFX1000_Web_Full_Assembly_Hero.png"), 0, 1)
doc.ShowNamedView2("*Isometric", 7)
W(doc.ActiveView, "IModelView").RotateAboutCenter(math.radians(-20), math.radians(-60))
doc.ViewZoomtofit2()
doc.GraphicsRedraw2()
doc.SaveAs3(os.path.join(HERE, "SW_Native", "CFX1000_Web_Full_Assembly_Rear.png"), 0, 1)
print("saved")
