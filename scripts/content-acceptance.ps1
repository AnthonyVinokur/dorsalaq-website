$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
function Invoke-Gate([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Gate failed: $Program $Arguments" }
}
Invoke-Gate node @('scripts/content-gate.mjs','--check','content/site.json','index.html')
Invoke-Gate node @('--test')
Invoke-Gate python @('-m','pytest','tests/browser','-v')
Invoke-Gate git @('diff','--check')
Write-Host 'LOCAL ACCEPTANCE PASS' -ForegroundColor Green
