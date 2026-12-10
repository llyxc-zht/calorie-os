param([string]$ProjectPath = '', [string]$ToolsRoot = '')
$ErrorActionPreference = 'Stop'

$proj = if ($ProjectPath) { $ProjectPath } else { 'C:\Users\Administrator\Desktop\热量管家\android' }
$root = Split-Path $proj -Parent
$toolsRoot = if ($ToolsRoot) { $ToolsRoot } else { Join-Path $root '.tools' }
$sdk = Join-Path $toolsRoot 'android-sdk'
$bt = Join-Path $sdk 'build-tools\35.0.0'
$platform = Join-Path $sdk 'platforms\android-35\android.jar'
$jdk = Join-Path $toolsRoot 'jdk\jdk-17.0.21.1+2'
$build = Join-Path $proj 'build'

$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$env:PATH"

Write-Output "== 同步网页资源 =="
if (Test-Path (Join-Path $proj 'assets\www')) { Remove-Item (Join-Path $proj 'assets\www') -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $proj 'assets\www') | Out-Null
Copy-Item (Join-Path $root 'www\*') (Join-Path $proj 'assets\www') -Recurse -Force

Write-Output "== 清理 =="
if (Test-Path $build) { Remove-Item $build -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $build 'gen'), (Join-Path $build 'classes'), (Join-Path $build 'dex') | Out-Null

Write-Output "== aapt2 compile =="
& (Join-Path $bt 'aapt2.exe') compile --dir (Join-Path $proj 'res') -o (Join-Path $build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'aapt2 compile failed' }

Write-Output "== aapt2 link =="
& (Join-Path $bt 'aapt2.exe') link -o (Join-Path $build 'base.apk') `
    -I $platform `
    --manifest (Join-Path $proj 'AndroidManifest.xml') `
    -R (Join-Path $build 'res.zip') `
    --java (Join-Path $build 'gen') `
    -A (Join-Path $proj 'assets') `
    --auto-add-overlay `
    --min-sdk-version 24 --target-sdk-version 34 `
    --version-code 12 --version-name '1.0.11'
if ($LASTEXITCODE -ne 0) { throw 'aapt2 link failed' }

Write-Output "== javac =="
$rjava = Join-Path $build 'gen\com\calorieos\app\R.java'
$javaSources = Get-ChildItem (Join-Path $proj 'src\com\calorieos\app') -Filter '*.java' | ForEach-Object { $_.FullName }
& (Join-Path $jdk 'bin\javac.exe') -encoding UTF-8 -source 8 -target 8 -Xlint:-options `
    -classpath $platform -d (Join-Path $build 'classes') `
    $rjava @javaSources
if ($LASTEXITCODE -ne 0) { throw 'javac failed' }

Write-Output "== d8 =="
$classFiles = Get-ChildItem (Join-Path $build 'classes\com\calorieos\app') -Filter '*.class' | ForEach-Object { $_.FullName }
& (Join-Path $bt 'd8.bat') --lib $platform --min-api 24 --output (Join-Path $build 'dex') @classFiles
if ($LASTEXITCODE -ne 0) { throw 'd8 failed' }

Write-Output "== 打包 dex =="
$py = @'
import zipfile, sys
base, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(base, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(dex, "classes.dex")
print("dex added")
'@
$pyPath = Join-Path $build 'add_dex.py'
Set-Content -Path $pyPath -Value $py -Encoding UTF8
python $pyPath (Join-Path $build 'base.apk') (Join-Path $build 'dex\classes.dex')
if ($LASTEXITCODE -ne 0) { throw 'add dex failed' }

Write-Output "== zipalign =="
& (Join-Path $bt 'zipalign.exe') -f 4 (Join-Path $build 'base.apk') (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'zipalign failed' }

Write-Output "== 签名 =="
$ks = Join-Path $proj 'debug.keystore'
if (-not (Test-Path $ks)) {
    & (Join-Path $jdk 'bin\keytool.exe') -genkeypair -keystore $ks -alias androiddebugkey `
        -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10000 `
        -dname 'CN=CalorieOS, OU=Personal, O=Personal, L=Beijing, S=Beijing, C=CN'
    if ($LASTEXITCODE -ne 0) { throw 'keytool failed' }
}
$outApk = Join-Path $proj '热量管家.apk'
if (Test-Path $outApk) { Remove-Item $outApk -Force }
& (Join-Path $bt 'apksigner.bat') sign --ks $ks --ks-key-alias androiddebugkey `
    --ks-pass pass:android --key-pass pass:android `
    --out $outApk (Join-Path $build 'aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'apksigner failed' }

Write-Output "== 验证 =="
& (Join-Path $bt 'apksigner.bat') verify --print-certs $outApk | Select-Object -First 5
& (Join-Path $bt 'aapt.exe') dump badging $outApk | Select-String -Pattern 'package:|application-label|sdkVersion|targetSdkVersion|launchable-activity'
Write-Output "APK: $outApk  $((Get-Item $outApk).Length) bytes"

