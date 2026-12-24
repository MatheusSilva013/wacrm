# Monta o deploy\.env do servidor com as chaves que ja estao neste computador.
# Uso: .\deploy\preparar-env.ps1 -Dominio crm.superclean.net.br
param([Parameter(Mandatory)][string]$Dominio)
$ErrorActionPreference = 'Stop'
if ($Dominio -notmatch '^[a-z0-9-]+(\.[a-z0-9-]+)+$') { throw 'Escreva so o dominio, sem https:// nem barra.' }
$saida = "$PSScriptRoot\.env"
if (Test-Path $saida) { throw "Ja existe um $saida. Apague ou renomeie antes de gerar outro." }

$v = @{}
Get-Content "$PSScriptRoot\..\.env.local" | ForEach-Object {
  if ($_ -match '^(\w+)=(.*)$') { $v[$Matches[1]] = $Matches[2].Trim() }
}
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$v.POSTGRES_PASSWORD = -join ($bytes | ForEach-Object { $_.ToString('x2') })
$v.DOMAIN = $Dominio

$nomes = 'DOMAIN', 'NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
  'ENCRYPTION_KEY', 'AUTOMATION_CRON_SECRET', 'EVOLUTION_API_KEY', 'EVOLUTION_INSTANCE',
  'EVOLUTION_WEBHOOK_SECRET', 'POSTGRES_PASSWORD'
$linhas = foreach ($n in $nomes) {
  if (-not $v[$n] -or $v[$n] -match '^your-') { throw "Falta $n no .env.local" }
  "$n=$($v[$n])"
}
if ($v.GOOGLE_AGENDA_URL) { $linhas += "GOOGLE_AGENDA_URL=$($v.GOOGLE_AGENDA_URL)" }
[IO.File]::WriteAllText($saida, ($linhas -join "`n") + "`n")
"Pronto: $saida (tem senhas, nao mande para ninguem)"
