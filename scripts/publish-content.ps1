#requires -Version 5.1
[CmdletBinding()]
param([string]$Id,[string]$Text,[string]$Message,[switch]$DryRun,[switch]$ValidateOnly,[switch]$Resume,[ValidateRange(60,3600)][int]$TimeoutSeconds=900)
$ErrorActionPreference='Stop'
$repo='AnthonyVinokur/dorsalaq-website'
Push-Location (Split-Path $PSScriptRoot -Parent)
function Run([string]$Program,[string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Failed: $Program $($Arguments -join ' ')" }
}
function Save-State {
    $destination = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($statePath)
    $temp = "$destination.tmp"
    $backup = "$destination.bak"
    $state | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 $temp
    if (Test-Path -LiteralPath $destination) { [IO.File]::Replace($temp,$destination,$backup) } else { [IO.File]::Move($temp,$destination) }
}
$state=$null
$lock=$null
try {
    $audit='audit/publication'
    $statePath=Join-Path $audit 'publication-state.json'
    $gitDir=Run git @('rev-parse','--git-common-dir')
    $lock=[System.IO.File]::Open((Join-Path $gitDir 'dor-publication.lock'), 'OpenOrCreate','ReadWrite','None')
    if ($Resume -and ($Id -or $PSBoundParameters.ContainsKey('Text'))) { throw 'Resume cannot edit content' }
    if ($DryRun -and $ValidateOnly) { throw 'Choose one validation mode' }
    $origin=Run git @('remote','get-url','origin')
    if ($origin -notmatch '^(https://github\.com/|git@github\.com:)AnthonyVinokur/dorsalaq-website(\.git)?$') { throw 'Unexpected origin' }
    if ($Resume) {
        if ($DryRun -or $ValidateOnly) { throw 'Incompatible modes' }
        $state=Get-Content $statePath -Raw | ConvertFrom-Json
        if ($state.status -eq 'PUBLISHED') { throw 'Already published' }
        if ((Run git @('branch','--show-current')) -ne $state.branch -or (Run git @('rev-parse','HEAD')) -ne $state.head -or @(Run git @('status','--porcelain')).Count) { throw 'Resume requires recorded branch, commit and clean tree' }
        $base=$state.base
    } else {
        if ((Run git @('branch','--show-current')) -ne 'main') { throw 'Start on main' }
        $base=Run git @('rev-parse','HEAD')
        if ($Id -or $PSBoundParameters.ContainsKey('Text')) {
            if (!$Id -or !$PSBoundParameters.ContainsKey('Text') -or [string]::IsNullOrWhiteSpace($Text)) { throw 'Provide both Id and Text' }
            if (@(Run git @('status','--porcelain')).Count) { throw 'Direct edit requires clean tree' }
            $manifest=Get-Content content/site.json -Raw -Encoding UTF8 | ConvertFrom-Json
            $entry=@($manifest.pages | Where-Object { $_.id -ceq $Id -and $_.classification -ceq 'ordinary' })
            if ($entry.Count -ne 1) { throw 'Unknown or non-ordinary content ID' }
            if ($entry[0].text -ceq $Text) { Write-Host 'NO_CHANGES'; return }
            if ($Text -match '["\r\n\x00-\x1f]' -or $Text.EndsWith('\')) { throw 'Unsupported native argument text' }
            if ($DryRun) { Write-Host "DRY_RUN: $Id => $Text"; return }
            if (!$ValidateOnly) {
                if (Test-Path $statePath) { if ((Get-Content $statePath -Raw | ConvertFrom-Json).status -ne 'PUBLISHED') { throw 'Unfinished publication' } }
                Run git @('fetch','origin','main') | Out-Host
                if ((Run git @('rev-parse','origin/main')) -ne $base) { throw 'Main is stale' }
            }
            Run node @('scripts/content-edit.mjs',$Id,$Text) | Out-Host
            $updated=Get-Content content/site.json -Raw -Encoding UTF8 | ConvertFrom-Json
            $actual=@($updated.pages | Where-Object { $_.id -ceq $Id })
            if ($actual.Count -ne 1 -or $actual[0].text -cne $Text) { throw 'Edited text differs from request' }
            if (!$Message) { $Message="content: update $Id" }
        }
    }
    $paths=@(Run git @('diff','--name-only',$base,'--')) + @(Run git @('ls-files','--others','--exclude-standard'))
    if (!$paths.Count) { Write-Host 'NO_CHANGES'; return }
    foreach ($path in $paths) {
        if ($path -cnotin @('content/site.json','index.html','assistant.html','ai-lab.html')) { throw "Unauthorized change: $path" }
    }
    Run node @('--input-type=module','-e',"import fs from 'node:fs'; import {execFileSync} from 'node:child_process'; import {render,validate,managedFiles,forFile} from './scripts/content-gate.mjs'; const before=JSON.parse(execFileSync('git',['show',process.argv[1]+':content/site.json'],{encoding:'utf8'})); const after=JSON.parse(fs.readFileSync('content/site.json','utf8')); const m=validate(after); if(before.pages.length!==m.length || JSON.stringify({...before,pages:[]})!==JSON.stringify({...after,pages:[]}) || before.pages.some((p,i)=>JSON.stringify({...p,text:''})!==JSON.stringify({...m[i],text:''}) || (p.classification!=='ordinary' && p.text!==m[i].text))) throw Error('Unauthorized manifest change'); for(const f of managedFiles){const old=execFileSync('git',['show',process.argv[1]+':'+f],{encoding:'utf8'}); if(render(old,forFile(m,f)).replace(/\r\n/g,'\n')!==fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n')) throw Error('Unmanaged HTML change');}",$base) | Out-Host
    if ($DryRun) { Write-Host 'DRY_RUN: scope verified'; return }
    Run powershell @('-NoProfile','-File','scripts/content-acceptance.ps1') | Out-Host
    if ($ValidateOnly) { Write-Host 'VALIDATED'; return }
    if (!$env:NETLIFY_AUTH_TOKEN -or !$env:NETLIFY_SITE_ID) { throw 'Set NETLIFY_AUTH_TOKEN and NETLIFY_SITE_ID' }
    $headers=@{Authorization="Bearer $env:NETLIFY_AUTH_TOKEN"}
    $url='https://api.netlify.com/api/v1/sites/'+[uri]::EscapeDataString($env:NETLIFY_SITE_ID)
    $site=Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 30
    if ($site.custom_domain -ne 'dorsalaq.dev') { throw 'Unexpected Netlify site' }
    Run gh @('auth','status') | Out-Host
    if (!$Resume) {
        if ([string]::IsNullOrWhiteSpace($Message)) { throw 'Provide -Message' }
        if (Test-Path $statePath) { if ((Get-Content $statePath -Raw | ConvertFrom-Json).status -ne 'PUBLISHED') { throw 'Unfinished publication; inspect state and resume' } }
        Run git @('fetch','origin','main') | Out-Host
        if ((Run git @('rev-parse','origin/main')) -ne $base) { throw 'Main is stale' }
        New-Item -ItemType Directory -Force $audit | Out-Null
        $branch='content/publish-'+[guid]::NewGuid().ToString('N')
        Run git @('switch','-c',$branch) | Out-Host
        Run git @('add','--','content/site.json','index.html','assistant.html','ai-lab.html') | Out-Host
        Run git @('commit','-m',$Message) | Out-Host
        $state=[pscustomobject]@{branch=$branch;base=$base;head=(Run git @('rev-parse','HEAD'));message=$Message;status='PREPARED';merge='';error=''}
        Save-State
    }
    $prs=(Run gh @('pr','list','--repo',$repo,'--head',$state.branch,'--state','all','--json','number') | Out-String | ConvertFrom-Json)
    if (!$prs) { Run git @('push','-u','origin',$state.branch) | Out-Host; Run gh @('pr','create','--repo',$repo,'--base','main','--head',$state.branch,'--title',$state.message,'--body','Managed content publication') | Out-Host }
    function Read-Pr { Run gh @('pr','view',$state.branch,'--repo',$repo,'--json','number,state,headRefOid,baseRefName,mergeCommit') | Out-String | ConvertFrom-Json }
    $pr=Read-Pr
    if ($pr.headRefOid -ne $state.head -or $pr.baseRefName -ne 'main') { throw 'PR identity mismatch' }
    if ($pr.state -eq 'OPEN') {
        $state.status='WAITING_CI'; Save-State
        foreach ($workflow in @('dor-content-quality.yml','dor-publication-regression.yml')) {
        $deadline=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
        do {
            $runs=Run gh @('api',"repos/$repo/actions/workflows/$workflow/runs?head_sha=$($state.head)&event=pull_request") | Out-String | ConvertFrom-Json
            $run=$runs.workflow_runs | Where-Object {$_.head_sha -eq $state.head -and $_.head_branch -eq $state.branch} | Sort-Object id -Descending | Select-Object -First 1
            if ($run -and $run.status -eq 'completed') { if ($run.conclusion -ne 'success') { throw 'CI failed' }; break }
            if ([DateTime]::UtcNow -ge $deadline) { throw 'CI timeout' }
            Start-Sleep -Seconds 10
        } while ($true)
        }
        Run git @('fetch','origin','main') | Out-Host
        if ((Run git @('rev-parse','origin/main')) -ne $state.base) { throw 'Main advanced; review required' }
        Run gh @('pr','diff',"$($pr.number)",'--repo',$repo) | Out-Host
        if ((Read-Host 'Review changes. Type MERGE to publish') -cne 'MERGE') { $state.status='AWAITING_APPROVAL'; Save-State; Write-Host 'STOPPED: PR remains open'; return }
        $pr=Read-Pr
        if ($pr.state -ne 'OPEN' -or $pr.headRefOid -ne $state.head) { throw 'PR changed during approval' }
        Run gh @('pr','checks',"$($pr.number)",'--repo',$repo) | Out-Host
        Run git @('fetch','origin','main') | Out-Host
        if ((Run git @('rev-parse','origin/main')) -ne $state.base) { throw 'Main advanced during approval' }
        Run gh @('pr','merge',"$($pr.number)",'--repo',$repo,'--merge','--match-head-commit',$state.head) | Out-Host
        $pr=Read-Pr
    }
    if ($pr.state -ne 'MERGED' -or !$pr.mergeCommit.oid) { throw 'PR not merged' }
    $state.merge=$pr.mergeCommit.oid
    $state.status='WAITING_DEPLOYMENT'; Save-State
    $deadline=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    do {
        $site=Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 30
        $deploy=$site.published_deploy
        if ($deploy -and $deploy.commit_ref -eq $state.merge -and $deploy.state -eq 'ready' -and $deploy.context -eq 'production') { break }
        if ([DateTime]::UtcNow -ge $deadline) { throw 'Deployment identity not verified' }
        Start-Sleep -Seconds 10
    } while ($true)
    $state.status='VERIFYING'; Save-State
    $smoke=Run node @('scripts/content-production-smoke.mjs') | Out-String
    $smoke | Set-Content -Encoding UTF8 (Join-Path $audit 'production-smoke.json')
    if (($smoke | ConvertFrom-Json).status -ne 'PASS') { throw 'Smoke failed' }
    $site=Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 30
    if ($site.published_deploy.id -ne $deploy.id -or $site.published_deploy.commit_ref -ne $state.merge) { throw 'Production changed' }
    Run git @('fetch','origin','main') | Out-Host
    if ((Run git @('rev-parse','origin/main')) -ne $state.merge) { throw 'Main advanced' }
    Run git @('switch','main') | Out-Host
    Run git @('merge','--ff-only','origin/main') | Out-Host
    $state.status='PUBLISHED'; $state.error=''; Save-State
    Copy-Item $statePath (Join-Path $audit 'publication-report.json') -Force
    Write-Host 'PUBLISHED' -ForegroundColor Green
} catch {
    $originalError=$_.Exception.Message
    if ($state -and $state.status -ne 'PUBLISHED') {
        try { $state.error=$originalError; Save-State }
        catch { Write-Warning "Recovery state write failed: $($_.Exception.Message)" }
    }
    Write-Error "STOPPED: $originalError" -ErrorAction Continue
    exit 1
} finally { if ($lock) { $lock.Dispose() }; Pop-Location }
