# Boas-Vindas · Novo Tempo Igarassu — versão local com Studio de Projeção NT

Tudo roda **no computador da projeção**, escondido, **sem a janela preta (CMD)**. Não precisa de conta nem mensalidade.

| Arquivo | Para que serve |
|---|---|
| **`INICIAR_SISTEMA.bat`** | **Principal.** Liga o sistema e abre a **Operação da Studio de Projeção NT** no navegador escolhido |
| **`ENCERRAR_SISTEMA.bat`** | Desliga tudo (servidor, tela de projeção e celulares). Os dados continuam salvos |
| `INICIAR.bat` | Abre o **Painel dos celulares** da recepção (link e QR Code) |
| `AJUSTES-ADMINISTRADOR.bat` | Ajustes da recepção: senhas, cultos, título, prazo e planilha |
| `DIAGNOSTICO.bat` | Se **nada abrir**: liga com a janela visível e mostra o erro |
| `LIBERAR-CELULARES.bat` | Se o **celular não abrir o link**: libera a porta no Firewall |
| `REDEFINIR-SENHA-ADM.bat` | Só se esquecer a senha de administrador |

Tudo **fica salvo** no computador: nomes, slides, aparência, vídeos, monitor escolhido e preferências. Fechar o navegador, desligar o sistema ou reiniciar o PC **não apaga nada**.

---

## 0. NOVO: aplicativo Windows (StudioProjecaoNT.exe)

Um arquivo só, **sem precisar do Python**, com ícone perto do relógio (Abrir Painel · Studio · Pasta dos dados · Desligar)
e **atualização pelo botão "Atualizar"** (ou sozinha). O jeito antigo (`INICIAR_SISTEMA.bat`) continua funcionando.

**App e dados ficam separados:**

```
C:\StudioProjecaoNT\StudioProjecaoNT.exe        ← o APLICATIVO (é trocado nas atualizações)

C:\Users\<você>\...\boas-vindas-local\          ← os DADOS (a pasta que você já tem; nunca é tocada pela atualização)
    config.ini
    dados\              nomes, slides, chat, senhas, backups
    biblioteca\midia\   vídeos e imagens
    camada-projecao\    node_modules da camada (já instalada)
    ferramentas\        ffmpeg.exe (opcional)
```

**Instalar (uma vez):**
1. Feche o sistema antigo (`ENCERRAR_SISTEMA.bat`).
2. Crie a pasta `C:\StudioProjecaoNT` e coloque o `StudioProjecaoNT.exe` dentro.
3. Dê dois cliques. Na primeira vez ele procura sozinho a pasta antiga; se não achar, pede para você **escolher a pasta
   `boas-vindas-local`** (a que tem a pasta `dados`). A escolha fica guardada.
4. Clique com o botão direito no .exe › **Enviar para › Área de trabalho (criar atalho)**.
   Para abrir direto no Studio: no atalho › Propriedades › Destino, acrescente ` --operacao` no fim.

*Alternativa ainda mais simples:* colocar o `StudioProjecaoNT.exe` **dentro** da pasta `boas-vindas-local` — ele usa essa pasta.

**Atualizar:** quando sair versão nova, aparece a faixa azul **"Nova versão… Atualizar agora"** no Painel e no Studio.
O app baixa, confere o arquivo (SHA-256), troca o .exe e reinicia em ~10 s. Para atualizar sem perguntar, marque
**Atualizar sozinho** (Painel › Aplicativo e atualizações, ou Studio › Configurações › Geral): instala quando nada estiver projetando.

**Trocar a pasta dos dados:** rode `StudioProjecaoNT.exe --pasta "D:\outra\pasta"` uma vez (fica lembrada).

**Windows SmartScreen:** por ainda não ter assinatura digital, na primeira vez o Windows pode mostrar
"O Windows protegeu o computador" › clique em **Mais informações › Executar assim mesmo**.

---

## 0.00000000000 Versão 2.0.18: link mais curto
- O QR Code e o link do Painel, e o botão "Abrir pela internet" do celular, agora usam **visitantes.pages.dev**. O endereço antigo (**cadastrar-recepcao.pages.dev**) continua funcionando, com os mesmos visitantes e senhas.

## 0.0000000000 Versão 2.0.17: abertura rápida e sem CMD
- O programa **abre muito mais rápido**: ele perdia mais de 30 segundos testando portas vazias, uma por uma, antes de mostrar a janela. Também descompacta ~900 arquivos a menos a cada abertura.
- Atalhos **antigos** da área de trabalho, do menu Iniciar e da barra de tarefas que apontavam para o `INICIAR.bat`/`INICIAR_SISTEMA.bat` (e piscavam a janela preta do CMD) passam a abrir o aplicativo direto.
- O tempo de cada abertura fica anotado em `dados\registro.log` ("Abertura: sistema pronto em … s").

## 0.000000000 Versão 2.0.16: Holyrics, guia animado e abertura
- **Sincronizar com o Holyrics** (Studio › ⚙ Configurações › Link e Holyrics): ao projetar os nomes, a letra do Holyrics sai de baixo e volta depois; e os nomes podem sair sozinhos quando entrar outra música ou versículo. Veja "Usar junto com o Holyrics".
- **Atalho no Holyrics**: endereço **Projetar / sair**, para um único botão no Holyrics colocar e tirar os nomes.
- **Guia passo a passo**: botão **Guia** no alto da janela (também no Painel e no Studio). Uma mão animada mostra cada botão; nada é projetado durante o guia. Setas ← → trocam de passo e Esc sai.
- **Abertura**: logo da igreja e depois a logo do Studio, com cada símbolo surgindo com movimento de mola. O Painel carrega por baixo. Clique ou qualquer tecla pula.

## 0.00000000 Versão 2.0.15: correção do erro ao atualizar
- Corrigido o erro **"No module named '_sqlite3'"** (e "Failed to remove temporary directory") que podia aparecer logo depois de o programa se atualizar sozinho. Se aparecer numa versão anterior: clique em OK, espere uns 10 segundos e abra o programa de novo. Nenhum dado é perdido.

## 0.0000000 Versão 2.0.14: janela em tela cheia
- O programa já abre com a janela **maximizada** (tela cheia) e volta assim quando é reaberto pelo ícone perto do relógio.

## 0.000000 Versão 2.0.13: sem IDM na projeção
- O painel "Baixar este vídeo" do IDM não aparece mais por cima da tela de projeção (veja "Extensões (IDM etc.) aparecendo por cima").

## 0.00000 Versão 2.0.11: nome ao entrar, aparelhos, histórico e tudo ao vivo

- **"Seu nome" ao entrar:** o celular pede o nome junto com a senha. Quando a sessão já está guardada,
  a cada vez que o site abre ele pergunta só **"Quem está usando?"** (sem a senha). Vale também pela rede da igreja.
- **Ajustes › Online:** quem está com a recepção aberta agora (internet e rede da igreja) e os aparelhos que
  entraram nos últimos 30 dias, com o nome digitado, o tipo do aparelho (ex.: "Android 14 · Chrome") e a cidade
  aproximada. Botão **Desconectar** tira o aparelho na hora (precisa da senha de novo).
- **Ajustes › Histórico 24 h:** quem entrou, errou a senha, cadastrou, apagou, finalizou, mudou ajustes; quando
  o PC ligou e recebeu os cadastros.
- **Ao vivo:** cadastros, chat, ajustes e quem está online aparecem em ~1 s no PC e nos outros celulares,
  sem recarregar. Se o "ao vivo" cair, o app continua buscando sozinho a cada poucos segundos.
- O site **não** consegue saber o nome do dono do aparelho: o nome é sempre o que a pessoa digita.
  A nuvem não guarda o IP; guarda só a cidade e a operadora aproximadas.

## 0.0000 Versão 2.0.10: ajustes pelo celular e "pendente"

- **Aba Ajustes no celular** (link da internet): entre com a **senha de administrador** e troque título,
  prazo, idade de adulto, cultos, senha da recepção e senha de administrador — sem estar no PC.
- Cada mudança fica **Pendente** até o PC receber; quando o programa abre no PC ela vira
  **Aplicado no PC** (ou **Recusado pelo PC**, com o motivo). O PC confere tudo de novo antes de aplicar.
- Senhas: o celular manda só o código (hash) da senha nova; a nuvem apaga esse código assim que o PC confirma.
  Quando a senha da recepção nova chega ao PC, os outros celulares entram com ela (o que trocou entra sozinho).
- **Visitantes:** "✓ No PC" (já chegou), "Pendente · nuvem" (esperando o PC ligar) e
  "Pendente · celular" (guardado no celular sem internet), com o total de pendentes em cima da lista.

## 0.000 Versão 2.0.9: uma janela só, com abas, e abertura rápida

- **Abas:** Painel, Studio, Ajustes e Formulário abrem em abas da MESMA janela (como no navegador).
  Botão **+** abre outra página. Atalhos: `Ctrl+Tab` (próxima aba), `Ctrl+1…4`, `Ctrl+W` (fecha; o Painel fica).
  Só a tela de projeção, quando aberta por aqui, fica numa janela separada (para ir ao outro monitor).
- **Abre na hora:** a janela aparece com "Abrindo…" enquanto o sistema liga. Na 1ª vez, a camada de
  projeção é instalada 90 s depois de abrir (não pesa mais a abertura).
- **Sem janela preta:** abra sempre pelo `StudioProjecaoNT.exe`. Na 1ª vez ele cria o atalho
  **Studio de Projeção NT** na área de trabalho. O `INICIAR_SISTEMA.bat` (versão antiga, com Python)
  é o que mostrava a janela do CMD — apague o atalho antigo dele.

## 0.00 Versão 2.0.5: instalar em qualquer PC e ligar à nuvem sem chave

**Instalar:** baixe `StudioProjecaoNT-Instalar.exe` nas Releases e instale (não precisa de administrador;
vai para a pasta do usuário, então as atualizações automáticas funcionam). Se a Release só tiver o
`StudioProjecaoNT.exe`, ele funciona sozinho: coloque numa pasta sua (ex.: `Documentos\StudioProjecaoNT`,
nunca em "Arquivos de Programas") e crie um atalho na área de trabalho. Os dados ficam em
`Documentos\StudioProjecaoNT` (ou na pasta antiga, se já existir). Dados antigos: pasta `RECUPERAR-BACKUP`.

**Ligar o PC à nuvem (Painel › Celulares pela internet):**
- O Painel mostra um **código** (ex.: `UELKLZ`). Em um PC que já está ligado, o mesmo cartão mostra
  "Outros PCs pedindo para ligar" › **Aprovar** (confira se o código é o mesmo).
- Ou digite a **senha de administrador do PC principal** no campo "Ligar".

**Vários PCs:** só **um** recebe os cadastros por vez (o que estiver ligado). Os outros ficam "Em espera"
e assumem sozinhos quando o principal desligar (em até 30 s). Para trocar na hora: **Usar este PC como principal**.

**Atualização automática:** vem ligada; o app procura versão nova a cada hora e instala quando nada estiver projetando.

---

## 0.0 Janela própria e recuperação de backup (versão 2.0.3)

- O app abre na **janela própria do programa** (sem Chrome/Edge, sem abas nem barra de endereço).
  Fechar a janela do Painel **não desliga**: o sistema fica perto do relógio para os celulares.
  Para desligar: ícone perto do relógio › *Desligar o sistema* (ou o botão Desligar do Painel).
  Preferir o navegador? Em `config.ini` › `[servidor]` › `janela_propria = nao`.
- **Recuperar uma instalação antiga:** copie a pasta antiga inteira para dentro de
  `<pasta dos dados>\RECUPERAR-BACKUP\` e abra o programa. Visitantes, chat, ajustes que faltam,
  slides, backups, vídeos, ffmpeg e a camada são juntados (nada do atual é apagado). A pasta antiga vai
  para `RECUPERAR-BACKUP\_importados\` e o resultado fica em `RELATORIO.txt` e no Painel.

---

## 0.1 NOVO: link da recepção pela internet (nuvem)

**Link para a equipe:** `https://visitantes.pages.dev` (ou o antigo, `https://cadastrar-recepcao.pages.dev`: é o mesmo app, com os mesmos dados) — funciona no Wi-Fi ou nos dados móveis.

- Os nomes vão para a **nuvem** (Cloudflare) e o PC busca a cada 5 segundos → slides e Studio.
- PC **desligado**? Pode cadastrar: fica guardado na nuvem e entra sozinho quando o programa abrir
  (o Studio mostra "N nomes chegaram da nuvem").
- **Sem internet** no celular? Ele guarda numa fila e envia quando voltar.
- Sem internet na igreja: use o link da **rede da igreja** (Painel › QR › "Rede da igreja"), agora em `/recepcao/`.
- A **senha** é a mesma da recepção (Ajustes). A nuvem só guarda um verificador, nunca a senha.
- A nuvem apaga o que o PC já recebeu; tudo some em 7 dias.

**Ligar (uma vez), no Cloudflare da multimídia:**
1. Projeto **Pages** `cadastrar-recepcao` (já criado e ligado ao repositório `studio-projecao-nt`, branch `main`,
   saída `recepcao`, banco D1 `DB` → `recepcao-nt`). Cada envio para a `main` publica o site sozinho.
2. No **Painel do PC** › *Celulares pela internet* › **Gerar chave** › copiar.
3. No Cloudflare: *Workers & Pages* › **cadastrar-recepcao** › *Settings* › *Variables and Secrets* › *Add* ›
   tipo **Secret**, nome **CHAVE_PC**, cole a chave › *Save* › *Deployments* › *Retry deployment*.
4. Em poucos segundos o Painel mostra **Conectado**. Pronto.

---

## 1. INSTALAR — uma vez só

1. **Python** (obrigatório, gratuito): <https://www.python.org/downloads/>
   Na primeira tela, marque **"Add Python to PATH"** e clique em **Install Now**.
2. **Node.js LTS** (para a transparência por cima de outros programas): <https://nodejs.org/pt-br/download>
   É só ir clicando em **Next**. Ele é usado uma única vez, para instalar a *camada de projeção*.
3. **Descompacte** o `.zip` numa pasta fácil, por exemplo `Documentos\boas-vindas-local`.
   *(Abrir de dentro do .zip não funciona.)*
4. Com **internet**, dê dois cliques em **`INICIAR_SISTEMA.bat`**.
   A Operação abre no navegador e a **camada de projeção instala sozinha** (alguns minutos, uma vez só).
   Acompanhe em **Tela de projeção**; se preferir, clique em **Instalar camada de projeção** ali.
   - Se o Windows perguntar sobre o **Firewall**, marque **Redes privadas** e clique em **Permitir acesso**.
   - Se aparecer "O Windows protegeu o computador", clique em **Mais informações › Executar assim mesmo**.
5. Em **Ajustes › Navegador de inicialização**, escolha o navegador (Chrome, Edge, Firefox, Opera…). A partir da próxima vez, o `INICIAR_SISTEMA.bat` abre nele.

> **Opcional — outros formatos de vídeo:** MP4 e WEBM tocam direto. Para MKV, AVI, WMV, MPG etc., coloque o `ffmpeg.exe` na pasta `ferramentas` (instruções no arquivo que está lá). O sistema converte para MP4 sozinho.

---

## 2. TODO CULTO — Studio de Projeção NT

1. Ligue o projetor/TV e aperte **Windows + P › Estender** (duas telas: a sua e a do público).
2. Dê dois cliques em **`INICIAR_SISTEMA.bat`**. Abre a **Operação** (nada de CMD).
3. Em **⚙ Configurações › Tela de projeção**:
   - clique no **monitor** onde os nomes devem aparecer (confira com **Identificar telas**: cada monitor mostra o seu número);
   - clique em **Abrir tela de projeção**. Ela fica **invisível** até você projetar algo.
4. Na aba **Nomes**, digite cada visitante e tecle **Enter** (ou cole uma lista, um por linha), ou use **Recepção** para trazer os cadastros dos celulares.
5. Confira a **Prévia** e aperte **PROJETAR** (F5). Os nomes aparecem **por cima** do que já está na tela (Holyrics, PowerPoint, vídeo…).
6. **OCULTAR TEXTO** (F6) esconde os nomes e mostra de novo; **SAIR DA PROJEÇÃO** (F8) tira tudo — o conteúdo original continua visível.
7. No fim: **Ajustes › Desligar sistema** ou **`ENCERRAR_SISTEMA.bat`**.

### A tela de Operação

```
┌ Logo multimídia · AO VIVO/OCULTO/LIMPO · monitor ······ salvo · ↶ · ⚙ Configurações · logo da igreja ┐
│        PRÉVIA (o que vai entrar)        (➜ AO VIVO)        AO VIVO (o que está na tela)           │
│ [PROJETAR / SAIR DA PROJEÇÃO] [OCULTAR TEXTO] [◀ Slide anterior][Próximo ▶] [⏸ Pausar vídeo][🔊 Som] … │
│ ┌ Slides ┐ ┌ Nomes ┐ ┌ Aparência ┐ ┌ Fundo e vídeos ┐   ← painéis: arraste pelo título, puxe o canto   │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Duas telas no centro**: a **PRÉVIA** (esquerda) mostra o que você está editando; o **AO VIVO** (direita) mostra o que o público vê. O botão redondo **➜ AO VIVO** leva a prévia para o ao vivo com transição (fica verde quando os dois já estão iguais).
- **PROJETAR** vira **SAIR DA PROJEÇÃO** enquanto algo está no ar. **OCULTAR TEXTO** esconde só o texto (o fundo continua) e vira **MOSTRAR TEXTO**.
- **Pausar vídeo** pausa o fundo na prévia e no ao vivo. O botão de **som** mostra claramente *Com som* / *Sem som*, com o volume ao lado.
- **Janela de teste**: abre a projeção numa janela menor. Ela só mostra o contorno tracejado (e só pode ser arrastada) com **Marcação da janela** ligada.
- **Painéis** (Slides, Nomes, Aparência, Fundo e vídeos): arraste pelo título para mudar o lugar e puxe o canto para mudar o tamanho. Para travar: **⚙ Configurações › Geral › Trancar painéis**.
- **⚙ Configurações**: tela de projeção e monitor, link e Holyrics, edição com a projeção no ar, atalhos, backup e sistema.
- **Slides**: clique para editar, **duplo clique projeta**, arraste para mudar a ordem.
- **Nomes**: caixa grande (Enter adiciona; cole vários, um por linha). Cada nome: editar, excluir, ocultar, cor própria, arrastar, selecionar vários. Ferramentas com nome: **Texto**, **A-Z**, **Recepção**, **Listas**, **Apagar todos**.
- **Pré-slide** (opcional, por slide): um **slide de abertura** que aparece por X segundos antes do slide e passa para ele com transição; depois o slide fica sem limite de tempo. A abertura é um slide completo — com texto, com nomes ou **em branco** (desligue o título e deixe sem nomes), com **fundo próprio** (vídeo em loop ou ida e volta, imagem, cor) e aparência própria. Em **Nomes › Pré-slide**: **Nova abertura**, **Editar abertura**, escolher qual abertura usar, os segundos e **Usar em todos**. **Ver na prévia** mostra a transição antes de projetar; **Ajustar** abre as opções. Na lista de Slides, as aberturas ficam **roxas, mais apagadas e recuadas**, com uma linha ligando-as ao slide que abrem (que mostra o selo ★ e os segundos). Elas são puladas pelo Próximo/Anterior.
- **Fundo por slide**: no painel Fundo e vídeos, **Só este slide** dá ao slide selecionado um fundo só dele (ótimo para a abertura com vídeo); **Todos os slides** volta ao fundo geral.
- **Ctrl+Z** desfaz (também no botão ↶ do topo).

### Visual simplificado
- O botão **Visual simplificado** (no topo) deixa só o básico: a **prévia** (com **● PROJETANDO** piscando no canto quando está no ar), **PROJETAR / SAIR** e **Ocultar texto**, a **caixa grande de nomes**, a chave **Nomes da recepção entram sozinhos**, a **lista de nomes** (abre e fecha, com o botão de excluir em cada nome), a lista de **slides** e o **chat**.
- **Visual completo** volta a mostrar tudo. A escolha fica salva.

### Nomes da recepção entram sozinhos
- Ligue a chave **Nomes da recepção entram sozinhos** (logo abaixo da caixa de nomes, nos dois visuais): cada cadastro da recepção de hoje entra sozinho na lista do slide.
- Se o slide já tem nomes, ele pergunta: **Acrescentar** (mantém e soma os da recepção) ou **Excluir os atuais** (fica só com os da recepção).
- **Com o slide no ar**, nada muda na projeção: os nomes novos ficam marcados **“próxima projeção”** (e os que vão sair, **“sai na próxima projeção”**) e só aparecem quando você projetar esse slide de novo.
- Desligar a chave para de receber nomes; os que já estão no slide continuam.

### Editar rápido
- **Nome do slide:** clique no nome do slide já selecionado na lista **Slides** (ou no lápis) e digite; Enter grava.
- **Título:** a caixa de cima do painel Nomes. Vazia = sem título (não há mais o liga/desliga).
- **Direto na prévia:**
  - **Um clique** no título ou nos nomes mostra a **caixa de seleção** com alças. Arraste a caixa para **mover** o texto; arraste uma alça (canto) para **aumentar/diminuir proporcionalmente** (aparece o tamanho em px ou %). Clicar fora tira a seleção.
  - **Duplo clique** num nome ou no título: digita ali mesmo. Enter (ou clicar fora) grava; Esc desfaz; apagar o texto de um nome tira o nome.
- **PROJETAR** (F5) leva a prévia para o ao vivo com transição; enquanto algo está no ar, as edições vão sozinhas para a projeção.
- **Abrir tela / Fechar tela** (nos Controles, F9): abre ou fecha a janela de projeção quando você quiser — o nome do botão mostra o que o próximo clique faz.
- **PROJETAR** primeiro **abre a tela de projeção** (se estiver fechada) e já projeta o slide.
- **SAIR DA PROJEÇÃO** tira o conteúdo e **fecha a tela de projeção** (depois da animação de saída). No próximo PROJETAR ela abre de novo — com a camada leva uns 2–3 segundos (o programa da janela reinicia); no modo navegador, 1–2 segundos.
- **Editar** (abaixo da caixa de nomes): uma lista para escolher o que o painel mostra — **Nomes (lista)** ou uma opção da aparência (Texto, Cores, Contorno e caixa, Efeitos, Posição, Colunas, Animação, e as do Título). O painel mostra só aquela opção; o botão **Nomes** (ou escolher "Nomes" na lista) volta para os nomes.
- A lista de nomes tem uma barra **Lista de nomes (N)** que abre e fecha.

### Painéis, tamanho e zoom
- **Todas as partes são painéis**: *Prévia e ao vivo*, *Controles*, *Slides*, *Nomes* (com a aparência dentro) e *Fundo*. Arraste pelo título para trocar de lugar; puxe a **alça do canto** (de baixo, à direita) para mudar o tamanho — aparece o contorno de seleção e a medida. Duplo clique na alça volta ao tamanho automático.
- A largura é **proporcional**: os vizinhos da mesma linha dividem sempre o espaço que sobra (não fica buraco). Sem tamanho escolhido, os painéis de baixo vão até o fim da tela.
- Cada painel tem um **tamanho mínimo**, e o conteúdo do **Fundo** diminui para caber (até 75%) em vez de criar barra de rolagem. Em **Slides** e **Nomes** só a lista rola. Os botões de Slides ficam pequenos, embaixo.
- **Zoom** (lupa no topo, ou Configurações › Geral): **Página inteira**, **Painéis** (telas, botões, abas) e **Letras**, cada um de 50/60/80% até 150%. **A− / A+** mudam tudo de uma vez; **Padrão** volta ao normal.
- **Trancar painéis** e **Voltar ao layout padrão** ficam em Configurações › Geral.

### Colunas automáticas

- Até **5 nomes**: uma coluna. A partir de **6**, abre a segunda coluna; depois, novas colunas conforme necessário.
- Cada coluna é uma **lista vertical**, na ordem dos nomes. **Equilibrada** divide igualmente (8 nomes = 4 + 4); **Encher coluna** completa 5 antes de abrir a próxima (8 nomes = 5 + 3).
- A letra **diminui sozinha** para nunca cortar nomes (até o "Mínimo"). Com **Preencher**, ela também **aumenta** quando há poucos nomes.
- Tudo ajustável em **Aparência › Colunas e espaçamento** (nomes por coluna, máximo de colunas, espaços).

### Aparência (aparece na prévia na hora)

No painel **Aparência**, escolha **Editar: Nomes** ou **Editar: Título** — cada um tem a sua aparência. As seções ficam em botões (Texto, Cores, Contorno e caixa, Efeitos, Posição, Colunas, Animação):
- Fonte (qualquer fonte instalada no Windows), tamanho, negrito, itálico, espaços, maiúsculas/minúsculas.
- Cor, opacidade e **degradê** — com **Animar** para as cores ficarem passeando devagar (também no fundo em degradê).
- Contorno, caixa de fundo, sombra e brilho. No título, **Efeitos próprios** separa esses efeitos dos nomes.
- **Animação ao entrar** e **animação contínua** (enquanto está na tela): *vai e volta ↕ / ↔*, *pulsar*, *acende e apaga*, *apaga e acende* (some de vez e volta), *estica e volta*, *respirar*, *brilhar*, *balançar* e *onda* (nomes um a um), com **tempo do ciclo** (velocidade) e **intensidade**.
- **Temas rápidos**, **Padrão**, e "Todos os slides" ou "Só este slide".

### Fundo e vídeos

- **Transparente** (padrão): por cima de outros programas. Ou **cor**, **gradiente**, **vídeo/imagem**.
- **Importar do computador** (ou arraste os arquivos para a aba). Os vídeos ficam em `biblioteca\midia`.
- Vídeo em **repetição infinita**, sem controles para o público. **Pausar/retomar** (F7), **volume** e **mudo** valem na hora.
- **Repetição**: *Do início* (repete normalmente) ou *Ida e volta* (no fim, o vídeo volta de trás pra frente até o começo, sem cortes). Com o `ffmpeg.exe` na pasta `ferramentas`, o sistema prepara sozinho uma cópia invertida e a volta fica lisa; sem ele, o próprio navegador faz a volta.
- **Enquadramento** (preencher, mostrar tudo, esticar, zoom, posição) e **escurecer** para destacar os nomes.

### Link da tela de projeção (URL / HTML)

Em **⚙ Configurações › Link e Holyrics** há três itens para copiar:
- **Este PC**: abre a projeção numa aba deste computador.
- **Rede**: para outro computador, uma TV com navegador ou o **OBS/vMix** (fonte de navegador) no mesmo Wi-Fi. O link só **mostra** a projeção, não controla nada, e tem uma chave: **Gerar novo** desativa os links antigos.
- **HTML**: código `<iframe>` pronto para colocar a projeção em outra página.

Escolha **Fundo preto** (TV, outro PC) ou **Fundo transparente** (OBS, sobre um vídeo). Na página aberta pelo link, **duplo clique** alterna a tela cheia. Se o outro aparelho não abrir o link, rode o `LIBERAR-CELULARES.bat` (mesma porta dos celulares).

### Edição com a projeção no ar

Em **Ajustes › Edição com a projeção ativa**:
- **Atualizar na hora**: o que você edita no slide que está no ar aparece imediatamente.
- **Só ao confirmar**: a projeção só muda ao clicar **Enviar alterações** (ou **Ctrl+Enter**). A prévia mostra a mudança antes.

### Atalhos de teclado (mudam em Ajustes › Atalhos)

| Tecla | Ação | Tecla | Ação |
|---|---|---|---|
| **F5** | Projetar o slide da prévia | **F9** | Abrir / fechar a tela de projeção |
| **F6** | Ocultar / mostrar | **F10** | Tela cheia / janela de teste |
| **F7** | Pausar / retomar vídeo | **PgDn / PgUp** | Próximo / anterior (a projeção acompanha) |
| **F8** | Sair da projeção | **Ctrl+Enter** | Enviar alterações |

Com **Atalhos globais** ligado, as teclas funcionam mesmo com o Holyrics (ou outro programa) em foco.

**A mesma tecla em várias ações:** em Configurações › Atalhos dá para colocar a mesma tecla em mais de uma ação. Cada toque faz a próxima que muda alguma coisa. Exemplos:
- F2 em **Ocultar texto** e **Mostrar texto**: um toque esconde, o outro mostra.
- F5 em **Projetar** e **Sair da projeção**: um toque projeta, o outro tira da tela.
- Também há **Pausar vídeo**, **Continuar vídeo** e **Som liga / desliga** separados, para combinar do mesmo jeito.

### Duas telas e transparência — como funciona

- A **Operação** abre no navegador. A **Projeção** é uma janela da **camada de projeção** (Electron, em `camada-projecao`): transparente, sem bordas, fora da barra de tarefas, **sempre por cima**, que deixa os cliques passarem e só aparece quando há algo projetado.
- O sistema **não supõe** que o monitor 2 é o projetor: ele lê os monitores do Windows (posição, resolução, escala, qual é o principal) e usa o que você escolheu. Se o Windows + P mudar as telas, a camada se reposiciona sozinha.
- **Sem a camada** (Node.js não instalado), a projeção abre no Chrome/Edge em tela cheia no monitor escolhido, **sem transparência** (fundo preto). A Operação avisa quando isso acontece.

### Usar junto com o Holyrics

**Jeito 1 — nomes por cima do Holyrics (recomendado).** Precisa da camada de projeção instalada.
1. Abra o Holyrics normalmente, projetando no projetor (monitor 2).
2. Abra o `INICIAR_SISTEMA.bat`. Em **Tela de projeção**, clique no **mesmo monitor** do Holyrics e em **Abrir**.
3. Com a letra/versículo no Holyrics, aperte **PROJETAR**: os nomes aparecem por cima. **SAIR DA PROJEÇÃO** tira os nomes e o Holyrics continua igual.
4. Para operar sem sair do Holyrics: **Ajustes › Atalhos globais**. Se alguma tecla já for usada pelo Holyrics, troque o atalho (ex.: `Ctrl+Shift+F5`).

**Jeito 2 — slide de visitantes dentro da playlist do Holyrics** (sem a camada; ocupa a tela, sem transparência).
1. Na Operação, **⚙ Configurações › Link e Holyrics**, deixe **Fundo preto** e copie o link **Este PC**.
2. No Holyrics, crie um item **URL** na playlist (ou favoritos) com esse link.
3. Ao executar o item, marque **Exibir na tela (Projeção)** e clique em **OK**. O Holyrics abre a página em tela cheia no projetor (precisa de Chrome ou Edge).
4. Na Operação, use **PROJETAR / OCULTAR TEXTO / SAIR DA PROJEÇÃO** normalmente: a página do Holyrics acompanha.

**Sincronizar (Holyrics ↔ Studio, no mesmo computador).**
1. No Holyrics: **Arquivo › Configurações › API Server**. Ligue o acesso local, veja a porta e, em **Gerenciar permissões**, crie um token com `GetCurrentPresentation`, `GetF8`, `SetF8`, `GetF9` e `SetF9`.
2. No Studio: **⚙ Configurações › Link e Holyrics › Sincronizar com o Holyrics**. Cole o token, confira a porta e clique em **Ligar**.
3. Escolha como o Holyrics fica enquanto os nomes estão no ar: **Como está**, **Sem a letra (F9)** ou **Papel de parede (F8)**. Ao sair da projeção ele volta como estava. Ligue também, se quiser, **Tirar os nomes quando entrar outra música ou versículo**.

O token fica guardado só neste computador. Se o Holyrics estiver fechado, a projeção funciona normalmente.

**Atalho — botão no Holyrics que projeta os visitantes.** Em **⚙ Configurações › Link e Holyrics › Atalhos para o Holyrics**, copie a URL do comando (**Projetar / sair**, Limpar, Próximo, ou "Projetar" um slide pelo nome). No Holyrics, crie um item **API** com um receptor do tipo **URL** para esse endereço e coloque-o na playlist, nos favoritos ou num gatilho. Também serve para Stream Deck. Só funciona no mesmo computador.

### Backup

Tudo é salvo sozinho em `dados\projecao.json` (+ vídeos em `biblioteca`). Um ponto de restauração é criado a cada dia de uso (`dados\backups`, guarda os 30 últimos). Em **Ajustes › Backup**: baixar, importar e restaurar.

---

## RECEPÇÃO PELOS CELULARES — passo a passo

### A. Ajustes da recepção — uma vez só

1. (Python já instalado, veja a parte 1.) Dê dois cliques em **`AJUSTES-ADMINISTRADOR.bat`**. O navegador abre os Ajustes.
   - Se o Windows perguntar sobre o **Firewall**, marque **Redes privadas** e clique em **Permitir acesso**.
   - Se aparecer o aviso azul "O Windows protegeu o computador", clique em **Mais informações › Executar assim mesmo**.
2. Nos Ajustes:
   1. crie a **senha de administrador** (mínimo 6 caracteres);
   2. em **Cultos**, ajuste os nomes, os dias e os horários dos cultos da igreja (**Adicionar culto** / **X** para remover) e clique em **Salvar cultos**;
   3. em **Senha da recepção**, crie a senha da equipe (mínimo 4, diferente da de administrador).

### B. Painel dos celulares — todo culto

1. Conecte o computador ao **Wi-Fi da igreja**.
2. Dê dois cliques em **`INICIAR.bat`**. Não abre CMD: abre o **Painel** no navegador, com:
   - o **QR Code** grande e o **link** para os celulares (com IP e porta deste computador);
   - três botões: **Studio de Projeção NT**, **Formulário de visitantes** e **Área do administrador** (cada um abre em **outra aba** do navegador);
   - embaixo, o passo a passo de como abrir no celular e o botão de desligar.
3. Os nomes chegam sozinhos na aba Projeção e nos slides ligados à recepção da **Studio de Projeção NT**. (Ainda dá para usar **Copiar todos os nomes** para colar em outro programa.)
4. Pode fechar o painel: o sistema continua ligado. Para ver o painel de novo, clique outra vez em `INICIAR.bat`.
5. No fim, para desligar, use **Painel › Desligar sistema**. Os nomes continuam salvos.

### C. No celular de cada pessoa da recepção

1. Conecte o celular ao **mesmo Wi-Fi** do computador e desligue os dados móveis.
2. Abra a **câmera** e aponte para o **QR Code** do painel, ou abra o **Chrome** (Android) / **Safari** (iPhone) e digite o link do painel (começa com `http://`, sem "s"), por exemplo `http://192.168.0.15:8080/#recepcao`.
3. Digite a **senha da recepção**. O celular fica lembrado.
4. Para virar "aplicativo":
   - **Android (Chrome):** menu **⋮** › **Adicionar à tela inicial**.
   - **iPhone (Safari):** **Compartilhar** › **Adicionar à Tela de Início**.
5. O ponto verde **"Ao vivo"** no topo mostra que o celular está conectado.
6. Depois de escolher o **culto e a data**, eles ficam **travados** (cadeado verde) e a tela desce para o campo do nome. Para trocar, toque no **lápis**.
   - O cartão **Visitantes cadastrados** abre e fecha como uma pasta (toque no título). Fechado, o foco fica no cadastro.
   - Depois de **Copiar relatório**, aparece **Compartilhar relatório** (aviãozinho) para mandar pelo WhatsApp, e-mail etc.
7. Quando terminar de cadastrar os visitantes, toque em **Marcar como finalizado** (no cartão "Visitantes cadastrados"). O botão é discreto; depois de marcado fica todo verde (tocar de novo reabre). Só a recepção marca; o Studio apenas mostra se finalizou.
8. Em seguida aparece a pergunta **Zerar a lista para a próxima recepção?**
   - **Zerar lista**: os nomes saem da tela do celular, mas **não são apagados**. Eles continuam na aba **Projeção** (num bloco "✓ Recepção finalizada às HH:MM") e no Studio.
   - Na próxima recepção, os nomes novos aparecem **separados** dos antigos (bloco "Recepção atual"), e os slides ligados à recepção passam a mostrar só os novos.
   - Na aba Projeção, **Qual recepção mostrar** escolhe: todas, a atual ou uma finalizada (com o horário).
   - No Studio, o botão **Recepção** (ou **Pegar nomes**) lista cada recepção com **culto, dia, data, horário** e se está **em andamento** ou **finalizada** — escolha qual trazer para o slide.
   - Na aba Projeção, **Apagar nomes das recepções finalizadas** apaga só os antigos; **Zerar lista inteira** (só no computador) apaga tudo daquela lista.

### Chat Studio ↔ Recepção
- O mesmo **botão verde redondo** (canto de baixo, à direita) no Studio e nos celulares da recepção. Só texto, estilo WhatsApp.
- O **número vermelho no balão** mostra quantas mensagens novas chegaram do outro lado.
- As mensagens ficam **7 dias** e somem sozinhas. Ninguém apaga, só o **administrador** (Ajustes › Chat Studio ↔ Recepção).

### D. Situação da recepção (no celular e no topo do Studio)

| Cor | Significa |
|---|---|
| 🟡 **Amarelo, pulsando — Recepção servindo** | há celular com a recepção aberta, cadastrando |
| 🟢 **Verde — Recepção finalizada** | a equipe tocou em **Recepção finalizada** |
| 🔴 **Vermelho — Recepção inativa** | nenhum celular com a recepção aberta (fechou o app ou perdeu o Wi-Fi) |

- Se cadastrarem mais alguém depois de finalizar, volta sozinho para **servindo**.
- No painel **Nomes** do Studio, uma linha colorida diz se já dá para pegar os nomes: **verde = pode pegar** (botão **Pegar nomes**), amarelo = ainda cadastrando, vermelho = recepção inativa. O botão **Recepção** das ferramentas também ganha um pontinho com a mesma cor.
- **Quem está conectado:** no Studio, o botão **Conectado · N celulares** (no topo) abre a lista: este computador (nome e IP), a tela de projeção e cada celular ligado (modelo ou nome dado, IP e há quanto tempo). No celular, o topo mostra **Conectado · NOME-DO-COMPUTADOR**, e o cartão da recepção mostra o computador e o nome deste celular (**renomear** para algo como "Celular da Ana").

> Se o link parar de abrir (o roteador pode trocar o número do computador), abra o `INICIAR.bat` e use o link/QR Code novo do painel. O link também fica salvo em `ENDERECO-DOS-CELULARES.txt`.

---

## Culto e listas

- No topo da Recepção aparecem **Culto** e **Data**. O sistema **marca sozinho** pelo dia da semana e o horário do aparelho (celular ou PC), conforme a lista de cultos dos Ajustes. Ex.: domingo às 16h marca o culto de domingo das 18h.
- **Cada culto tem a sua lista de visitantes**, separada por data.
- Para outro culto ou outro dia, é só trocar no seletor. A escolha manual vale até o fim do dia; **Voltar ao automático** desfaz.
- **Evento:** escolha "Evento (escrever o nome)" e escreva o nome (ex.: *Conferência de Jovens*). Ele vira uma lista própria. Nomes de eventos recentes aparecem como sugestão.
- A **Projeção** acompanha sozinha a lista que recebeu o cadastro mais recente hoje (inclusive eventos). Também dá para escolher a lista manualmente.
- **Zerar lista:** botão vermelho embaixo da lista (na Recepção e na Projeção do computador). Pede confirmação e apaga **só a lista exibida**. As outras continuam.

## Como cadastrar

| Campo | Regra |
|---|---|
| **Visitante anônimo** | Quando ligado, não pede nome. Conta na lista da recepção como "Nome não informado", mas **não aparece na projeção** |
| **Nome completo** | Obrigatório, a não ser que seja anônimo |
| **Idade** | Opcional. Marca sozinho: **18 anos ou mais = Adulto**, abaixo = **Criança** |
| **Classificação** | Opcional. Pode trocar no botão; tocar de novo desmarca |
| **Telefone** | Opcional, com máscara (81) 98765-4321 |

**Copiar relatório** (acima da lista da recepção) copia todos os visitantes da lista, com o culto, a data e cada pergunta com a resposta, pronto para o WhatsApp.

---

## Ajustes do administrador (`AJUSTES-ADMINISTRADOR.bat`)

Por segurança, os Ajustes **só abrem no computador da projeção**. Nos celulares a aba nem aparece.

| Ajuste | O que faz |
|---|---|
| Título | Muda o nome no topo de todas as telas, na hora |
| Apagar cadastros após (dias) | Prazo da exclusão automática (padrão 7). Vale para todas as listas |
| Adulto a partir de (anos) | Idade em que o sistema marca "Adulto" sozinho (padrão 18) |
| **Cultos** | Nome, dia da semana e horário de cada culto. Os celulares atualizam na hora |
| Senha da recepção | Troca a senha e, se marcado, desconecta todos os celulares |
| Senha de administrador | Troca a senha dos Ajustes (pede a senha atual) |
| Baixar planilha | Todos os cadastros em CSV (abre no Excel), com data e culto/evento |
| Apagar tudo | Remove todas as listas (pede para digitar APAGAR) |

**Esqueceu a senha de administrador?** Dê dois cliques em `REDEFINIR-SENHA-ADM.bat` e confirme com **S**. Os nomes, as listas e a senha da recepção continuam. Depois, abra o `AJUSTES-ADMINISTRADOR.bat` e crie outra.

---


---

## NÃO ESTÁ ABRINDO? Siga nesta ordem

1. **Extraia o zip.** Abrir o `.bat` de dentro do zip não funciona. Clique com o botão direito em `boas-vindas-local.zip` › **Extrair tudo…** › **Extrair**, e use a pasta que abrir.
2. **Python instalado?** Ao clicar no `INICIAR.bat`, se aparecer "O Python não está instalado", instale em python.org marcando **"Add Python to PATH"**.
3. **Espere 5 segundos** depois do clique. A Operação (ou o painel) abre no navegador.
4. Se não abrir, digite no navegador do computador: **`http://127.0.0.1:8080/operacao.html`** (ou `/painel.html`).
5. Ainda nada? Dê dois cliques em **`DIAGNOSTICO.bat`**. Ele abre uma janela que mostra o erro. Tire uma foto dela.
6. **O painel abre, mas o celular não:** dê dois cliques em **`LIBERAR-CELULARES.bat`** e aceite o pedido de administrador. Confira se o celular está no **mesmo Wi-Fi**, com dados móveis desligados.

## Problemas comuns

| Sintoma | Solução |
|---|---|
| Clicou no `.bat` e aparece "Python não está instalado" | Instale o Python marcando "Add Python to PATH" (o site abre sozinho). |
| Clicou no `.bat` e nada abriu | Veja a seção "Não está abrindo?" acima. |
| Aviso "As portas … estão sendo usadas" | Outros programas usam as portas. Troque `porta` no `config.ini`. (Se só a 8080 estiver ocupada, o sistema usa a próxima livre sozinho; o endereço certo fica em `ENDERECO-DOS-CELULARES.txt`.) |
| Celular não abre o link | Mesmo Wi-Fi, sem dados móveis, e rode o `LIBERAR-CELULARES.bat` uma vez. |
| Wi-Fi de visitantes não conecta | Alguns roteadores isolam os aparelhos dessa rede. Use a mesma rede do computador. |
| Marcou o culto errado | Troque no seletor "Culto" ou confira dias/horários em Ajustes › Cultos. Confira também se a data/hora do celular está certa. |
| Esqueci a senha da recepção | Troque nos Ajustes, com a senha de administrador. |

### Extensões (IDM etc.) aparecendo por cima
- **Desde a 2.0.13**, a tela de projeção esconde os vídeos do IDM: na camada (aplicativo) o vídeo é lido **direto do disco**, sem passar pela rede; no modo navegador o endereço não tem `.mp4` e a resposta não tem "cara" de vídeo. Assim o IDM não reconhece o vídeo e não mostra o painel "Baixar este vídeo". Se algum programa ainda injetar um botão na página, ele é removido na hora.
- A **tela de projeção** (camada ou navegador) abre **sem nenhuma extensão**: bloqueadores e tradutores não aparecem nela.
- Se mesmo assim o painel do IDM aparecer (versões antigas do IDM desenham por cima de qualquer janela): no IDM, **Opções › Geral › Personalizar o painel do IDM nos navegadores (Editar…) › Limpar tudo › OK**, depois **Tarefas › Sair** do IDM e abra de novo.
- O **Painel** e o **Studio** abertos pelo `INICIAR_SISTEMA.bat` abrem numa **janela própria do Chrome/Edge, sem extensões** (perfil separado em `dados\perfil-sistema`). Para voltar ao navegador normal, mude `abrir_sem_extensoes = nao` no `config.ini`.
- Se você abrir o Studio por conta própria no seu navegador de sempre, o IDM pode aparecer. Para tirar só nesses endereços: no IDM, **Opções › Geral › Personalizar o painel do IDM nos navegadores (Editar…)** e adicione `127.0.0.1`, `localhost` e o IP do computador na lista de sites onde o painel **não** aparece.

### Problemas na Studio de Projeção NT

- **Vídeos e animações pesados:** o sistema libera cada vídeo assim que ele sai da tela e nunca deixa mais de dois vídeos ao mesmo tempo no mesmo palco. No modo **ida e volta** sem a cópia invertida (sem o ffmpeg), se o computador não der conta de voltar quadro a quadro, o vídeo passa a repetir do início em vez de travar. Para a volta sempre lisa, coloque o `ffmpeg.exe` na pasta `ferramentas`.

| Sintoma | Solução |
|---|---|
| Aparece "Camada de projeção não instalada" | Instale o Node.js LTS, abra o `INICIAR_SISTEMA.bat` com internet e clique em **Instalar camada de projeção** (⚙ Configurações › Tela de projeção). Detalhes em `dados\instalacao-camada.log`. |
| Os nomes aparecem na tela errada | **⚙ Configurações › Tela de projeção › Identificar** e clique no monitor certo. Confira o **Windows + P › Estender**. |
| Só há um monitor na lista | O projetor está desligado ou o Windows + P está em "Duplicar"/"Somente tela do PC". Use **Estender** e clique em **Atualizar**. |
| A projeção ficou **preta** em vez de transparente | Placa de vídeo antiga: no `config.ini`, `desativar_aceleracao_grafica = sim`, e clique em **Reabrir tela** (F9). |
| Outro programa ficou por cima dos nomes | Clique em **Reabrir tela** (F9). A camada também retoma o topo sozinha a cada 2 segundos. |
| O vídeo não toca / aparece "⚠ converter" | Coloque o `ffmpeg.exe` na pasta `ferramentas` e use o botão de converter no vídeo. |
| Abriu no navegador errado | **Ajustes › Navegador de inicialização**. Se o escolhido for desinstalado, o sistema abre no padrão e avisa. |
| A fonte instalada não aparece | Na lista de fontes, clique no botão de atualizar (↻). |

## Arquivos

```
boas-vindas-local/
├── INICIAR_SISTEMA.bat          Liga e abre a Operação da Studio de Projeção NT (sem CMD)
├── ENCERRAR_SISTEMA.bat         Desliga tudo
├── INICIAR.bat · AJUSTES-ADMINISTRADOR.bat · DIAGNOSTICO.bat · LIBERAR-CELULARES.bat · REDEFINIR-SENHA-ADM.bat
├── config.ini                   Porta, acesso (rede/local), instalação da camada, aceleração gráfica
├── servidor.py                  Servidor local (recepção, tempo real, painel, projeção)
├── nucleo/                      Projeção: estado, comandos, vídeos, monitores, fontes, navegadores
├── camada-projecao/             Camada nativa (Electron): janela transparente sobre outros programas
├── operacao.html                TELA 1 — Operação (controles, slides, nomes, aparência, prévia)
├── projecao.html                TELA 2 — Projeção (só o conteúdo final)
├── index.html · painel.html     Recepção (celulares), aba Projeção antiga, Ajustes e Painel
├── css/  js/operacao/  js/tela/ Estilos e scripts (js/tela/render.js desenha a projeção e a prévia)
├── assets/images/               logo.png (igreja) e logo-multimidia.png (multimídia)
├── ferramentas/                 Mensagens de inicialização e (opcional) ffmpeg.exe
├── biblioteca/midia/            Vídeos e imagens importados
└── dados/                       Criada ao ligar: projecao.json, biblioteca.json, backups, visitantes.db, registro.log
```

## Atualizar de uma versão anterior

1. Desligue o sistema (**ENCERRAR_SISTEMA.bat** ou **Painel › Desligar sistema**).
2. Copie os arquivos novos por cima dos antigos, **mantendo as pastas `dados` e `biblioteca`**.
3. Abra o `INICIAR_SISTEMA.bat`.
