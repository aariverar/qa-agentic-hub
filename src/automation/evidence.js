import { request } from '../api.js';

// Abre el informe HTML en una pestaña aislada o descarga PDF y video de una ejecución del Test Executor.
export async function openEvidence({ file, executionId, token }) {
  let reportWindow = null;
  try {
    if (file.kind === 'html') {
      reportWindow = window.open('', '_blank');
      if (!reportWindow) throw new Error('El navegador bloqueó la nueva pestaña. Permite ventanas emergentes e inténtalo de nuevo.');
      reportWindow.opener = null;
      reportWindow.document.title = 'Cargando informe…';
      reportWindow.document.body.textContent = 'Cargando informe y evidencias…';
      const { openReport } = await import('../reportViewer.js');
      await openReport(reportWindow, executionId, token);
    } else {
      const response = await request(`/api/executor/web/runs/${executionId}/evidence/${file.id}`, token);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  } catch (failure) {
    if (reportWindow && !reportWindow.closed) reportWindow.close();
    throw failure;
  }
}

export function downloadTextFile(file) {
  const url = URL.createObjectURL(new Blob([file.contenido], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.nombre;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
