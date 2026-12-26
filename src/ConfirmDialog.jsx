import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

const ConfirmContext = createContext(null);

const icons = {
  default: <path d="M12 8v5m0 3.5h.01M12 3a9 9 0 100 18 9 9 0 000-18z" />,
  warning: <path d="M12 9v4m0 3.5h.01M10.3 4.3L2.8 17.5A2 2 0 004.5 20.5h15a2 2 0 001.7-3L13.7 4.3a2 2 0 00-3.4 0z" />,
  danger: <path d="M4 7h16M10 11v5m4-5v5M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />,
};

function ConfirmDialog({ title = 'Confirma la acción', message, details = [], confirmLabel = 'Continuar', cancelLabel = 'Cancelar', tone = 'default', onClose }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef(null);
  const cancel = useRef(null);
  const confirm = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    // Las acciones destructivas empiezan en «Cancelar» para evitar un Enter accidental.
    (tone === 'danger' ? cancel : confirm).current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, [tone]);

  function keyDown(event) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose(false);
    } else if (event.key === 'Tab') {
      const items = [cancel.current, confirm.current].filter(Boolean);
      const index = items.indexOf(document.activeElement);
      const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : (index === items.length - 1 ? 0 : index + 1);
      event.preventDefault();
      items[next]?.focus();
    }
  }

  const lines = (Array.isArray(message) ? message : [message]).filter(Boolean);
  return (
    <div className="confirm-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(false); }}>
      <div className={`confirm-dialog confirm-dialog--${tone}`} role="alertdialog" aria-modal="true" aria-labelledby={titleId}
        aria-describedby={descriptionId} ref={dialog} onKeyDown={keyDown}>
        <div className="confirm-dialog__header">
          <span className="confirm-dialog__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[tone] ?? icons.default}</svg>
          </span>
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="confirm-dialog__body" id={descriptionId}>
          {lines.map((line, index) => <p key={index}>{line}</p>)}
          {details.length > 0 && <ul>{details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
        </div>
        <div className="confirm-dialog__actions">
          <button type="button" className="analyst-button analyst-button--secondary" ref={cancel} onClick={() => onClose(false)}>{cancelLabel}</button>
          <button type="button" className={`analyst-button confirm-dialog__confirm confirm-dialog__confirm--${tone}`} ref={confirm} onClick={() => onClose(true)}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((options) => new Promise((resolve) => {
    resolver.current?.(false);
    resolver.current = resolve;
    setRequest(typeof options === 'string' ? { message: options } : options);
  }), []);

  const close = useCallback((value) => {
    resolver.current?.(value);
    resolver.current = null;
    setRequest(null);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && <ConfirmDialog {...request} onClose={close} />}
    </ConfirmContext.Provider>
  );
}

// Sin proveedor (por ejemplo en pruebas aisladas) se usa el cuadro nativo del navegador.
const nativeConfirm = (options) => {
  const { title, message, details = [] } = typeof options === 'string' ? { message: options } : options;
  return Promise.resolve(window.confirm([title, ...[].concat(message ?? []), ...details].filter(Boolean).join('\n')));
};

export function useConfirm() {
  return useContext(ConfirmContext) ?? nativeConfirm;
}
