/** Personas de la versión de prueba (todas con la misma contraseña) */
export const DEMO_PASSWORD = 'demo1234'
export const DEMO_USERS = [
  { email: 'gerencia@demo.es', name: 'Maribel', role: 'admin', manager: true, centers: ['seg', 'vel'], what: 'Gerencia: ve las dos clínicas' },
  { email: 'nati@demo.es', name: 'Nati', role: 'admin', centers: ['seg'], what: 'Administración de Viladecans' },
  { email: 'leti@demo.es', name: 'Leti', role: 'recepcion', centers: ['seg'], what: 'Recepción de Viladecans' },
  { email: 'laia@demo.es', name: 'Laia', role: 'profesional', centers: ['seg'], what: 'Esteticista de Viladecans' },
  { email: 'judit@demo.es', name: 'Judit', role: 'profesional', centers: ['seg'], what: 'Esteticista de Viladecans' },
  { email: 'dra.sara@demo.es', name: 'Dra. Sara Puig', role: 'profesional', centers: ['seg', 'vel'], what: 'Médica en las dos clínicas' },
  { email: 'anna@demo.es', name: 'Anna', role: 'admin', centers: ['vel'], what: 'Administración de Sant Celoni' },
  { email: 'marta@demo.es', name: 'Marta', role: 'recepcion', centers: ['vel'], what: 'Recepción de Sant Celoni' },
  { email: 'clara@demo.es', name: 'Clara', role: 'profesional', centers: ['vel'], what: 'Esteticista de Sant Celoni' },
]
