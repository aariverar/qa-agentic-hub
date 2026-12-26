import React from 'react';
import AutomationEngineerWorkspace from './automation/AutomationEngineerWorkspace.jsx';
import ExecutorWorkspace from './automation/ExecutorWorkspace.jsx';

// Cada agente tiene su propia pantalla (src/automation): Automation Engineer prepara y aprueba cambios al framework;
// Test Executor ejecuta, depura y muestra las evidencias.
export default function AutomationWorkspace({ kind, ...props }) {
  return kind === 'executor' ? <ExecutorWorkspace {...props} /> : <AutomationEngineerWorkspace {...props} />;
}
