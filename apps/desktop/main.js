// Processo principal do Electron: abre o frontend compartilhado numa janela nativa
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');

function criarJanela() {
    const janela = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 360,
        title: 'Queimadas e PM2.5',
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    janela.loadFile(path.join(__dirname, 'web', 'index.html'));

    // Links externos (ex.: atribuição do mapa) abrem no navegador, não dentro do app
    janela.webContents.setWindowOpenHandler(({ url }) => {
        shell.openExternal(url);
        return { action: 'deny' };
    });
}

app.whenReady().then(() => {
    criarJanela();
    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) criarJanela();
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});
