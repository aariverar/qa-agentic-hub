import React from 'react';
import { useCan, useSessionInfo } from './session.js';

// Aviso cuando el rol de la persona conectada no puede ejecutar el agente (el servidor igual lo impediría).
export default function RoleNotice({ capability, agent }) {
  const can = useCan();
  const session = useSessionInfo();
  if (!session?.me || can(capability)) return null;
  return <p className="role-notice" role="status">Tu rol ({session.me.user.roleLabel}) puede consultar {agent}, pero no ejecutarlo. Pide a un administrador que te asigne el rol adecuado.</p>;
}
