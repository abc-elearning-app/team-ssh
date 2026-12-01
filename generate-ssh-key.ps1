# Chay tren LAPTOP WINDOWS ca nhan (khong phai tren may chung team).
# Tao SSH key de SSH vao may chung team.
#
# Cach chay (PowerShell, khong can quyen Admin):
#   irm https://raw.githubusercontent.com/abc-elearning-app/team-ssh/main/generate-ssh-key.ps1 | iex
#
# Luu y: message khong dau de tranh loi font/encoding tren Windows PowerShell 5.1.

$ErrorActionPreference = 'Stop'

$KeyName = 'id_abc_dev'
$SshDir  = Join-Path $env:USERPROFILE '.ssh'
$KeyPath = Join-Path $SshDir $KeyName

# 1. Kiem tra OpenSSH Client (co san tren Windows 10 1809+ / Windows 11)
if (-not (Get-Command ssh-keygen -ErrorAction SilentlyContinue)) {
  Write-Host ''
  Write-Host '[X] Khong tim thay ssh-keygen (OpenSSH Client chua cai).' -ForegroundColor Red
  Write-Host '    Cai bang 1 trong 2 cach:'
  Write-Host '    - Settings > System > Optional features > Add a feature > "OpenSSH Client"'
  Write-Host '    - Hoac PowerShell (Run as Administrator):'
  Write-Host '        Add-WindowsCapability -Online -Name OpenSSH.Client~~~~0.0.1.0'
  Write-Host '    Cai xong, mo lai PowerShell va chay lai lenh nay.'
  return
}

if (-not (Test-Path $SshDir)) {
  New-Item -ItemType Directory -Path $SshDir | Out-Null
}

# 2. Tao key (neu chua co)
if (Test-Path $KeyPath) {
  Write-Host "[i] Key da ton tai tai: $KeyPath"
  Write-Host '    Dung key cu. Neu muon tao moi, xoa file truoc:'
  Write-Host "      Remove-Item `"$KeyPath`", `"$KeyPath.pub`""
} else {
  $Email = Read-Host 'Email cua ban (se lam nhan key)'
  Write-Host 'Dang tao SSH key ed25519...'
  # Dung --% + bien moi truong de truyen passphrase rong (-N "") on dinh
  # tren ca Windows PowerShell 5.1 lan PowerShell 7.
  $env:ABC_KEY_EMAIL = $Email
  $env:ABC_KEY_PATH  = $KeyPath
  ssh-keygen --% -q -t ed25519 -C "%ABC_KEY_EMAIL%" -f "%ABC_KEY_PATH%" -N ""
  Remove-Item Env:\ABC_KEY_EMAIL, Env:\ABC_KEY_PATH -ErrorAction SilentlyContinue
  if (-not (Test-Path "$KeyPath.pub")) {
    Write-Host '[X] Tao key that bai.' -ForegroundColor Red
    return
  }
  Write-Host '[OK] Tao key xong.' -ForegroundColor Green
}

$PubKey = (Get-Content "$KeyPath.pub" -Raw).Trim()

$Line = '=================================================================='
Write-Host ''
Write-Host $Line
Write-Host 'PUBLIC KEY - copy dong duoi va gui cho ADMIN qua team chat:'
Write-Host $Line
Write-Host ''
Write-Host $PubKey -ForegroundColor Cyan
Write-Host ''
Write-Host $Line

# 3. Copy vao clipboard
try {
  Set-Clipboard -Value $PubKey
  Write-Host '[OK] Da copy public key vao clipboard. Dan vao chat gui admin.' -ForegroundColor Green
} catch {
  try {
    $PubKey | clip.exe
    Write-Host '[OK] Da copy public key vao clipboard (clip.exe).' -ForegroundColor Green
  } catch {
    Write-Host '[i] Khong copy duoc vao clipboard - hay copy thu cong dong o tren.'
  }
}

Write-Host ''
Write-Host '> Buoc tiep theo:'
Write-Host '  1. Gui PUBLIC key o tren cho ADMIN (anh Hiep), kem username tren may chung'
Write-Host '     (vi du: vannguyen, hnx, huylinh, ngoctram, ...)'
Write-Host ''
Write-Host '  2. Khi admin xac nhan da add key, SSH vao may chung bang lenh sau'
Write-Host '     (thay <username> bang username cua ban):'
Write-Host ''
Write-Host '     ssh -t -i "$env:USERPROFILE\.ssh\id_abc_dev" <username>@117.7.0.31 -p 5935 "cd workspace && zsh"'
Write-Host ''
Write-Host "[!] KHONG BAO GIO gui file PRIVATE key ($KeyPath) cho bat ky ai." -ForegroundColor Yellow
