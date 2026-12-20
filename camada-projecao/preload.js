// =====================================================================
//  preload.js — ponte segura entre a página de projeção e a camada.
//  A página só consegue avisar se há algo para mostrar (a janela
//  aparece/some sozinha) e se está pronta. Nada além disso.
// =====================================================================

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('camada', {
  /** true = há nomes ou fundo na tela; false = tudo limpo (a janela se esconde). */
  conteudo: (tem) => ipcRenderer.send('conteudo', Boolean(tem)),
  pronto: () => ipcRenderer.send('pronto'),
  /** Recebe { modoJanela, marcacao } quando a camada muda entre tela cheia e janela de teste. */
  aoMudarJanela: (fn) => ipcRenderer.on('janela', (_e, dados) => fn(dados)),
  /** Vídeos e imagens da biblioteca abrem direto do disco (sem rede: o IDM não vê nem aparece por cima). */
  midia: 'ntmidia',
});
