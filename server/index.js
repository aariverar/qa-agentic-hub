import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { askAnalyst } from './analyst.js';
import { askDesigner } from './designer.js';
import { askIntelligence } from './intelligence.js';
import { DocumentStore } from './documents.js';
import { ActivityStore } from './activityStore.js';
import { AuditLog } from './auditLog.js';
import { AuthStore } from './authStore.js';
import { createGithubAuth } from './githubAuth.js';
import { principalActor } from './http/principal.js';
import { CheckpointStore } from './checkpointStore.js';
import { SkillStore } from './skills.js';
import { TraceStore } from './traceStore.js';
import { askAutomation, askFrameworkReview } from './automation.js';
import { AgentRuntime } from './agentRuntime.js';
import { createCritic } from './critic.js';
import { loadEnvFile, resolveConfig } from './config.js';

loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const config = resolveConfig();
const dataDirectory = config.dataDirectory;
const accessToken = config.accessToken || randomBytes(24).toString('base64url');
const store = new DocumentStore(path.join(dataDirectory, 'documents'));
await store.initialize();
const activityStore = new ActivityStore(dataDirectory);
await activityStore.initialize();
// La auditoría registra a la persona de cada solicitud (usuario de GitHub o propietario local), no solo la cuenta de Windows.
const audit = new AuditLog(dataDirectory, { actor: principalActor });
await audit.initialize();
// Usuarios, roles y sesiones. El Client ID de GitHub puede venir de QA_HUB_GITHUB_CLIENT_ID o de la pantalla de Administración.
const authStore = new AuthStore(dataDirectory);
await authStore.initialize();
const github = createGithubAuth({ getClientId: () => process.env.QA_HUB_GITHUB_CLIENT_ID || authStore.githubClientId() });
const checkpoints = new CheckpointStore(path.join(dataDirectory, 'checkpoints'));
await checkpoints.initialize();
const traceStore = new TraceStore(dataDirectory);
await traceStore.initialize();
// Skills: de GitHub (.github/skills de cada repositorio de agente), con copia local y la incluida en el hub como respaldo.
// QA_HUB_SKILLS=off las desactiva; QA_HUB_SKILLS_SOURCE=bundled evita consultar GitHub; QA_HUB_SKILLS_REF fija una rama, etiqueta o commit.
const skillStore = process.env.QA_HUB_SKILLS === 'off' ? undefined : new SkillStore({
  directory: path.join(dataDirectory, 'skills-cache'),
  bundledDirectory: fileURLToPath(new URL('../skills', import.meta.url)),
  localDirectory: path.join(dataDirectory, 'skills-local'),
  mode: process.env.QA_HUB_SKILLS_SOURCE === 'bundled' ? 'bundled' : 'remote',
  ref: process.env.QA_HUB_SKILLS_REF || null,
});
const runtime = new AgentRuntime({ skills: skillStore });

const app = createApp({
  store,
  activityStore,
  audit,
  checkpoints,
  traceStore,
  runtime,
  authStore,
  github,
  askCritic: createCritic({ runtime }),
  reportDirectory: path.join(dataDirectory, 'reports'),
  askAgent: askAnalyst,
  askDesigner,
  askIntelligence,
  askAutomation,
  askFrameworkReview,
  frameworkDirectory: config.frameworkDirectory,
  accessToken,
});
app.listen(config.port, '127.0.0.1', () => {
  console.log(`Servidor de agentes disponible en http://127.0.0.1:${config.port}`);
  if (!config.accessToken) {
    console.log(`Código de acceso para esta sesión: ${accessToken}`);
  }
});
