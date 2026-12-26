$d = $PSScriptRoot
$u = New-Object System.Text.UTF8Encoding($false)
$t = [IO.File]::ReadAllText("$d\src\template.html", $u)
$three = [IO.File]::ReadAllText("$d\three.min.js", $u)
$app = [IO.File]::ReadAllText("$d\src\app.js", $u)
$t = $t.Replace('/*THREE*/', "`n" + $three + "`n").Replace('/*APP*/', "`n" + $app + "`n")
[IO.File]::WriteAllText("$d\aerolab-turbofan.html", $t, $u)
