// What the organiser's page may ask of the desktop shell: only printing (as a PDF, opened in the
// PDF viewer). The page checks for it and falls back to the browser's own print when it is absent.
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('courtFlowDesktop', {
  print: (name: string) => ipcRenderer.invoke('court-flow:print', name),
});
