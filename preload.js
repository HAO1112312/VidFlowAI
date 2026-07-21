const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s) => ipcRenderer.invoke('settings:save', s),
  testKey: (p) => ipcRenderer.invoke('gemini:test', p),

  onGeminiWait: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('gemini:wait', fn);
    return () => ipcRenderer.removeListener('gemini:wait', fn);
  },
  listNiches: () => ipcRenderer.invoke('niches:list'),
  saveProject: (d) => ipcRenderer.invoke('project:save', d),
  loadProject: () => ipcRenderer.invoke('project:load'),
  loadProjectFolder: (f) => ipcRenderer.invoke('project:loadFolder', f),
  generateScript: (p) => ipcRenderer.invoke('script:generate', p),
  generatePrompts: (p) => ipcRenderer.invoke('prompts:generate', p),
  generateThumbnails: (p) => ipcRenderer.invoke('thumbnail:generate', p),
  generateSeo: (p) => ipcRenderer.invoke('seo:generate', p),
  generateImage: (p) => ipcRenderer.invoke('image:generate', p),

  chooseFolder: () => ipcRenderer.invoke('dialog:chooseFolder'),
  ensureDir: (d) => ipcRenderer.invoke('file:ensureDir', d),
  saveImage: (p) => ipcRenderer.invoke('file:saveImage', p),
  saveText: (p) => ipcRenderer.invoke('file:saveText', p),
  openFolder: (d) => ipcRenderer.invoke('shell:openFolder', d),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  copyText: (t) => ipcRenderer.invoke('clipboard:write', t),

  vbHealth: () => ipcRenderer.invoke('vb:health'),
  vbProfiles: () => ipcRenderer.invoke('vb:profiles'),
  vbPresets: (engine) => ipcRenderer.invoke('vb:presets', engine),
  vbGenerate: (p) => ipcRenderer.invoke('vb:generate', p),
  vbCudaStatus: () => ipcRenderer.invoke('vb:cudaStatus'),
  vbCudaDownload: () => ipcRenderer.invoke('vb:cudaDownload'),
  vbCudaProgress: () => ipcRenderer.invoke('vb:cudaProgress'),
  vbCudaDisable: () => ipcRenderer.invoke('vb:cudaDisable'),
  saveAudio: (p) => ipcRenderer.invoke('file:saveAudio', p),
  onVbProgress: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('vb:progress', fn);
    return () => ipcRenderer.removeListener('vb:progress', fn);
  },

  listImages: (folder) => ipcRenderer.invoke('fs:listImages', folder),
  assembleVideo: (p) => ipcRenderer.invoke('video:assemble', p),
  onVideoProgress: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('video:progress', fn);
    return () => ipcRenderer.removeListener('video:progress', fn);
  },

  // Tự động hoá Google Flow (Playwright)
  flowLaunch: (opts) => ipcRenderer.invoke('browser:launch', opts),
  flowStatus: () => ipcRenderer.invoke('browser:status'),
  flowProbe: () => ipcRenderer.invoke('browser:probe'),
  flowClose: () => ipcRenderer.invoke('browser:close'),
  flowStop: () => ipcRenderer.invoke('browser:stop'),
  flowAutoGenerate: (p) => ipcRenderer.invoke('browser:autoGenerate', p),
  flowAutoRun: (p) => ipcRenderer.invoke('browser:autoRun', p),
  randomTopic: (p) => ipcRenderer.invoke('topic:random', p),
  randomVoice: (p) => ipcRenderer.invoke('voice:random', p),
  onFlowProgress: (cb) => {
    const fn = (_e, data) => cb(data);
    ipcRenderer.on('browser:progress', fn);
    return () => ipcRenderer.removeListener('browser:progress', fn);
  },
});
