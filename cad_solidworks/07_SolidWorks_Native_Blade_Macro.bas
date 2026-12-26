Attribute VB_Name = "Build_CFX1000_Fan_Blade"
' ============================================================================
' AEROLAB CF-X1000 · Native SolidWorks Parametric Fan Blade Feature-Tree Macro
' Usage in SolidWorks: Tools -> Macro -> Run -> select this .bas file!
' Automatically creates Reference Planes, NACA Airfoil Spline Sketches & Loft Boss!
' ============================================================================
Option Explicit

Sub main()
    Dim swApp As Object
    Dim Part As Object
    Dim skMgr As Object
    Dim featMgr As Object
    Dim boolstatus As Boolean
    Set swApp = Application.SldWorks
    Set Part = swApp.NewDocument(swApp.GetUserPreferenceStringValue(8), 0, 0, 0)
    If Part Is Nothing Then
        MsgBox "Please set a default Part template in SolidWorks first, or open an empty Part document and re-run."
        Set Part = swApp.ActiveDoc
        If Part Is Nothing Then Exit Sub
    End If
    Set skMgr = Part.SketchManager
    Set featMgr = Part.FeatureManager

    Dim nSec As Integer: nSec = 6
    Dim j As Integer, i As Integer
    Dim rHub As Double: rHub = 0.30   ' meters (300 mm)
    Dim span As Double: span = 0.78   ' meters (780 mm)
    Dim pi As Double: pi = 3.14159265358979

    Part.ClearSelection2 True
    For j = 0 To nSec - 1
        Dim fr As Double: fr = j / (nSec - 1)
        Dim yRad As Double: yRad = rHub + span * fr
        Dim chord As Double: chord = 0.23 + 0.15 * (fr ^ 0.85)
        Dim twist As Double: twist = 1.02 - 0.70 * (fr ^ 0.9)
        Dim sweep As Double: sweep = 0.175 * (1.55 * fr * fr - 0.68 * fr * fr * fr - 0.14 * fr)

        ' Create offset reference plane parallel to Top Plane (Plane2)
        boolstatus = Part.Extension.SelectByID2("Top Plane", "PLANE", 0, 0, 0, False, 0, Nothing, 0)
        If Not boolstatus Then boolstatus = Part.Extension.SelectByID2("上视基准面", "PLANE", 0, 0, 0, False, 0, Nothing, 0)
        Dim myPlane As Object
        Set myPlane = featMgr.InsertRefPlane(8, yRad, 0, 0, 0, 0)

        skMgr.InsertSketch True
        Dim pts(0 To 50) As Double
        Dim idx As Integer: idx = 0
        For i = 0 To 8
            Dim xc As Double: xc = 0.5 * (1# - Cos(pi * i / 8#))
            Dim yt As Double: yt = 5# * 0.068 * (0.2969 * Sqr(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ^ 3 - 0.1036 * xc ^ 4)
            Dim yc As Double: yc = 0.055 * 4# * xc * (1# - xc)
            Dim u As Double: u = (xc - 0.46) * chord + sweep
            Dim v As Double: v = (yc + yt) * chord
            pts(idx) = u * Cos(twist) + v * Sin(twist)
            pts(idx + 1) = -u * Sin(twist) + v * Cos(twist)
            pts(idx + 2) = 0#
            idx = idx + 3
        Next i
        For i = 7 To 1 Step -1
            xc = 0.5 * (1# - Cos(pi * i / 8#))
            yt = 5# * 0.068 * (0.2969 * Sqr(xc) - 0.126 * xc - 0.3516 * xc * xc + 0.2843 * xc ^ 3 - 0.1036 * xc ^ 4)
            yc = 0.055 * 4# * xc * (1# - xc)
            u = (xc - 0.46) * chord + sweep
            v = (yc - yt) * chord
            pts(idx) = u * Cos(twist) + v * Sin(twist)
            pts(idx + 1) = -u * Sin(twist) + v * Cos(twist)
            pts(idx + 2) = 0#
            idx = idx + 3
        Next i
        pts(idx) = pts(0): pts(idx + 1) = pts(1): pts(idx + 2) = 0#
        Dim vPts As Variant: vPts = pts
        skMgr.CreateSpline2 vPts, True
        skMgr.InsertSketch True
    Next j

    Part.ClearSelection2 True
    For j = 1 To nSec
        boolstatus = Part.Extension.SelectByID2("Sketch" & j, "SKETCH", 0, 0, 0, True, 1, Nothing, 0)
        If Not boolstatus Then boolstatus = Part.Extension.SelectByID2("草图" & j, "SKETCH", 0, 0, 0, True, 1, Nothing, 0)
    Next j
    featMgr.InsertProtrusionBlend False, True, False, 1, 0, 0, 1, 1, True, True, False, 0, 0, 0, True, True, True
    Part.ViewZoomtofit2
End Sub
