export function summarizeAutomationChanges(changes) {
  const isFile = (change) => change.tipo === 'texto' || change.tipo === 'eliminar';
  const groups = [
    { label: 'Feature', matches: (change) => isFile(change) && /^src\\test\\features\\(?:[^\\]+\\)*[^\\]+\.feature$/i.test(change.ruta) },
    { label: 'Steps', matches: (change) => isFile(change) && /^src\\test\\features\\steps\\(?:[^\\]+\\)*[^\\]+\.py$/i.test(change.ruta) },
    { label: 'Pages', matches: (change) => isFile(change) && /^src\\test\\pages\\(?!Objects\\)(?:[^\\]+\\)*[^\\]+\.py$/i.test(change.ruta) },
    { label: 'Objects', matches: (change) => isFile(change) && /^src\\test\\pages\\Objects\\(?:[^\\]+\\)*[^\\]+\.py$/i.test(change.ruta) },
    { label: 'Soporte', matches: (change) => isFile(change) && /^src\\test\\(?:library\\(?:[^\\]+\\)*[^\\]+|features\\environment)\.py$/i.test(change.ruta) },
    { label: 'Excel', matches: (change) => change.tipo === 'excel' },
  ];
  return groups.map(({ label, matches }) => ({ label, changes: changes.filter(matches) }));
}
