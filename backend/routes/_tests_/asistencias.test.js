import request from 'supertest';
import express from 'express';
import nodemailer from 'nodemailer';
import multer from 'multer';
import fs from 'fs';
import router, { describirEstado } from '../asistencias.js';
import pool from '../../db.js';

jest.mock('../../db.js', () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: {
    createTransport: jest.fn(),
  },
}));

jest.mock('fs', () => {
  const actualFs = jest.requireActual('fs');
  return {
    __esModule: true,
    default: {
      ...actualFs,
      mkdirSync: jest.fn(),
      existsSync: jest.fn(),
      unlinkSync: jest.fn(),
    },
    mkdirSync: jest.fn(),
    existsSync: jest.fn(),
    unlinkSync: jest.fn(),
  };
});

jest.mock('multer', () => {
  const state = {
    file: null,
    filterError: null,
  };

  const multerFn = jest.fn((options) => {
    if (options?.storage) {
      if (options.storage.destination) {
        options.storage.destination({}, {}, () => {});
      }
      if (options.storage.filename) {
        options.storage.filename({}, { originalname: 'soporte (1).pdf' }, () => {});
        options.storage.filename({}, { originalname: 'archivo_sin_ext' }, () => {});
      }
    }
    if (typeof options?.fileFilter === 'function') {
      options.fileFilter({}, { mimetype: 'application/pdf' }, () => {});
      options.fileFilter({}, { mimetype: 'application/x-msdownload' }, () => {});
    }

    return {
      single: () => (req, _res, next) => {
        if (state.filterError) {
          return next(state.filterError);
        }
        if (state.file) {
          req.file = state.file;
        }
        next();
      },
    };
  });

  multerFn.diskStorage = jest.fn((config) => config);
  multerFn.__state = state;

  return {
    __esModule: true,
    default: multerFn,
  };
});

const app = express();
app.use(express.json());
app.use('/asistencias', router);
app.use((err, _req, res, _next) => {
  res.status(500).json({ error: err.message });
});

describe('Pruebas de Caja Blanca - Asistencias', () => {
  let mockSendMail;

  beforeAll(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterAll(() => {
    console.error.mockRestore();
    console.log.mockRestore();
    console.warn.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    pool.query.mockReset();
    multer.__state.file = null;
    multer.__state.filterError = null;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;

    mockSendMail = jest.fn().mockResolvedValue({ messageId: 'msg-123' });
    nodemailer.createTransport.mockReset();
    nodemailer.createTransport.mockReturnValue({
      sendMail: mockSendMail,
    });
    fs.existsSync.mockReset();
    fs.existsSync.mockReturnValue(false);
    fs.unlinkSync.mockReset();
    fs.unlinkSync.mockImplementation(() => {});
  });

  // ======================================================
  // HELPER describirEstado
  // ======================================================

  test('describirEstado debe cubrir todos los estados y el retorno por defecto', () => {
    expect(describirEstado('P')).toBe('Presente (Asistió)');
    expect(describirEstado('A')).toBe('Ausente (Faltó)');
    expect(describirEstado('T')).toBe('Tarde / Retardo');
    expect(describirEstado('J')).toBe('Justificado');
    expect(describirEstado('OTRO')).toBe('OTRO');
  });

  // ======================================================
  // 1. GET /
  // ======================================================

  test('GET / sin búsqueda debe retornar asistencias paginadas por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([
        [
          {
            id_asistencia: 1,
            fecha: '2026-05-10',
            estado: 'P',
            observaciones: null,
            id_estudiante: 3,
            id_asignatura_curso: 7,
            primer_nombre: 'Ana',
            primer_apellido: 'Pérez',
            numero_documento: '1001',
            id_curso: 2,
            nombre_curso: '701',
            id_asignatura: 4,
            nombre_asignatura: 'Matemáticas',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ total: 1 }]]);

    const res = await request(app).get('/asistencias');

    expect(res.statusCode).toBe(200);
    expect(res.body.asistencias).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      currentPage: 1,
      totalPages: 1,
      totalItems: 1,
      limit: 100,
      hasNextPage: false,
      hasPrevPage: false,
    });
    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE');
  });

  test('GET / con búsqueda, paginación y total nulo/cero debe aplicar filtro WHERE y normalizar total', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: null }]]);

    const res = await request(app).get('/asistencias?page=2&limit=5&search=Ana');

    expect(res.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE');
    expect(pool.query.mock.calls[0][1]).toEqual([
      '%Ana%',
      '%Ana%',
      '%Ana%',
      '%Ana%',
      '%Ana%',
      '%Ana%',
      5,
      5,
    ]);
    expect(res.body.pagination).toEqual({
      currentPage: 2,
      totalPages: 0,
      totalItems: 0,
      limit: 5,
      hasNextPage: false,
      hasPrevPage: true,
    });
  });

  test('GET / debe retornar 500 si falla la consulta', async () => {
    pool.query.mockRejectedValueOnce(new Error('DB error'));

    const res = await request(app).get('/asistencias');

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error al obtener las asistencias.' });
  });

  // ======================================================
  // 2. GET /alertas
  // ======================================================

  test('GET /alertas debe normalizar nombres y contadores numéricos', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_estudiante: 10,
          estudiante: '  Carlos   Andrés   Ríos  ',
          documento: '102030',
          curso: '801',
          inasistencias: '10',
          tardanzas: '2',
          total_registros: '15',
          estado: 'Pérdida',
        },
        {
          id_estudiante: 11,
          estudiante: null,
          documento: '102031',
          curso: '801',
          inasistencias: null,
          tardanzas: undefined,
          total_registros: null,
          estado: 'Exceso',
        },
      ],
    ]);

    const res = await request(app).get('/asistencias/alertas');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual([
      {
        id_estudiante: 10,
        estudiante: 'Carlos Andrés Ríos',
        documento: '102030',
        curso: '801',
        inasistencias: 10,
        tardanzas: 2,
        total_registros: 15,
        estado: 'Pérdida',
      },
      {
        id_estudiante: 11,
        estudiante: '',
        documento: '102031',
        curso: '801',
        inasistencias: 0,
        tardanzas: 0,
        total_registros: 0,
        estado: 'Exceso',
      },
    ]);
  });

  test('GET /alertas debe retornar 500 ante error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Error alertas'));

    const res = await request(app).get('/asistencias/alertas');

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: 'Error al obtener las alertas de inasistencia.',
    });
  });

  // ======================================================
  // 2B. POST /alertas/notificar
  // ======================================================

  test('POST /alertas/notificar debe retornar 400 si no hay alertas ni en body ni en BD', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({});

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'No hay alertas para enviar.' });
  });

  test('POST /alertas/notificar debe consultar BD si no se pasan alertas y enviar correos/notificaciones', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[{ id_docente: 9 }]])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 10,
            estudiante: 'Laura  Méndez',
            documento: '555',
            curso: '901',
            inasistencias: 11,
            tardanzas: 1,
            total_registros: 20,
            estado: 'Pérdida',
          },
          {
            id_estudiante: 12,
            estudiante: 'Pedro Gómez',
            documento: '666',
            curso: '902',
            inasistencias: 6,
            tardanzas: 0,
            total_registros: 14,
            estado: 'Exceso',
          },
          {
            id_estudiante: 0,
            estudiante: 'Inválido',
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 21,
            nombre_acudiente: 'Marta Méndez',
            correo_acudiente: 'marta@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 1 }])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 22,
            nombre_acudiente: 'Luis Gómez',
            correo_acudiente: '',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 2 }]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({ id_usuario: 4 });

    expect(res.statusCode).toBe(200);
    expect(res.body.total_procesadas).toBe(3);
    expect(res.body.correos_enviados).toBe(1);
    expect(res.body.notificaciones_registradas).toBe(2);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  test('POST /alertas/notificar debe cubrir id_usuario resuelto con alertas explícitas y estado Exceso', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[{ id_docente: 7 }]])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 31,
            nombre_acudiente: null,
            correo_acudiente: 'acu1@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 10 }]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({
        id_usuario: 99,
        alertas: [
          {
            id_estudiante: 15,
            estudiante: 'Mateo Ruiz',
            documento: '777',
            curso: '701',
            inasistencias: 6,
            tardanzas: 1,
            total_registros: 12,
            estado: 'Exceso',
          },
        ],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.correos_enviados).toBe(1);
    expect(res.body.notificaciones_registradas).toBe(1);
  });

  test('POST /alertas/notificar debe buscar docente por curso si no hay id_usuario y manejar sin acudiente', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[{ id_docente: 14 }]])
      .mockResolvedValueOnce([[]]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({
        alertas: [
          {
            id_estudiante: 30,
            estudiante: 'Sofía Castro',
            documento: '777',
            curso: '601',
            inasistencias: 5,
            tardanzas: 0,
            total_registros: 10,
            estado: 'Alerta especial',
          },
        ],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.correos_enviados).toBe(0);
    expect(res.body.detalles[0].estadoEnvio).toBe('Sin correo');
  });

  test('POST /alertas/notificar debe marcar "Pendiente correo" si sendMail falla teniendo correoDestino', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';
    mockSendMail.mockRejectedValueOnce(new Error('Fallo SMTP'));

    pool.query
      .mockResolvedValueOnce([[{ id_docente: 14 }]])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 50,
            nombre_acudiente: 'Elena Castro',
            correo_acudiente: 'elena@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 9 }]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({
        alertas: [
          {
            id_estudiante: 30,
            estudiante: 'Sofía Castro',
            documento: '777',
            curso: '601',
            inasistencias: 5,
            tardanzas: 0,
            total_registros: 10,
            estado: 'Exceso',
          },
        ],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.detalles[0].estadoEnvio).toBe('Pendiente correo');
    expect(res.body.notificaciones_registradas).toBe(1);
  });

  test('POST /alertas/notificar debe retornar 500 si ocurre error inesperado', async () => {
    pool.query.mockRejectedValueOnce(new Error('Fallo general'));

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({ id_usuario: 1, alertas: [{ id_estudiante: 1, estudiante: 'X' }] });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: 'Error al enviar las alertas a los acudientes.',
    });
  });

  // ======================================================
  // 3. POST /
  // ======================================================

  test('POST / debe retornar 400 si faltan datos obligatorios', async () => {
    const res = await request(app)
      .post('/asistencias')
      .send({ fecha: '2026-05-10', estado: 'P' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'Faltan datos obligatorios.' });
  });

  test('POST / debe crear asistencia con observaciones null si no se envían y con texto si se envían', async () => {
    pool.query
      .mockResolvedValueOnce([{ insertId: 55 }])
      .mockResolvedValueOnce([{ insertId: 56 }]);

    const res1 = await request(app).post('/asistencias').send({
      fecha: '2026-05-10',
      estado: 'P',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res1.statusCode).toBe(201);
    expect(pool.query.mock.calls[0][1]).toEqual([
      '2026-05-10',
      'P',
      null,
      2,
      4,
    ]);

    const res2 = await request(app).post('/asistencias').send({
      fecha: '2026-05-10',
      estado: 'A',
      observaciones: 'Falta sin aviso',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res2.statusCode).toBe(201);
    expect(pool.query.mock.calls[1][1]).toEqual([
      '2026-05-10',
      'A',
      'Falta sin aviso',
      2,
      4,
    ]);
  });

  test('POST / debe retornar 500 si falla el INSERT', async () => {
    pool.query.mockRejectedValueOnce(new Error('Insert fail'));

    const res = await request(app).post('/asistencias').send({
      fecha: '2026-05-10',
      estado: 'P',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error al registrar la asistencia.' });
  });

  // ======================================================
  // 4. PUT /:id
  // ======================================================

  test('PUT /:id debe retornar 404 si la asistencia no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).put('/asistencias/999').send({
      fecha: '2026-05-10',
      estado: 'A',
      observaciones: 'Falta',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Asistencia no encontrada.' });
  });

  test('PUT /:id debe actualizar la asistencia con observaciones vacías o con texto', async () => {
    pool.query
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res1 = await request(app).put('/asistencias/10').send({
      fecha: '2026-05-10',
      estado: 'J',
      observaciones: '',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res1.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][1]).toEqual([
      '2026-05-10',
      'J',
      null,
      2,
      4,
      '10',
    ]);

    const res2 = await request(app).put('/asistencias/10').send({
      fecha: '2026-05-10',
      estado: 'T',
      observaciones: 'Tráfico',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res2.statusCode).toBe(200);
    expect(pool.query.mock.calls[1][1]).toEqual([
      '2026-05-10',
      'T',
      'Tráfico',
      2,
      4,
      '10',
    ]);
  });

  test('PUT /:id debe retornar 500 ante error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Update fail'));

    const res = await request(app).put('/asistencias/10').send({
      fecha: '2026-05-10',
      estado: 'P',
      id_estudiante: 2,
      id_asignatura_curso: 4,
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error al actualizar la asistencia.' });
  });

  // ======================================================
  // 5. DELETE /:id
  // ======================================================

  test('DELETE /:id debe retornar 404 si no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/asistencias/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Asistencia no encontrada.' });
  });

  test('DELETE /:id debe eliminar exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/asistencias/10');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Asistencia eliminada correctamente.' });
  });

  test('DELETE /:id debe retornar 500 ante error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Delete fail'));

    const res = await request(app).delete('/asistencias/10');

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error al eliminar la asistencia.' });
  });

  // ======================================================
  // 6 & 6B. ESTADÍSTICAS Y DETALLE
  // ======================================================

  test('GET /estadisticas/:id_estudiante debe retornar estadísticas numéricas con o sin mes', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          asistencias: '8',
          fallas_sin_justificar: '2',
          fallas_justificadas: '1',
          retardos: '3',
        },
      ],
    ]);

    const res = await request(app).get('/asistencias/estadisticas/5?mes=5');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      asistencias: 8,
      fallas_sin_justificar: 2,
      fallas_justificadas: 1,
      retardos: 3,
    });
  });

  test('GET /estadisticas/:id_estudiante debe retornar ceros si la fila viene vacía', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/asistencias/estadisticas/5');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      asistencias: 0,
      fallas_sin_justificar: 0,
      fallas_justificadas: 0,
      retardos: 0,
    });
  });

  test('GET /estadisticas/:id_estudiante debe retornar 500 ante error', async () => {
    pool.query.mockRejectedValueOnce(new Error('Fallo stats'));

    const res = await request(app).get('/asistencias/estadisticas/5');

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Fallo stats' });
  });

  test('GET /detalle/:id_estudiante debe retornar detalle cronológico', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_asistencia: 1,
          fecha: '2026-05-10',
          estado: 'P',
          observaciones: null,
          nombre_asignatura: 'Español',
          nombre_curso: '601',
        },
      ],
    ]);

    const res = await request(app).get('/asistencias/detalle/5?mes=todos');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_asignatura).toBe('Español');
  });

  test('GET /detalle/:id_estudiante debe retornar 500 ante error', async () => {
    pool.query.mockRejectedValueOnce(new Error('Fallo detalle'));

    const res = await request(app).get('/asistencias/detalle/5');

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: 'Error al obtener el detalle de asistencias.',
    });
  });

  // ======================================================
  // 7. POST /excusa
  // ======================================================

  test('POST /excusa debe retornar 400 si faltan datos requeridos', async () => {
    const res = await request(app)
      .post('/asistencias/excusa')
      .send({ id_estudiante: 1 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'Faltan datos requeridos para radicar la excusa.',
    });
  });

  test('POST /excusa debe eliminar soporte si faltan datos y existsSync es true, o no borrar si es false', async () => {
    fs.existsSync.mockReturnValue(true);
    multer.__state.file = {
      filename: '123-soporte.pdf',
      path: '/tmp/123-soporte.pdf',
    };

    const res1 = await request(app)
      .post('/asistencias/excusa')
      .send({ id_estudiante: 1 });

    expect(res1.statusCode).toBe(400);
    expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/123-soporte.pdf');

    fs.existsSync.mockReturnValue(false);
    multer.__state.file = null;

    const res2 = await request(app)
      .post('/asistencias/excusa')
      .send({ id_estudiante: 1 });

    expect(res2.statusCode).toBe(400);
    expect(fs.unlinkSync).toHaveBeenCalledTimes(1);
  });

  test('POST /excusa con archivo adjunto debe actualizar asistencia existente y retornar soporte_url', async () => {
    multer.__state.file = {
      filename: '123-receta.png',
      path: '/tmp/123-receta.png',
    };

    pool.query
      .mockResolvedValueOnce([[{ id_asistencia: 44 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      motivo: 'Médica',
      fecha_inasistencia: '2026-05-10',
      descripcion: 'Cita odontológica',
    });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Excusa radicada exitosamente y enviada a coordinación.',
      soporte_archivo: '123-receta.png',
      soporte_url: '/uploads/excusas/123-receta.png',
    });
    expect(pool.query.mock.calls[1][0]).toContain("SET estado = 'Excusa Pendiente'");
  });

  test('POST /excusa debe insertar nueva asistencia con nombre_archivo vacío o con texto sin req.file', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id_asignatura_curso: 8 }]])
      .mockResolvedValueOnce([{ insertId: 70 }])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id_asignatura_curso: 8 }]])
      .mockResolvedValueOnce([{ insertId: 72 }]);

    const res1 = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      motivo: 'Familiar',
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Viaje familiar',
      nombre_archivo: '  soporte_fam.pdf  ',
    });

    expect(res1.statusCode).toBe(201);
    expect(res1.body.soporte_archivo).toBe('soporte_fam.pdf');

    const res2 = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      motivo: 'Médica',
      fecha_inasistencia: '2026-05-12',
      descripcion: 'Reposo',
      nombre_archivo: '',
    });

    expect(res2.statusCode).toBe(201);
    expect(res2.body.soporte_archivo).toBeNull();
  });

  test('POST /excusa debe insertar nueva asistencia sin soporte ni motivo explícito', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id_asignatura_curso: 8 }]])
      .mockResolvedValueOnce([{ insertId: 71 }]);

    const res = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Incapacidad',
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.soporte_archivo).toBeNull();
    expect(pool.query.mock.calls[2][1]).toEqual([
      '2026-05-11',
      '[EXCUSA - General]: Incapacidad',
      1,
      8,
    ]);
  });

  test('POST /excusa debe retornar 400 y borrar archivo si el estudiante no tiene asignaturas vinculadas', async () => {
    fs.existsSync.mockReturnValue(true);
    multer.__state.file = {
      filename: '123-sin-curso.pdf',
      path: '/tmp/123-sin-curso.pdf',
    };

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const res1 = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 99,
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Incapacidad',
    });

    expect(res1.statusCode).toBe(400);
    expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/123-sin-curso.pdf');

    fs.existsSync.mockReturnValue(false);
    multer.__state.file = null;
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const res2 = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 99,
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Incapacidad',
    });

    expect(res2.statusCode).toBe(400);
    expect(fs.unlinkSync).toHaveBeenCalledTimes(1);
  });

  test('POST /excusa debe propagar error de multer/fileFilter como 500', async () => {
    multer.__state.filterError = new Error(
      'Formato de archivo no permitido. Use PDF, JPG, PNG o WEBP.'
    );

    const res = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Incapacidad',
    });

    expect(res.statusCode).toBe(500);
  });

  test('POST /excusa debe retornar 500 si ocurre error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Error excusa'));

    const res = await request(app).post('/asistencias/excusa').send({
      id_estudiante: 1,
      fecha_inasistencia: '2026-05-11',
      descripcion: 'Incapacidad',
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error excusa' });
  });

  // ======================================================
  // 8. GET /lista/:id_asignatura_curso
  // ======================================================

  test('GET /lista/:id_asignatura_curso debe validar fecha e id', async () => {
    const sinFecha = await request(app).get('/asistencias/lista/1');
    expect(sinFecha.statusCode).toBe(400);
    expect(sinFecha.body).toEqual({ mensaje: 'La fecha es obligatoria.' });

    const idInvalido = await request(app).get('/asistencias/lista/abc?fecha=2026-05-10');
    expect(idInvalido.statusCode).toBe(400);
    expect(idInvalido.body).toEqual({
      mensaje: 'El ID de la asignatura/curso no es válido.',
    });
  });

  test('GET /lista/:id_asignatura_curso debe retornar la lista de estudiantes', async () => {
    pool.query.mockResolvedValueOnce([
      [{ id_estudiante: 1, nombre_completo: 'Juan Pérez' }],
    ]);

    const res = await request(app).get('/asistencias/lista/3?fecha=2026-05-10');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(pool.query.mock.calls[0][1]).toEqual(['2026-05-10', 3]);
  });

  test('GET /lista/:id_asignatura_curso debe retornar 500 ante error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Lista fail'));

    const res = await request(app).get('/asistencias/lista/3?fecha=2026-05-10');

    expect(res.statusCode).toBe(500);
    expect(res.body.mensaje).toBe('Error al obtener la lista de estudiantes.');
  });

  // ======================================================
  // 9. POST /lista
  // ======================================================

  test('POST /lista debe validar fecha, estado, id_estudiante e id_asignatura_curso', async () => {
    expect((await request(app).post('/asistencias/lista').send({})).statusCode).toBe(400);
    expect(
      (await request(app).post('/asistencias/lista').send({ fecha: '2026-05-10' })).statusCode
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/asistencias/lista')
          .send({ fecha: '2026-05-10', estado: 'X' })
      ).statusCode
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/asistencias/lista')
          .send({ fecha: '2026-05-10', estado: 'P', id_estudiante: 0 })
      ).statusCode
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/asistencias/lista')
          .send({
            fecha: '2026-05-10',
            estado: 'P',
            id_estudiante: 1,
            id_asignatura_curso: -1,
          })
      ).statusCode
    ).toBe(400);
  });

  test('POST /lista debe cubrir variantes de estado (p, presente, a, ausente, t, tarde, j, justificado) y observaciones', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    const estados = ['p', 'presente', 'a', 'ausente', 't', 'tarde', 'j', 'justificado'];
    for (let i = 0; i < estados.length; i++) {
      pool.query
        .mockResolvedValueOnce([[]])
        .mockResolvedValueOnce([{ insertId: 100 + i }])
        .mockResolvedValueOnce([
          [
            {
              id_estudiante: 1,
              nombre_estudiante: 'Juan Pérez',
              nombre_curso: '601',
              nombre_asignatura: 'Matemáticas',
              id_docente: 3,
            },
          ],
        ])
        .mockResolvedValueOnce([
          [
            {
              id_acudiente: 11,
              nombre_acudiente: 'Rosa Pérez',
              correo_acudiente: 'rosa@correo.com',
            },
          ],
        ])
        .mockResolvedValueOnce([{ insertId: 200 + i }]);

      const res = await request(app).post('/asistencias/lista').send({
        fecha: '2026-05-10',
        estado: estados[i],
        observaciones: i % 2 === 0 ? 'Con obs' : undefined,
        id_estudiante: 1,
        id_asignatura_curso: 2,
      });

      expect(res.statusCode).toBe(201);
    }
  });

  test('POST /lista debe cubrir correo enviado con acudiente sin nombre y sin id_docente', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 150 }])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            nombre_estudiante: 'Juan Pérez',
            nombre_curso: '601',
            nombre_asignatura: 'Matemáticas',
            id_docente: null,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 11,
            nombre_acudiente: null,
            correo_acudiente: 'rosa@correo.com',
          },
        ],
      ]);

    const res = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 't',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.notificacion.correoEnviado).toBe(true);
  });

  test('POST /lista debe manejar notificación sin correo configurado, fallo de sendMail y error en notificarAcudienteAsistencia', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 91 }])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            nombre_estudiante: 'Juan Pérez',
            nombre_curso: '601',
            nombre_asignatura: 'Matemáticas',
            id_docente: 3,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 11,
            nombre_acudiente: 'Rosa Pérez',
            correo_acudiente: 'rosa@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 21 }]);

    const res1 = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'presente',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res1.statusCode).toBe(201);
    expect(res1.body.notificacion.estadoEnvio).toBe('Sin correo');

    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';
    mockSendMail.mockRejectedValueOnce(new Error('SMTP error'));

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 92 }])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            nombre_estudiante: 'Juan Pérez',
            nombre_curso: '601',
            nombre_asignatura: 'Matemáticas',
            id_docente: 3,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 11,
            nombre_acudiente: 'Rosa Pérez',
            correo_acudiente: 'rosa@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 22 }]);

    const res2 = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'presente',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res2.statusCode).toBe(201);
    expect(res2.body.notificacion.estadoEnvio).toBe('Pendiente correo');

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 93 }])
      .mockRejectedValueOnce(new Error('Fallo al consultar info'));

    const res3 = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'presente',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res3.statusCode).toBe(201);
    expect(res3.body.notificacion.notificado).toBe(false);
  });

  test('POST /lista debe soportar variantes de estado y acudiente sin correo_acudiente', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 96 }])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            nombre_estudiante: 'Juan Pérez',
            nombre_curso: '601',
            nombre_asignatura: 'Matemáticas',
            id_docente: null,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 11,
            nombre_acudiente: null,
            correo_acudiente: null,
          },
        ],
      ]);

    const res = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'tardia',
      observaciones: 'Llegó 15 min tarde',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.notificacion.correoDestino).toBeNull();
  });

  test('POST /lista debe actualizar asistencia existente y soportar estados T y J', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_asistencia: 15 }]])
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([[]]);

    const res = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'tardía',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Asistencia actualizada correctamente.');
    expect(res.body.notificacion).toEqual({
      notificado: false,
      motivo: 'No se encontró información del estudiante o asignatura.',
    });
  });

  test('POST /lista debe retornar 500 ante error de BD', async () => {
    pool.query.mockRejectedValueOnce(new Error('Lista post fail'));

    const res = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'justificado',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: 'Error al registrar la asistencia.' });
  });

  // ======================================================
  // CIERRE DE RAMAS RESTANTES (% BRANCH = 100%)
  // ======================================================

  test('POST /alertas/notificar debe cubrir alertas enviadas sin id_usuario, estado vacío y sin docente en curso', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 41,
            nombre_acudiente: 'Acudiente Uno',
            correo_acudiente: 'acu1@correo.com',
          },
        ],
      ]);

    const res = await request(app)
      .post('/asistencias/alertas/notificar')
      .send({
        alertas: [
          {
            id_estudiante: 81,
            estudiante: 'Estudiante Sin Estado',
            documento: '9001',
            curso: '801',
            inasistencias: 5,
            tardanzas: 0,
            total_registros: 10,
            estado: '',
          },
        ],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.correos_enviados).toBe(1);
    expect(res.body.notificaciones_registradas).toBe(0);
  });

  test('POST /excusa debe cubrir req.file?.path cuando file existe pero path es undefined', async () => {
    fs.existsSync.mockReturnValue(false);
    multer.__state.file = {
      filename: '123-sin-path.pdf',
    };

    const res = await request(app)
      .post('/asistencias/excusa')
      .send({ id_estudiante: 1 });

    expect(res.statusCode).toBe(400);
    expect(fs.unlinkSync).not.toHaveBeenCalled();
  });

  test('POST /lista debe cubrir estado "tardía" en inserción y acudiente con nombre presente', async () => {
    process.env.EMAIL_USER = 'colegio@gmail.com';
    process.env.EMAIL_PASS = 'clave-app';

    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 301 }])
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            nombre_estudiante: 'Juan Pérez',
            nombre_curso: '601',
            nombre_asignatura: 'Matemáticas',
            id_docente: 3,
          },
        ],
      ])
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 11,
            nombre_acudiente: 'Rosa Pérez',
            correo_acudiente: 'rosa@correo.com',
          },
        ],
      ])
      .mockResolvedValueOnce([{ insertId: 401 }]);

    const res = await request(app).post('/asistencias/lista').send({
      fecha: '2026-05-10',
      estado: 'tardía',
      id_estudiante: 1,
      id_asignatura_curso: 2,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.notificacion.correoEnviado).toBe(true);
  });
});