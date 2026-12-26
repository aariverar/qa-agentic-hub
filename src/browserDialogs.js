// Responde automáticamente los cuadros de confirmación de la interfaz en las pruebas de navegador.
export async function autoAnswerDialogs(page) {
  await page.addInitScript(() => {
    window.__dialogs = [];
    window.__rejectNext = false;
    new MutationObserver(() => {
      const dialog = document.querySelector('.confirm-dialog:not([data-answered])');
      if (!dialog) return;
      dialog.setAttribute('data-answered', 'true');
      window.__dialogs.push(dialog.innerText);
      const reject = window.__rejectNext;
      window.__rejectNext = false;
      setTimeout(() => dialog.querySelector(reject ? '.analyst-button--secondary' : '.confirm-dialog__confirm').click(), 0);
    }).observe(document, { childList: true, subtree: true });
  });
  return {
    messages: () => page.evaluate(() => window.__dialogs),
    rejectNext: () => page.evaluate(() => { window.__rejectNext = true; }),
  };
}
