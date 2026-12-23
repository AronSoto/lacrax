// What the backend answers in the screenshots. The texts are in Spanish, like the interface
const MINUTE = 60000;
const now = Date.now();

const task = (id, project, title, status, branch, model, minutes, counts, decision = null) => ({
  id,
  project,
  title,
  status,
  branch: `lacrax/${branch}`,
  model: 'opus',
  actual_model: model,
  added: counts[0],
  removed: counts[1],
  tokens: counts[2],
  decision,
  effort: '',
  permissions: 'default',
  folder: '',
  created_at: now - (minutes + 75) * MINUTE,
  since: now - minutes * MINUTE,
});
const OPUS = 'claude-opus-5-6';
const SONNET = 'claude-sonnet-5-6';
const HAIKU = 'claude-haiku-5-5';

const permission = {
  id: 's',
  tool: 'Bash',
  title: 'Solicita ejecutar un comando',
  code: 'npm run migrate -- --env local',
  detail: 'Aplica la migración 014 en la base local',
  command: 'npm run migrate -- --env local',
};
const question = {
  question: '¿El botón de compra lleva al carrito o directo al pago?',
  options: ['Al carrito', 'Directo al pago'],
};
const review = {
  summary: 'El filtro ya recuerda las fechas al cambiar de página. Agregué una prueba.',
};

const message = (kind, text, verb = '', live = false) => ({
  kind,
  text,
  verb,
  result: '',
  error: false,
  live,
});

export const sampleAnswers = {
  load_state: {
    projects: [
      { id: 'l', name: 'landing', path: '' },
      { id: 'p', name: 'panel-clientes', path: '' },
      { id: 't', name: 'tienda-api', path: '' },
    ],
    tasks: [
      task(
        'a',
        't',
        'Guardar el estado de envío de cada pedido',
        'permission',
        'estado-de-envio',
        OPUS,
        22,
        [9, 0, 0],
        permission,
      ),
      task(
        'b',
        'l',
        'Rehacer la sección de precios',
        'question',
        'precios-nuevos',
        SONNET,
        9,
        [41, 27, 96000],
        question,
      ),
      task(
        'c',
        'p',
        'El filtro de fechas se borra al cambiar de página',
        'review',
        'filtro-de-fechas',
        SONNET,
        4,
        [89, 12, 121000],
        review,
      ),
      task(
        'd',
        'l',
        'Comprimir las fotos de portada',
        'running',
        'fotos-de-portada',
        HAIKU,
        12,
        [0, 0, 0],
      ),
      task(
        'e',
        'p',
        'Exportar clientes a Excel',
        'running',
        'exportar-a-excel',
        OPUS,
        3,
        [0, 0, 0],
      ),
    ],
    settings: {
      theme: 'dark',
      density: 'comfortable',
      model: 'opus',
      effort: '',
      permissions: 'default',
      max_running: 4,
      permission_hours: 24,
      editor: 'code',
      claude: '',
      notify_decision: true,
      notify_done: true,
      notify_error: true,
      check_updates: true,
      sidebar_width: 236,
      details_width: 380,
    },
    allowed: [],
    version: '0.1.0',
    usage: {
      five_hour: 0.34,
      five_hour_resets_at: now / 1000 + 7200,
      weekly: 0.21,
      weekly_resets_at: now / 1000 + 260000,
    },
  },
  claude_info: { path: '', version: '2.1.355', error: '' },
  external_sessions: [],
  conversation: [
    message('user', 'Necesito guardar si un pedido está pendiente, enviado o entregado.'),
    message('action', 'db/esquema.sql', 'Leyó'),
    message('action', 'db/migraciones/014_estado_envio.sql', 'Escribió'),
    message('action', 'src/pedidos/modelo.ts', 'Editó'),
    message('action', 'npm test', 'Ejecutó'),
    message('action', 'npm run migrate -- --env local', 'Ejecutó', true),
  ],
  list_changes: [
    { path: 'db/migraciones/014_estado_envio.sql', added: 6, removed: 0 },
    { path: 'src/pedidos/modelo.ts', added: 3, removed: 0 },
  ],
  file_diff: [],
  list_files: [],
  read_file: '',
};
