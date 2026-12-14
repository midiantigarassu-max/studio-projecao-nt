# =====================================================================
#  aviso-inicio.ps1 — mensagens de inicialização com janela própria
#  (sem mostrar o CMD). Chamado pelos arquivos .bat.
# =====================================================================
param([string]$Tipo = "semPython")

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

$titulo = "Studio de Projeção NT"
switch ($Tipo) {
  "naoExtraido" {
    $texto = "Os arquivos ainda estão DENTRO do .zip.`n`n" +
             "1. Feche esta mensagem.`n" +
             "2. Clique com o botão direito no arquivo .zip e escolha ""Extrair tudo..."".`n" +
             "3. Abra a pasta extraída e dê dois cliques em INICIAR_SISTEMA.bat."
    [void][System.Windows.Forms.MessageBox]::Show($texto, $titulo, "OK", "Warning")
  }
  default {
    $texto = "O Python não está instalado neste computador (ele é gratuito e o sistema precisa dele).`n`n" +
             "Na instalação, marque a opção ""Add Python to PATH"" e clique em ""Install Now"".`n" +
             "Depois, dê dois cliques em INICIAR_SISTEMA.bat de novo.`n`n" +
             "Abrir agora o site para baixar o Python?"
    $r = [System.Windows.Forms.MessageBox]::Show($texto, $titulo, "YesNo", "Warning")
    if ($r -eq "Yes") { Start-Process "https://www.python.org/downloads/" }
  }
}
