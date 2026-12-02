import request from 'supertest';
import express from 'express';
import router from '../asignaturas.js';

jest.mock('../../db.js', () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

import pool from '../../db.js';

const app = express();
app.use(express.json());
app.use('/asignaturas', router);

describe('Pruebas de Caja Blanca - Asignaturas', () => {
  beforeAll(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterAll(() => {
    console.error.mockRestore();
    console.log.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // --- GET /docente-curso/:id_usuario ---

  test('GET /docente-curso/:id_usuario debe retornar 404 si el docente no dirige ningún curso', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/asignaturas/docente-curso/99');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({
      mensaje: 'El docente no tiene un curso asignado como director.',
    });
  });

  test('GET /docente-curso/:id_usuario debe retornar el curso si es director', async () => {
    pool.query.mockResolvedValueOnce([
      [{ id_curso: 3, nombre_curso: '601', id_director: 10 }],
    ]);

    const res = await request(app).get('/asignaturas/docente-curso/10');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ id_curso: 3, nombre_curso: '601', id_director: 10 });
  });

  // --- GET /curso/:id_curso ---

  test('GET /curso/:id_curso debe retornar las materias asignadas al curso', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_asignatura_curso: 1,
          id_asignatura: 5,
          nombre_asignatura: 'Matemáticas',
          nombre_area: 'Ciencias Exactas',
          id_docente: 2,
          id_usuario: 12,
          nombre_docente: 'Carlos Ruiz',
          id_curso: 3,
        },
      ],
    ]);

    const res = await request(app).get('/asignaturas/curso/3');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_asignatura).toBe('Matemáticas');
    expect(pool.query.mock.calls[0][1]).toEqual(['3']);
  });

  // --- GET / ---

  test('GET / sin búsqueda debe retornar asignaturas paginadas por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([
        [{ id_asignatura: 1, nombre_asignatura: 'Álgebra', id_area: 1, nombre_area: 'Matemáticas' }],
      ])
      .mockResolvedValueOnce([[{ total: 15 }]]);

    const res = await request(app).get('/asignaturas');

    expect(res.statusCode).toBe(200);
    expect(res.body.asignaturas).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      currentPage: 1,
      totalPages: 2,
      totalItems: 15,
      limit: 10,
      hasNextPage: true,
      hasPrevPage: false,
    });
    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE');
  });

  test('GET / con búsqueda y paginación debe filtrar con LIKE y calcular páginas', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 8 }]]);

    const res = await request(app).get('/asignaturas?page=2&limit=4&search=Física');

    expect(res.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE a.nombre_asignatura LIKE ?');
    expect(pool.query.mock.calls[0][1]).toEqual(['%Física%', 4, 4]);
    expect(res.body.pagination.currentPage).toBe(2);
    expect(res.body.pagination.hasPrevPage).toBe(true);
    expect(res.body.pagination.hasNextPage).toBe(false);
  });

  // --- POST /asignar ---

  test('POST /asignar debe retornar 400 si faltan id_asignatura o id_curso', async () => {
    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 1 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'Debe seleccionar la asignatura y el curso.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST /asignar debe retornar 400 si no se envía id_docente o es 0', async () => {
    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 1, id_curso: 2 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'El usuario seleccionado no existe en el sistema.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST /asignar debe retornar 400 si el docente/usuario no existe en el sistema', async () => {
    pool.query
      .mockResolvedValueOnce([[]]) // docRows vacío
      .mockResolvedValueOnce([[]]); // personaRows vacío

    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 1, id_curso: 2, id_docente: 999 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'El usuario seleccionado no existe en el sistema.',
    });
  });

  test('POST /asignar debe actualizar asignaturas_cursos si ya existe la relación y el docente existe', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_docente: 7 }]]) // docRows encontrado
      .mockResolvedValueOnce([[{ id_asignatura_curso: 44 }]]) // existing encontrado
      .mockResolvedValueOnce([{ affectedRows: 1, insertId: 0 }]); // UPDATE -> usa affectedRows

    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 3, id_curso: 5, id_docente: 7 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Materia y docente asignados al curso exitosamente',
      id_asignatura_curso: 1,
    });
    expect(pool.query.mock.calls[2][0]).toContain('UPDATE asignaturas_cursos');
    expect(pool.query.mock.calls[2][1]).toEqual([7, 3, 5]);
  });

  test('POST /asignar debe insertar nueva relación cuando el docente ya existe y no hay relación previa', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_docente: 7 }]]) // docRows encontrado
      .mockResolvedValueOnce([[]]) // existing vacío
      .mockResolvedValueOnce([{ insertId: 91, affectedRows: 1 }]); // INSERT -> usa insertId

    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 3, id_curso: 6, id_docente: 7 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Materia y docente asignados al curso exitosamente',
      id_asignatura_curso: 91,
    });
    expect(pool.query.mock.calls[2][0]).toContain('INSERT INTO asignaturas_cursos');
    expect(pool.query.mock.calls[2][1]).toEqual([3, 6, 7]);
  });

  test('POST /asignar debe crear docente si existe en personas e insertar nueva relación', async () => {
    pool.query
      .mockResolvedValueOnce([[]]) // docRows vacío
      .mockResolvedValueOnce([[{ id_persona: 55 }]]) // personaRows encontrado
      .mockResolvedValueOnce([{ insertId: 19 }]) // INSERT docentes
      .mockResolvedValueOnce([[]]) // existing vacío
      .mockResolvedValueOnce([{ insertId: 88, affectedRows: 1 }]); // INSERT asignaturas_cursos

    const res = await request(app)
      .post('/asignaturas/asignar')
      .send({ id_asignatura: 4, id_curso: 6, id_docente: 55 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Materia y docente asignados al curso exitosamente',
      id_asignatura_curso: 88,
    });
    expect(pool.query.mock.calls[2][1]).toEqual([55]);
    expect(pool.query.mock.calls[4][0]).toContain('INSERT INTO asignaturas_cursos');
    expect(pool.query.mock.calls[4][1]).toEqual([4, 6, 19]);
  });

  // --- POST / ---

  test('POST / debe retornar 400 si falta nombre_asignatura', async () => {
    const res = await request(app)
      .post('/asignaturas')
      .send({ id_area: 1 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'El nombre de la asignatura es obligatorio',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST / debe crear asignatura con id_area null por defecto', async () => {
    pool.query.mockResolvedValueOnce([{ insertId: 12 }]);

    const res = await request(app)
      .post('/asignaturas')
      .send({ nombre_asignatura: 'Historia' });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Asignatura creada correctamente',
      id_asignatura: 12,
    });
    expect(pool.query.mock.calls[0][1]).toEqual(['Historia', null]);
  });

  test('POST / debe crear asignatura con id_area explícito', async () => {
    pool.query.mockResolvedValueOnce([{ insertId: 13 }]);

    const res = await request(app)
      .post('/asignaturas')
      .send({ nombre_asignatura: 'Biología', id_area: 2 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Asignatura creada correctamente',
      id_asignatura: 13,
    });
    expect(pool.query.mock.calls[0][1]).toEqual(['Biología', 2]);
  });

  // --- DELETE /:id ---

  test('DELETE /:id debe retornar 404 si la asignatura no existe', async () => {
    pool.query
      .mockResolvedValueOnce([{ affectedRows: 0 }])
      .mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/asignaturas/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Asignatura no encontrada' });
  });

  test('DELETE /:id debe eliminar asignaturas_cursos y la asignatura exitosamente', async () => {
    pool.query
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/asignaturas/5');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Asignatura eliminada exitosamente' });
    expect(pool.query.mock.calls[0][1]).toEqual(['5']);
    expect(pool.query.mock.calls[1][1]).toEqual(['5']);
  });

  // --- GET /docente/:id_usuario ---

  test('GET /docente/:id_usuario debe retornar todas las materias y cursos del docente', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_asignatura_curso: 10,
          id_asignatura: 2,
          nombre_asignatura: 'Español',
          id_curso: 1,
          nombre_curso: '601',
          nombre_area: 'Humanidades',
        },
      ],
    ]);

    const res = await request(app).get('/asignaturas/docente/8');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_asignatura).toBe('Español');
    expect(pool.query.mock.calls[0][1]).toEqual(['8', '8', '8', '8']);
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET /docente-curso/:id_usuario debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo en docente-curso'));

      const res = await request(app).get('/asignaturas/docente-curso/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo en docente-curso' });
    });

    test('GET /curso/:id_curso debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo en materias del curso'));

      const res = await request(app).get('/asignaturas/curso/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo en materias del curso' });
    });

    test('GET / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al listar asignaturas'));

      const res = await request(app).get('/asignaturas');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al listar asignaturas' });
    });

    test('POST /asignar debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al asignar materia'));

      const res = await request(app)
        .post('/asignaturas/asignar')
        .send({ id_asignatura: 1, id_curso: 1, id_docente: 1 });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al asignar materia' });
    });

    test('POST / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al crear asignatura'));

      const res = await request(app)
        .post('/asignaturas')
        .send({ nombre_asignatura: 'Química' });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al crear asignatura' });
    });

    test('DELETE /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar asignatura'));

      const res = await request(app).delete('/asignaturas/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al eliminar asignatura' });
    });

    test('GET /docente/:id_usuario debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al consultar docente'));

      const res = await request(app).get('/asignaturas/docente/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al consultar docente' });
    });
  });
});