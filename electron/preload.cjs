const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    checkForUpdate: () => ipcRenderer.invoke('check-update'),
    downloadAndApplyUpdate: () => ipcRenderer.invoke('download-apply-update'),
    openExternal: (url) => ipcRenderer.invoke('open-external', url),
    onDownloadProgress: (cb) => {
        const handler = (_event, data) => cb(data);
        ipcRenderer.on('download-progress', handler);
        return () => ipcRenderer.removeListener('download-progress', handler);
    },
    onUpdateError: (cb) => {
        const handler = (_event, message) => cb(message);
        ipcRenderer.on('update-error', handler);
        return () => ipcRenderer.removeListener('update-error', handler);
    },
    takePendingFiles: () => ipcRenderer.invoke('take-pending-files'),
    onOpenFiles: (cb) => {
        const handler = (_event, files) => cb(files);
        ipcRenderer.on('open-files', handler);
        return () => ipcRenderer.removeListener('open-files', handler);
    },
    figureToPdf: (figure) => ipcRenderer.invoke('figure-to-pdf', figure),
    getPlatform: () => ipcRenderer.invoke('get-platform'),
    quitApp: () => ipcRenderer.invoke('quit-app'),
});
