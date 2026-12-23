const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
app.setPath('userData', process.env.AUDIT_USER_DATA);
app.whenReady().then(async () => {
  const t0 = Date.now();
  const win = new BrowserWindow({
    width: 1366, height: 768, show: false,
    webPreferences: {
      preload: path.resolve('desktop/electron/preload.cjs'),
      contextIsolation: true, nodeIntegration: false
    }
  });
  await win.loadFile(path.resolve('desktop/dist/index.html'));
  await new Promise(r => setTimeout(r, 1200));
  const loadMs = Date.now() - t0;
  const metrics = await win.webContents.executeJavaScript(`(() => {
    const html = document.documentElement;
    const body = document.body;
    const navButtons = Array.from(document.querySelectorAll('.nav-btn')).map(el => el.textContent.trim());
    const overflowX = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const h1 = document.querySelector('h1,h2')?.textContent?.trim() || '';
    const focused = document.activeElement?.tagName;
    const appShell = document.querySelector('.app-shell');
    const shellStyle = appShell ? getComputedStyle(appShell).gridTemplateColumns : '';
    return { innerW: window.innerWidth, innerH: window.innerHeight, scrollW: html.scrollWidth, clientW: html.clientWidth, overflowX, navButtons, h1, shellStyle, focused };
  })()`);
  const png1366 = await win.webContents.capturePage();
  fs.writeFileSync('audit/baseline/desktop_1366x768.png', png1366.toPNG());

  win.setSize(780, 560);
  await new Promise(r => setTimeout(r, 500));
  const narrowMetrics = await win.webContents.executeJavaScript(`(() => {
    const html = document.documentElement;
    const panes = Array.from(document.querySelectorAll('.notes-list-pane, .editor-pane, .sidebar')).map(el => ({
      cls: el.className,
      rect: el.getBoundingClientRect().toJSON()
    }));
    return { innerW: window.innerWidth, innerH: window.innerHeight, scrollW: html.scrollWidth, clientW: html.clientWidth, overflowX: html.scrollWidth > html.clientWidth, panes };
  })()`);
  const png780 = await win.webContents.capturePage();
  fs.writeFileSync('audit/baseline/desktop_780x560.png', png780.toPNG());
  const mem = process.memoryUsage();
  console.log(JSON.stringify({ loadMs, memRssMB: +(mem.rss / 1048576).toFixed(1), metrics, narrowMetrics }, null, 2));
  app.exit(0);
});
